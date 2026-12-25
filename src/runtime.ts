import { patchFetch } from "./fetch";
import {
	type BeginObservation,
	beginObservation,
	type Observer,
} from "./observation";
import { createXhrPatches } from "./xhr";

// Replaced rather than mutated, so a request in progress keeps its own list.
let observers: readonly Observer[] = [];

// Patches currently in place. A failed restoration stays here to be retried.
const restorers = new Map<string, () => void>();

const begin: BeginObservation = (createRequest) =>
	beginObservation(observers, createRequest);

function throwErrors(message: string, errors: readonly unknown[]): void {
	if (errors.length > 0) {
		throw errors.length === 1 ? errors[0] : new AggregateError(errors, message);
	}
}

function restore(names: Iterable<string>): unknown[] {
	const errors: unknown[] = [];

	for (const name of names) {
		try {
			restorers.get(name)?.();
			restorers.delete(name);
		} catch (error) {
			errors.push(error);
		}
	}

	return errors;
}

function installMissingPatches(): void {
	const patches = {
		fetch: () => patchFetch(begin),
		...(typeof XMLHttpRequest === "undefined" ? {} : createXhrPatches(begin)),
	};
	const installed: string[] = [];

	try {
		for (const [name, install] of Object.entries(patches)) {
			if (!restorers.has(name)) {
				restorers.set(name, install());
				installed.push(name);
			}
		}
	} catch (error) {
		throwErrors(
			"Failed to install interception and restore the original globals.",
			[error, ...restore(installed)],
		);
	}
}

export function addObserver(observer: Observer): void {
	installMissingPatches();
	observers = [...observers, observer];
}

export function removeObserver(observer: Observer): void {
	const remaining = observers.filter((other) => other !== observer);

	if (remaining.length === 0) {
		throwErrors(
			"Failed to restore one or more original globals.",
			restore([...restorers.keys()]),
		);
	}

	observers = remaining;
}
