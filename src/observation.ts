import type { FetchInterceptorError, FetchInterceptorOptions } from "./types";

export type Observer = Readonly<FetchInterceptorOptions>;

/** The observers that matched one request, fixed when the request starts. */
export type Observation = readonly Readonly<{
	observer: Observer;
	request: Request;
}>[];

/** Returns `undefined` when nobody observes the request. */
export type BeginObservation = (
	createRequest: () => Request,
) => Observation | undefined;

function report(source: string, error: unknown): void {
	try {
		console.error(
			`[fetch-interceptor] ${source} failed. The original request result was preserved.`,
			error,
		);
	} catch {
		// Ignore logging failures to keep interception observational.
	}
}

function runCallback(
	source: string,
	callback: () => void | Promise<void>,
): void {
	try {
		Promise.resolve(callback()).catch((error) => report(source, error));
	} catch (error) {
		report(source, error);
	}
}

function matches({ matcher }: Observer, request: Request): boolean {
	if (!matcher) {
		return true;
	}

	try {
		return matcher(request);
	} catch (error) {
		report("matcher callback", error);
		return false;
	}
}

/** Gives every observer its own copy; the last one takes the source itself. */
function copyFor<T extends Request | Response>(
	source: T,
	index: number,
	count: number,
): T {
	return index === count - 1 ? source : (source.clone() as T);
}

export function beginObservation(
	observers: readonly Observer[],
	createRequest: () => Request,
): Observation | undefined {
	if (observers.length === 0) {
		return undefined;
	}

	try {
		const source = createRequest();
		const observation = observers
			.map((observer, index) => ({
				observer,
				request: copyFor(source, index, observers.length),
			}))
			.filter(({ observer, request }) => matches(observer, request));

		return observation.length > 0 ? observation : undefined;
	} catch (error) {
		report("request observation", error);
		return undefined;
	}
}

/** `createResponse` must return a response that nothing else reads. */
export function completeObservation(
	observation: Observation,
	createResponse: () => Response,
): void {
	let responses: Response[];

	try {
		const source = createResponse();
		responses = observation.map((_, index) =>
			copyFor(source, index, observation.length),
		);
	} catch (error) {
		report("response observation", error);
		return;
	}

	observation.forEach(({ observer, request }, index) => {
		runCallback("onIntercept callback", () =>
			observer.onIntercept(request, responses[index] as Response),
		);
	});
}

export function failObservation(
	observation: Observation,
	error: FetchInterceptorError,
): void {
	for (const { observer, request } of observation) {
		runCallback("onError callback", () => observer.onError?.(request, error));
	}
}
