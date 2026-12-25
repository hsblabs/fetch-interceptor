import { expect, test } from "@playwright/test";

type Library = typeof import("../../src/index");

const firstKinds = ["ok", "fail", "abort", "syncOk", "syncFail"] as const;
const reuseEvents = [
	"none",
	"readystatechange",
	"terminal",
	"loadend",
] as const;
const listenerOrders = ["beforeOpen", "afterSend"] as const;
const secondKinds = [
	"ok",
	"fail",
	"abort",
	"syncOk",
	"syncFail",
	"openOnly",
] as const;

const plans = firstKinds.flatMap((first) =>
	reuseEvents.flatMap((reuse) =>
		listenerOrders.flatMap((order) =>
			secondKinds.map((second) => ({ first, order, reuse, second })),
		),
	),
);

test("every way of reusing an xhr reports each request once", async ({
	page,
}) => {
	await page.goto("/");

	const failures = await page.evaluate(async (allPlans) => {
		const libraryPath = "/library.js";
		const library: Library = await import(libraryPath);
		const reports = new Map<string, unknown[]>();
		const report = (request: Request, outcome: unknown) => {
			const id = new URL(request.url).searchParams.get("id") ?? "";
			reports.set(id, [...(reports.get(id) ?? []), outcome]);
		};
		const interceptor = library.createFetchInterceptor({
			onIntercept: (request, response) => report(request, response.status),
			onError: (request, error) => report(request, error.reason),
		});
		const outcomes: Record<string, unknown> = {
			abort: "abort",
			fail: "error",
			ok: 200,
			syncFail: "error",
			syncOk: 200,
		};

		const run = async (plan: (typeof allPlans)[number], index: number) => {
			const xhr = new XMLHttpRequest();
			const expected = new Map<string, unknown>();
			const issue = (kind: string, id: string) => {
				const path = /fail/i.test(kind) ? "disconnect" : "load";
				xhr.open("GET", `/api/${path}?id=${id}`, !kind.startsWith("sync"));
				if (kind === "openOnly") return;
				expected.set(id, outcomes[kind]);
				try {
					xhr.send();
				} catch {
					// A failed synchronous request throws.
				}
				if (kind === "abort") xhr.abort();
			};
			let reused = false;
			const reuse = () => {
				if (reused || xhr.readyState !== 4) return;
				reused = true;
				issue(plan.second, `${index}-second`);
			};
			const listen = () => {
				const types =
					plan.reuse === "terminal" ? ["load", "error", "abort"] : [plan.reuse];
				for (const type of types) xhr.addEventListener(type, reuse);
			};

			if (plan.order === "beforeOpen") listen();
			issue(plan.first, `${index}-first`);
			if (plan.order === "afterSend") listen();

			// Longer than any fixture response on this page.
			await new Promise((resolve) => setTimeout(resolve, 400));

			return [...expected].flatMap(([id, outcome]) => {
				const actual = reports.get(id) ?? [];
				return actual.length === 1 && actual[0] === outcome
					? []
					: [
							`${JSON.stringify(plan)} ${id}: expected ${outcome}, got [${actual}]`,
						];
			});
		};

		interceptor.start();

		try {
			const results: string[] = [];
			for (let start = 0; start < allPlans.length; start += 40) {
				const batch = allPlans.slice(start, start + 40);
				const failed = await Promise.all(
					batch.map((plan, offset) => run(plan, start + offset)),
				);
				results.push(...failed.flat());
			}
			return results;
		} finally {
			interceptor.stop();
		}
	}, plans);

	expect(failures).toEqual([]);
});
