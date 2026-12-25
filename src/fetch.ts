import {
	type BeginObservation,
	completeObservation,
	failObservation,
} from "./observation";
import { patchMethod } from "./patch";

type Fetch = typeof globalThis.fetch;

/**
 * Splits an init that can be read only once, so that building the observed
 * request does not use up what the original request still has to send.
 * Returns `undefined` when both can share the init.
 */
function splitInit(
	init: RequestInit | undefined,
): [observed: RequestInit, forwarded: RequestInit] | undefined {
	const body = init?.body;
	const headers = init?.headers;
	const hasStream = body instanceof ReadableStream;
	const hasIterator =
		typeof (headers as Partial<Iterator<unknown>> | undefined)?.next ===
		"function";

	if (!hasStream && !hasIterator) {
		return undefined;
	}

	// `for...in` also reads inherited getters, as when `init` is a Request.
	const forwarded: Record<string, unknown> = {};
	for (const key in init) {
		forwarded[key] = init[key as keyof RequestInit];
	}
	const observed = { ...forwarded };

	if (hasStream) {
		// Response rejects a used stream just as fetch does; tee() accepts one.
		const response = new Response(body);
		observed.body = response.clone().body;
		forwarded.body = response.body;
	}

	if (hasIterator) {
		observed.headers = forwarded.headers = [
			...(headers as Iterable<[string, string]>),
		];
	}

	return [observed, forwarded];
}

export function createFetchRequest(...[input, init]: Parameters<Fetch>) {
	// An overriding body leaves the input's body unread, even when already used.
	return new Request(
		input instanceof Request && init?.body == null ? input.clone() : input,
		init,
	);
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
	try {
		return (
			(signal?.aborted && signal.reason === error) ||
			(error as Error | null)?.name === "AbortError"
		);
	} catch {
		return false;
	}
}

export function patchFetch(begin: BeginObservation): () => void {
	return patchMethod(
		globalThis,
		"fetch",
		(originalFetch): Fetch =>
			async (...args) => {
				const observation = begin(() => {
					const split = splitInit(args[1]);

					if (!split) {
						return createFetchRequest(...args);
					}

					args[1] = split[1];
					return createFetchRequest(args[0], split[0]);
				});

				let response: Response;

				try {
					response = await originalFetch(...args);
				} catch (error) {
					if (observation) {
						failObservation(observation, {
							cause: error,
							reason: isAbort(error, observation[0]?.request.signal)
								? "abort"
								: "error",
							transport: "fetch",
						});
					}
					throw error;
				}

				if (observation) {
					completeObservation(observation, () => response.clone());
				}
				return response;
			},
	);
}
