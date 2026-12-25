import {
	type BeginObservation,
	completeObservation,
	failObservation,
	type Observation,
} from "./observation";
import { patchMethod } from "./patch";
import type { FetchInterceptorError } from "./types";
import {
	createXhrRequest,
	createXhrResponse,
	type XhrRequestMetadata,
} from "./xhr-normalization";

type XhrTerminalEvent = ProgressEvent<XMLHttpRequestEventTarget>;
type XhrFailureReason = Extract<
	FetchInterceptorError,
	{ transport: "xhr" }
>["reason"];

/** One `open()` call. It is dropped as soon as nothing is left to observe. */
type XhrExchange = XhrRequestMetadata & {
	headers: [name: string, value: string][];
	/** Present from `send()` until the result arrives. */
	observation?: Observation;
	/** The failed exchange before this one, if its event is still to arrive. */
	superseded?: Observation;
};

const terminalEvents = ["load", "error", "abort", "timeout"] as const;

// Shared by all installations.
const exchanges = new WeakMap<XMLHttpRequest, XhrExchange>();

function takeObservation(xhr: XMLHttpRequest): Observation | undefined {
	const exchange = exchanges.get(xhr);
	const observation = exchange?.observation;

	if (exchange) {
		exchange.observation = undefined;
	}

	return observation;
}

function settle(
	xhr: XMLHttpRequest,
	observation: Observation | undefined,
	event: XhrTerminalEvent,
): void {
	if (!observation) {
		return;
	}

	if (event.type === "load") {
		completeObservation(observation, () => createXhrResponse(xhr));
	} else {
		failObservation(observation, {
			cause: event,
			reason: event.type as XhrFailureReason,
			transport: "xhr",
		});
	}
}

// A single listener identity: a reused XHR never accumulates listeners.
function handleTerminalEvent(event: Event): void {
	const xhr = event.currentTarget as XMLHttpRequest;
	const exchange = exchanges.get(xhr);

	if (!exchange) {
		return;
	}

	// An earlier listener may have reopened the XHR, and the new request may even
	// have finished: then this event is about the exchange before it.
	const isLate = xhr.readyState < 4 || !exchange.observation;

	// Only a request without a status is superseded, so this is a repeated event
	// that Chromium fires for the newer request.
	if (isLate && event.type === "load" && xhr.status !== 0) {
		return;
	}

	const observation = isLate ? exchange.superseded : exchange.observation;
	exchange[isLate ? "superseded" : "observation"] = undefined;

	const isIdle = !exchange.observation && !exchange.superseded;
	const canStillSend = xhr.readyState === 1;

	if (isIdle && !canStillSend) {
		exchanges.delete(xhr);
		for (const type of terminalEvents) {
			xhr.removeEventListener(type, handleTerminalEvent);
		}
	}

	settle(xhr, observation, event as XhrTerminalEvent);
}

/** A failed synchronous request throws from `send()` and fires no event. */
function settleSynchronousFailure(xhr: XMLHttpRequest, error: unknown): void {
	const observation = takeObservation(xhr);
	const name = error instanceof DOMException ? error.name : "";

	if (name === "NetworkError" || name === "TimeoutError") {
		settle(
			xhr,
			observation,
			new ProgressEvent(
				name === "TimeoutError" ? "timeout" : "error",
			) as XhrTerminalEvent,
		);
	}
}

/** Lists the XHR patches separately so each can be retried on its own. */
export function createXhrPatches(
	begin: BeginObservation,
): Record<"open" | "send" | "setRequestHeader", () => () => void> {
	const { prototype } = XMLHttpRequest;

	return {
		open: () =>
			patchMethod(
				prototype,
				"open",
				(originalOpen): XMLHttpRequest["open"] =>
					function (this: XMLHttpRequest, ...args: unknown[]) {
						const previous = exchanges.get(this);

						const finished =
							this.readyState === 4 ? takeObservation(this) : undefined;

						// Reopening discards the response before our listener can run.
						if (finished && this.status !== 0) {
							completeObservation(finished, () => createXhrResponse(this));
						}

						// Set first: `open()` may synchronously lead to `send()`.
						exchanges.set(this, {
							headers: [],
							method: String(args[0]),
							superseded: this.status === 0 ? finished : undefined,
							url: String(args[1]),
						});

						try {
							// Forward the exact arguments: their count selects the overload.
							originalOpen.apply(this, args as Parameters<typeof originalOpen>);
						} catch (error) {
							if (previous) {
								previous.observation ??= exchanges.get(this)?.superseded;
								exchanges.set(this, previous);
							} else {
								exchanges.delete(this);
							}
							throw error;
						}
					},
			),
		setRequestHeader: () =>
			patchMethod(
				prototype,
				"setRequestHeader",
				(originalSetRequestHeader): XMLHttpRequest["setRequestHeader"] =>
					function (this: XMLHttpRequest, ...args) {
						originalSetRequestHeader.apply(this, args);
						exchanges.get(this)?.headers.push([args[0], args[1]]);
					},
			),
		send: () =>
			patchMethod(
				prototype,
				"send",
				(originalSend): XMLHttpRequest["send"] =>
					function (this: XMLHttpRequest, ...args) {
						const exchange = exchanges.get(this);

						// A repeated send always throws and must not disturb the first.
						if (!exchange || exchange.observation) {
							return originalSend.apply(this, args);
						}

						exchange.observation = begin(() =>
							createXhrRequest(exchange, args[0], this.withCredentials),
						);

						if (exchange.observation) {
							for (const type of terminalEvents) {
								this.addEventListener(type, handleTerminalEvent);
							}
						} else if (!exchange.superseded) {
							exchanges.delete(this);
						}

						try {
							originalSend.apply(this, args);
						} catch (error) {
							settleSynchronousFailure(this, error);
							// The page may correct the body and send again.
							if (!exchanges.has(this)) {
								exchanges.set(this, exchange);
							}
							throw error;
						}
					},
			),
	};
}
