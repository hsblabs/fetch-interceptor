type Method = (...args: never[]) => unknown;

/**
 * Replaces `target[key]` and returns a function that restores it. Restoration
 * throws while the property is not writable, so callers can retry it.
 *
 * If other code has wrapped the replacement in the meantime, restoring would
 * discard that wrapper. The replacement is left in its chain instead, and only
 * delegates to the original from then on.
 */
export function patchMethod<K extends PropertyKey, F extends Method>(
	target: Record<K, F>,
	key: K,
	wrap: (original: F) => F,
): () => void {
	const original = target[key];
	const wrapped = wrap(original);
	let retired = false;

	const replacement = function (this: unknown, ...args: never[]) {
		return (retired ? original : wrapped).apply(this, args);
	} as F;

	target[key] = replacement;

	return function restore() {
		if (target[key] === replacement) {
			target[key] = original;
		} else {
			retired = true;
		}
	};
}
