import pino, { type LoggerOptions } from 'pino';
import { dev } from '$app/env';
import { safeMessage, serializeArgs, serializeError } from '#lib/server/log-errors.ts';

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return (
		typeof value === 'object' &&
		value !== null &&
		!Array.isArray(value) &&
		!(value instanceof Error)
	);
}

export const loggerOptions: LoggerOptions = {
	level: dev ? 'debug' : 'info',
	redact: ['req.headers.authorization', 'req.headers.cookie', '*.token', '*.password', '*.secret'],
	// Errors never log the values of a failed query (log-errors.ts).
	serializers: { err: serializeError, error: serializeError },
	hooks: {
		logMethod(args, method) {
			// `logger.error(err)` would otherwise use the raw message as the log line. Every other
			// argument stays: an object joins the fields, a message with its values goes on as
			// pino reads them, and anything else goes in `args`.
			const [first, ...rest] = args as unknown[];
			if (!(first instanceof Error)) return method.apply(this, args);
			const fields: Record<string, unknown> = {};
			let tail = rest;
			if (isPlainObject(tail[0])) {
				Object.assign(fields, tail[0]);
				tail = tail.slice(1);
			}
			fields.err = first;
			if (typeof tail[0] === 'string') return method.apply(this, [fields, ...tail] as never);
			if (tail.length > 0) fields.args = serializeArgs(tail);
			return method.apply(this, [fields, safeMessage(first.message)] as never);
		}
	}
};

export const logger = pino(loggerOptions);

/**
 * A line of Better Auth's own log: its first error as `err`, and every other argument in
 * `args`, serialized so the values of a failed query stay out.
 */
export function logBetterAuth(
	log: pino.Logger,
	level: 'debug' | 'info' | 'warn' | 'error',
	message: string,
	args: unknown[]
): void {
	const err = args.find((arg) => arg instanceof Error);
	const others = args.filter((arg) => arg !== err);
	log[level](
		{ err, ...(others.length > 0 ? { args: serializeArgs(others) } : {}) },
		`better-auth: ${message}`
	);
}
