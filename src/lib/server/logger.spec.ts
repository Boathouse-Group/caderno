import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { safeMessage, serializeError } from '#lib/server/log-errors.ts';
import { logBetterAuth, loggerOptions } from '#lib/server/logger.ts';

const IP = '203.0.113.77';

interface SerializedError {
	message: string;
	stack: string;
	query?: string;
	params?: unknown;
	cause: { code: string; message: string };
}

/** A logger with the app's options writing to memory, and the lines it has written. */
function capture() {
	const lines: string[] = [];
	const stream = new Writable({
		write(chunk, _encoding, done) {
			lines.push(String(chunk));
			done();
		}
	});
	return { log: pino(loggerOptions, stream), lines };
}

/** A query that fails in PostgreSQL, with an address among its parameters. */
async function failingQuery(): Promise<Error> {
	try {
		await db.execute(sql`select * from no_such_table where key = ${`signin_ip:${IP}`}`);
	} catch (err) {
		return err as Error;
	}
	throw new Error('the query should have failed');
}

describe('arguments after an error', () => {
	const record = (line: string) => JSON.parse(line) as Record<string, unknown>;

	it('keeps an object that follows the error, as fields of the line', () => {
		const { log, lines } = capture();
		log.error(new Error('boom'), { step: 'x' } as never);
		expect(record(lines[0])).toMatchObject({ step: 'x', msg: 'boom', err: { message: 'boom' } });
	});

	it('keeps the message, and the object before it', () => {
		const { log, lines } = capture();
		log.error(new Error('boom'), 'it failed for %s', 'ana');
		expect(record(lines[0])).toMatchObject({ msg: 'it failed for ana' });
		const other = capture();
		Reflect.apply(other.log.error, other.log, [new Error('boom'), { step: 'x' }, 'it failed']);
		expect(record(other.lines[0])).toMatchObject({ step: 'x', msg: 'it failed' });
	});

	it('puts any other argument in args, scrubbed', () => {
		const { log, lines } = capture();
		const query = Object.assign(new Error(`Failed query: select 1\nparams: ${IP}`), {
			params: [IP]
		});
		Reflect.apply(log.error, log, [new Error('boom'), 42, query]);
		expect(lines[0]).not.toContain(IP);
		expect(record(lines[0])).toMatchObject({
			msg: 'boom',
			args: [42, { message: 'Failed query: select 1' }]
		});
	});

	it('leaves a call without an error as it was', () => {
		const { log, lines } = capture();
		log.info({ step: 'x' }, 'fine');
		expect(record(lines[0])).toMatchObject({ step: 'x', msg: 'fine' });
	});
});

describe("Better Auth's own log", () => {
	it('keeps the first error as err and every other argument in args, without query values', () => {
		const { log, lines } = capture();
		const failed = Object.assign(new Error('insert failed'), { detail: `Key (ip)=(${IP})` });
		const second = Object.assign(new Error(`Failed query: select 1\nparams: ${IP}`), {
			params: [IP]
		});
		logBetterAuth(log, 'error', 'session', [
			failed,
			{ userId: 'u1', params: [IP] },
			'extra',
			second
		]);
		expect(lines[0]).not.toContain(IP);
		expect(JSON.parse(lines[0])).toMatchObject({
			msg: 'better-auth: session',
			err: { message: 'insert failed' },
			args: [{ userId: 'u1' }, 'extra', { message: 'Failed query: select 1' }]
		});
	});

	it('writes no args when there is nothing else', () => {
		const { log, lines } = capture();
		logBetterAuth(log, 'warn', 'slow', []);
		expect(JSON.parse(lines[0])).not.toHaveProperty('args');
	});
});

describe('errors in the log', () => {
	it('starts from an error that does carry the address', async () => {
		const err = await failingQuery();
		expect(err.message).toContain(IP);
		expect(err.stack).toContain(IP);
		expect(JSON.stringify(err)).toContain(IP);
	});

	it('keeps the address of a failed query out of the line, in every shape of a logged error', async () => {
		const err = await failingQuery();
		for (const write of [
			(log: pino.Logger) => log.error({ err }, 'under err'),
			(log: pino.Logger) => log.error({ error: err }, 'under error'),
			(log: pino.Logger) => log.error(err),
			(log: pino.Logger) => log.warn({ err: new Error('outer', { cause: err }) }, 'as a cause')
		]) {
			const { log, lines } = capture();
			write(log);
			expect(lines).toHaveLength(1);
			expect(lines[0]).not.toContain(IP);
		}
	});

	it('keeps the query text, the error code and the stack', async () => {
		const err = await failingQuery();
		const { log, lines } = capture();
		log.error({ err }, 'failed');
		const record = JSON.parse(lines[0]) as { err: SerializedError };
		expect(record.err.message).toContain(
			'Failed query: select * from no_such_table where key = $1'
		);
		expect(record.err.query).toContain('no_such_table');
		expect(record.err.stack).toContain('Failed query');
		expect(record.err.stack).toMatch(/\n\s+at /);
		// PostgreSQL's own error, as the cause.
		expect(record.err.cause.code).toBe('42P01');
		expect(record.err.cause.message).toContain('no_such_table');
		expect(record.err.params).toBeUndefined();
	});

	it('drops the fields that carry values, also on errors that are not Drizzle`s', () => {
		const failure = Object.assign(new Error('duplicate key'), {
			code: '23505',
			detail: `Key (key)=(contact_ip:${IP}) already exists.`,
			parameters: [IP],
			args: [IP],
			table: 'rate_limit'
		});
		const out = serializeError(failure) as Record<string, unknown>;
		expect(JSON.stringify(out)).not.toContain(IP);
		expect(out).toMatchObject({ code: '23505', table: 'rate_limit', message: 'duplicate key' });
	});

	it('cuts the parameter list from a message, also when a value spans lines', () => {
		expect(safeMessage(`Failed query: select 1\nparams: a,${IP}\nmore,b`)).toBe(
			'Failed query: select 1'
		);
		expect(safeMessage('plain message')).toBe('plain message');
	});

	it('drops where, hint and internal_query of PostgreSQL errors through the cause chain', () => {
		const pg = Object.assign(new Error('insert failed'), {
			code: '23505',
			where: `SQL statement "insert into t values ('${IP}')"`,
			hint: `Try ${IP}`,
			internal_query: `insert into t values ('${IP}')`,
			table_name: 'rate_limit'
		});
		const out = serializeError(new Error('outer', { cause: new Error('mid', { cause: pg }) }));
		expect(JSON.stringify(out)).not.toContain(IP);
		const inner = (out as { cause: { cause: Record<string, unknown> } }).cause.cause;
		expect(inner).toMatchObject({ code: '23505', table_name: 'rate_limit' });
		for (const key of ['where', 'hint', 'internal_query']) expect(inner).not.toHaveProperty(key);
	});

	it('survives a cause that points back at its error', () => {
		const a = new Error('a');
		const b = new Error('b', { cause: a });
		a.cause = b;
		expect(() => serializeError(a)).not.toThrow();
	});
});
