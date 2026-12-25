import { expect, type Page, test } from "@playwright/test";

type Library = typeof import("../../src/index");
type Observed = [method: string, path: string, outcome: number | string];

/** Observes everything while `scenario` runs in the page. */
async function observe<T>(
	page: Page,
	scenario: () => T | Promise<T>,
): Promise<{ observed: Observed[]; result: T }> {
	await page.goto("/");

	return page.evaluate(async (source) => {
		const libraryPath = "/library.js";
		const library: Library = await import(libraryPath);
		const observed: Observed[] = [];
		const pathOf = (request: Request) => new URL(request.url).pathname;
		const interceptor = library.createFetchInterceptor({
			onIntercept: (request, response) => {
				observed.push([request.method, pathOf(request), response.status]);
			},
			onError: (request, error) => {
				observed.push([request.method, pathOf(request), error.reason]);
			},
		});

		interceptor.start();

		try {
			const result = await new Function(`return (${source})()`)();
			return { observed, result };
		} finally {
			interceptor.stop();
		}
	}, scenario.toString());
}

test("observes both requests when a load handler reuses the xhr", async ({
	page,
}) => {
	const { observed } = await observe(
		page,
		() =>
			new Promise<void>((resolve) => {
				const xhr = new XMLHttpRequest();
				xhr.onload = () => {
					xhr.onload = () => setTimeout(resolve);
					xhr.open("GET", "/api/second");
					xhr.send();
				};
				xhr.open("GET", "/api/first");
				xhr.send();
			}),
	);

	expect(observed).toEqual([
		["GET", "/api/first", 200],
		["GET", "/api/second", 200],
	]);
});

test("observes the failure when an error handler retries on the same xhr", async ({
	page,
}) => {
	const { observed } = await observe(
		page,
		() =>
			new Promise<void>((resolve) => {
				const xhr = new XMLHttpRequest();
				xhr.onerror = () => {
					xhr.open("GET", "/api/retry");
					xhr.send();
				};
				xhr.onload = () => setTimeout(resolve);
				xhr.open("GET", "/api/disconnect");
				xhr.send();
			}),
	);

	expect(observed).toEqual([
		["GET", "/api/disconnect", "error"],
		["GET", "/api/retry", 200],
	]);
});

test("observes the response when readystatechange reuses the xhr", async ({
	page,
}) => {
	const { observed } = await observe(
		page,
		() =>
			new Promise<void>((resolve) => {
				const xhr = new XMLHttpRequest();
				xhr.onreadystatechange = () => {
					if (xhr.readyState === 4) {
						xhr.onreadystatechange = null;
						xhr.onload = () => setTimeout(resolve);
						xhr.open("GET", "/api/second");
						xhr.send();
					}
				};
				xhr.open("GET", "/api/first");
				xhr.send();
			}),
	);

	expect(observed).toEqual([
		["GET", "/api/first", 200],
		["GET", "/api/second", 200],
	]);
});

test("keeps a request synchronous when async is explicitly undefined", async ({
	page,
}) => {
	const { observed, result } = await observe(page, () => {
		const xhr = new XMLHttpRequest();
		xhr.open("GET", "/api/sync", undefined as unknown as boolean);
		xhr.send();
		return xhr.readyState;
	});

	expect(result).toBe(4);
	expect(observed).toEqual([["GET", "/api/sync", 200]]);
});

test("reports a failed synchronous request and rethrows its exception", async ({
	page,
}) => {
	const { observed, result } = await observe(page, () => {
		const xhr = new XMLHttpRequest();
		xhr.open("GET", "/api/disconnect", false);
		try {
			xhr.send();
			return "no exception";
		} catch (error) {
			return (error as Error).name;
		}
	});

	expect(result).toBe("NetworkError");
	expect(observed).toEqual([["GET", "/api/disconnect", "error"]]);
});

test("invalid open and repeated send calls leave the first request observed", async ({
	page,
}) => {
	const { observed, result } = await observe(
		page,
		() =>
			new Promise<string[]>((resolve) => {
				const errors: string[] = [];
				const attempt = (action: () => void) => {
					try {
						action();
					} catch (error) {
						errors.push((error as Error).name);
					}
				};
				const xhr = new XMLHttpRequest();
				xhr.onload = () => setTimeout(() => resolve(errors));
				xhr.open("POST", "/api/kept");
				attempt(() => xhr.open("IN VALID", "/api/invalid"));
				xhr.send("first");
				attempt(() => xhr.send("second"));
			}),
	);

	expect(result).toEqual(["SyntaxError", "InvalidStateError"]);
	expect(observed).toEqual([["POST", "/api/kept", 200]]);
});

test("accounts for every xhr under load with aborts and failures", async ({
	page,
}) => {
	const { observed } = await observe(page, async () => {
		await Promise.all(
			Array.from(
				{ length: 600 },
				(_, index) =>
					new Promise<void>((resolve) => {
						const xhr = new XMLHttpRequest();
						xhr.onloadend = () => setTimeout(resolve);
						const kind = ["load", "disconnect", "aborted"][index % 3];
						xhr.open("POST", `/api/${kind}`);
						xhr.send(String(index));
						if (kind === "aborted") xhr.abort();
					}),
			),
		);
	});

	const count = (path: string, outcome: number | string) =>
		observed.filter((entry) => entry[1] === path && entry[2] === outcome)
			.length;

	expect(count("/api/load", 200)).toBe(200);
	expect(count("/api/disconnect", "error")).toBe(200);
	expect(count("/api/aborted", "abort")).toBe(200);
	expect(observed).toHaveLength(600);
});
