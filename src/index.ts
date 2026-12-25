import { addObserver, removeObserver } from "./runtime";
import type { FetchInterceptor, FetchInterceptorOptions } from "./types";

export type {
	FetchInterceptor,
	FetchInterceptorError,
	FetchInterceptorErrorReason,
	FetchInterceptorOptions,
} from "./types";

/**
 * Creates an inactive interceptor. Omitting `matcher` observes every request;
 * call `start()` to register it and `stop()` to restore it.
 */
export function createFetchInterceptor(
	options: FetchInterceptorOptions,
): FetchInterceptor {
	// The copy is unique, so it also identifies this registration.
	const observer = { ...options };
	let isRunning = false;

	return {
		start() {
			if (isRunning) return;

			addObserver(observer);
			isRunning = true;
		},
		stop() {
			if (!isRunning) return;

			removeObserver(observer);
			isRunning = false;
		},
	};
}
