import { describe, expect, it, vi } from "vitest";

import { createFetchInterceptor } from "./index";
import {
	installBrowserTestHooks,
	useMockXmlHttpRequest,
} from "./index.test-support";

const actions = [
	"startA",
	"stopA",
	"startB",
	"stopB",
	"wrap",
	"unwrap",
	"lock",
	"unlock",
] as const;
const maxDepth = 5;

type Action = (typeof actions)[number];

function* sequences(depth: number): Generator<Action[]> {
	if (depth === 0) {
		yield [];
		return;
	}

	for (const head of sequences(depth - 1)) {
		for (const action of actions) yield [...head, action];
	}
}

function setWritable(writable: boolean) {
	Object.defineProperty(globalThis, "fetch", {
		configurable: true,
		value: globalThis.fetch,
		writable,
	});
}

/** Runs the actions, then returns every rule that the end state breaks. */
async function run(sequence: readonly Action[]): Promise<string[]> {
	const broken: string[] = [];
	const response = new Response("ok");
	let sent = 0;
	const originalFetch: typeof fetch = async () => {
		sent++;
		return response;
	};
	globalThis.fetch = originalFetch;
	useMockXmlHttpRequest();

	const request = async () => {
		await fetch("https://example.com/fetch");
		const xhr = new XMLHttpRequest();
		xhr.open("GET", "https://example.com/xhr");
		xhr.send();
	};

	const createSubject = () => {
		const subject = {
			interceptor: createFetchInterceptor({
				onIntercept: ({ url }) => {
					subject.seen.push(new URL(url).pathname);
				},
			}),
			isRunning: false,
			seen: [] as string[],
		};
		return subject;
	};
	const a = createSubject();
	const b = createSubject();
	// By design, a failed stop() keeps the fetch patch but not the XHR patches,
	// until the next interceptor starts.
	let isXhrObserved = false;
	const toggle = (subject: typeof a, isRunning: boolean) => {
		try {
			subject.interceptor[isRunning ? "start" : "stop"]();
			if (isRunning && !subject.isRunning) isXhrObserved = true;
			subject.isRunning = isRunning;
		} catch {
			// A failed transition must leave the interceptor as it was.
			if (!isRunning) isXhrObserved = false;
		}
	};
	let wrapper: typeof fetch | undefined;
	let wrapped = originalFetch;
	let wrapperCalls = 0;
	let isLocked = false;

	const perform: Record<Action, () => void> = {
		startA: () => toggle(a, true),
		stopA: () => toggle(a, false),
		startB: () => toggle(b, true),
		stopB: () => toggle(b, false),
		wrap: () => {
			if (isLocked || wrapper) return;
			const next = globalThis.fetch;
			wrapped = next;
			wrapper = (...args) => {
				wrapperCalls++;
				return next(...args);
			};
			globalThis.fetch = wrapper;
		},
		unwrap: () => {
			if (isLocked || !wrapper || globalThis.fetch !== wrapper) return;
			globalThis.fetch = wrapped;
			wrapper = undefined;
		},
		lock: () => {
			isLocked = true;
			setWritable(false);
		},
		unlock: () => {
			isLocked = false;
			setWritable(true);
		},
	};

	for (const action of sequence) perform[action]();

	await request();

	if (sent !== 1) broken.push(`sent ${sent} times`);
	if (wrapperCalls !== Number(wrapper !== undefined)) {
		broken.push(`called the other wrapper ${wrapperCalls} times`);
	}
	for (const [name, subject] of Object.entries({ a, b })) {
		const expected = !subject.isRunning
			? ""
			: isXhrObserved
				? "/fetch,/xhr"
				: "/fetch";
		if (subject.seen.join() !== expected) {
			broken.push(
				`${name} (${subject.isRunning ? "running" : "stopped"}) saw [${subject.seen}]`,
			);
		}
	}

	perform.unlock();
	perform.stopA();
	perform.stopB();
	perform.unwrap();
	const seenBefore = a.seen.length + b.seen.length;
	await request();

	if (a.isRunning || b.isRunning) broken.push("could not be stopped");
	if (sent !== 2) broken.push("did not send after everything stopped");
	if (a.seen.length + b.seen.length !== seenBefore)
		broken.push("observed while stopped");

	return broken;
}

describe("every order of lifecycle actions", () => {
	installBrowserTestHooks();

	it(`sends once and observes once per running interceptor, up to ${maxDepth} actions`, async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		const failures: string[] = [];

		for (let depth = 1; depth <= maxDepth; depth++) {
			for (const sequence of sequences(depth)) {
				const broken = await run(sequence);
				if (broken.length > 0) {
					failures.push(`${sequence.join(" → ")}: ${broken.join(", ")}`);
				}
			}
		}

		// The shortest counterexamples come first.
		expect(failures.slice(0, 10)).toEqual([]);
	}, 60_000);
});
