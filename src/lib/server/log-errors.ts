/**
 * How errors reach the log. Drizzle's query errors put the statement's parameters in their
 * message (`Failed query: <sql>\nparams: <values>`), in their stack and in `params`, and the
 * parameters hold client addresses (rate-limit keys, a session's `ip_address`). PostgreSQL's
 * own errors can carry the values too (`detail` quotes the key or the failing row, and the
 * driver may attach `parameters`). The privacy policy promises that the server's error logs
 * never keep an address, so every error is logged through `serializeError`: the query text,
 * the error code and the stack stay, the values never do.
 */

/**
 * Fields that carry the values of a statement or the row it failed on: the driver's parameters,
 * and PostgreSQL's `detail` and `where` (the context, which can quote values), `hint` and
 * `internal_query` (the statement a function ran, with its values).
 */
const VALUE_FIELDS = new Set([
	'params',
	'parameters',
	'args',
	'values',
	'detail',
	'where',
	'hint',
	'internal_query'
]);

/** Drizzle's message ends with the parameter list; it can span lines when a value does. */
const PARAMS_PART = /\nparams: [\s\S]*$/;

const MAX_DEPTH = 8;

function isErrorLike(value: unknown): value is Error {
	return (
		value instanceof Error ||
		(typeof value === 'object' &&
			value !== null &&
			typeof (value as Error).message === 'string' &&
			typeof (value as Error).stack === 'string')
	);
}

/** An error's message without the parameter list of a failed query. */
export function safeMessage(message: string): string {
	return message.replace(PARAMS_PART, '');
}

/**
 * A plain object for the log: type, message, stack, the error's own fields except the ones
 * that carry values, and its causes (and the errors of an AggregateError) the same way.
 */
export function serializeError(err: unknown, depth = 0, seen = new Set<unknown>()): unknown {
	if (!isErrorLike(err)) return err;
	if (seen.has(err) || depth > MAX_DEPTH) return { type: err.name, message: '[circular]' };
	seen.add(err);

	const message = safeMessage(err.message);
	const out: Record<string, unknown> = {
		type: err.constructor?.name ?? err.name,
		message,
		// The stack's first lines repeat the message, parameters included.
		stack: err.stack?.replace(err.message, () => message)
	};
	for (const key of Object.keys(err)) {
		if (key in out || key === 'cause' || key === 'errors' || VALUE_FIELDS.has(key)) continue;
		const value = (err as unknown as Record<string, unknown>)[key];
		out[key] = isErrorLike(value) ? serializeError(value, depth + 1, seen) : value;
	}
	if (err.cause !== undefined) out.cause = serializeError(err.cause, depth + 1, seen);
	const errors = (err as { errors?: unknown }).errors;
	if (Array.isArray(errors)) {
		out.errors = errors.map((inner) => serializeError(inner, depth + 1, seen));
	}
	return out;
}

/**
 * Arguments of a log call that are logged as they are: errors serialized, and the fields that
 * carry values dropped from a plain object (one level deep, errors inside it serialized).
 */
export function serializeArgs(args: unknown[]): unknown[] {
	return args.map((arg) => {
		if (isErrorLike(arg)) return serializeError(arg);
		if (typeof arg !== 'object' || arg === null || Array.isArray(arg)) return arg;
		return Object.fromEntries(
			Object.entries(arg)
				.filter(([key]) => !VALUE_FIELDS.has(key))
				.map(([key, value]) => [key, isErrorLike(value) ? serializeError(value) : value])
		);
	});
}
