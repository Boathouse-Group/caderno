/**
 * Measures what the welcome email (A1) adds to a sign-up, against the test database (issue #47).
 * Skipped in the normal suite. Run it alone, with an SMTP server that delivers nowhere outside:
 *
 *   MEASURE_WELCOME=1 MEASURE_SMTP=<mailpit host>:1025 \
 *     pnpm exec vitest run --project server --silent=false scripts/welcome-email-timing.spec.ts
 *
 * It times a whole sign-up by code (`signInEmailOTP`, which creates the account and the session
 * and runs the account-creation hook) with the real SMTP transport against three servers: the
 * one `MEASURE_SMTP` names (a mail catcher), a local server that answers every command after
 * `MEASURE_SMTP_DELAY_MS` (2000 by default), and a local server that refuses every recipient.
 * The two local servers start and stop with this file. It prints the median, the 10th and the
 * 90th percentiles of each, how many emails went during the sign-ups, and what the next two email
 * ticks sent to the mail catcher.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

type Target = 'catcher' | 'slow' | 'refusing';

const probe = vi.hoisted<{
	target: Target;
	ports: Record<Exclude<Target, 'catcher'>, number>;
	sent: number;
	failed: number;
}>(() => ({
	target: 'catcher',
	ports: { slow: 0, refusing: 0 },
	sent: 0,
	failed: 0
}));

vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

// The app's SMTP send, through a real transport to the server of the current target.
vi.mock('#lib/server/mail.ts', async () => {
	const { default: nodemailer } = await import('nodemailer');
	const { smtpTransportOptions } = await import('#lib/server/smtp-transport.ts');
	const { recordEmailFailure } = await import('#lib/server/emails/failures.ts');
	const [catcherHost, catcherPort] = (process.env.MEASURE_SMTP ?? 'localhost:1025').split(':');
	const transportFor = (target: Target) =>
		nodemailer.createTransport(
			smtpTransportOptions(
				target === 'catcher'
					? { host: catcherHost, port: Number(catcherPort), secure: false }
					: { host: '127.0.0.1', port: probe.ports[target], secure: false }
			)
		);
	return {
		logOnlyMail: false,
		sendMail: async ({
			kind,
			...mail
		}: {
			kind: string;
			to: string;
			subject: string;
			text: string;
			html: string;
		}) => {
			try {
				await transportFor(probe.target).sendMail({ from: 'Test <test@example.com>', ...mail });
				probe.sent++;
			} catch (err) {
				probe.failed++;
				await recordEmailFailure(kind, err);
				throw err;
			}
		}
	};
});

const { db } = await import('#lib/server/db/index.ts');
const { instance } = await import('#lib/server/db/schema.ts');
const { auth } = await import('#lib/server/auth.ts');
const { createSignInCode } = await import('#lib/server/sign-in/code.ts');
const { instanceState } = await import('#lib/server/instance/setup.ts');
const { runEmailTick } = await import('#lib/server/emails/engine.ts');

const DELAY_MS = Number(process.env.MEASURE_SMTP_DELAY_MS ?? 2000);

/** The open connections to the local servers, closed with them. */
const sockets = new Set<Socket>();

/**
 * A minimal SMTP server on a free local port: every reply waits `delayMs`, and with `refuse`
 * every recipient gets a 550. It keeps nothing it receives.
 */
function fakeSmtp(delayMs: number, refuse: boolean): Promise<Server> {
	const server = createServer((socket: Socket) => {
		sockets.add(socket);
		socket.on('close', () => sockets.delete(socket));
		let buffer = '';
		let inData = false;
		const reply = (line: string, end = false) =>
			setTimeout(() => {
				if (socket.destroyed) return;
				socket.write(`${line}\r\n`);
				if (end) socket.end();
			}, delayMs);
		reply('220 fake ESMTP');
		socket.on('data', (chunk) => {
			buffer += chunk.toString('latin1');
			for (;;) {
				if (inData) {
					const end = buffer.indexOf('\r\n.\r\n');
					if (end < 0) return;
					buffer = buffer.slice(end + 5);
					inData = false;
					reply('250 queued');
					continue;
				}
				const eol = buffer.indexOf('\r\n');
				if (eol < 0) return;
				const command = buffer.slice(0, eol).toUpperCase();
				buffer = buffer.slice(eol + 2);
				if (command.startsWith('EHLO')) reply('250-fake\r\n250 8BITMIME');
				else if (command.startsWith('RCPT')) reply(refuse ? '550 mailbox refused' : '250 OK');
				else if (command.startsWith('DATA')) {
					inData = true;
					reply('354 go on');
				} else if (command.startsWith('QUIT')) reply('221 bye', true);
				else reply('250 OK');
			}
		});
		socket.on('error', () => undefined);
	});
	return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function quantile(sorted: number[], q: number): number {
	const i = (sorted.length - 1) * q;
	const lo = Math.floor(i);
	return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

function summary(label: string, ms: number[]): string {
	const sorted = [...ms].sort((a, b) => a - b);
	const f = (n: number) => n.toFixed(1);
	return `${label}: median ${f(quantile(sorted, 0.5))} ms, p10 ${f(quantile(sorted, 0.1))}, p90 ${f(quantile(sorted, 0.9))} (n=${sorted.length})`;
}

/** A new account by the code in the sign-in email; only the code's check is timed. */
async function signUp(): Promise<number> {
	const email = `${randomUUID()}@example.test`;
	const otp = await createSignInCode(email);
	const start = performance.now();
	const res = await auth.api.signInEmailOTP({ body: { email, otp }, headers: new Headers() });
	const ms = performance.now() - start;
	expect(res.user.email).toBe(email);
	// Let what the sign-up left in the background finish before the next one.
	await new Promise((resolve) => setTimeout(resolve, 50));
	return ms;
}

async function runs(target: Target, warmUp: number, count: number): Promise<number[]> {
	probe.target = target;
	const samples: number[] = [];
	for (let i = 0; i < warmUp + count; i++) {
		const ms = await signUp();
		if (i >= warmUp) samples.push(ms);
	}
	return samples;
}

describe.skipIf(!process.env.MEASURE_WELCOME)('the welcome email at sign-up', () => {
	const servers: Server[] = [];

	beforeAll(async () => {
		await instanceState();
		await db.update(instance).set({ signups: 'open' });
		for (const [target, refuse] of [
			['slow', false],
			['refusing', true]
		] as const) {
			const server = await fakeSmtp(refuse ? 0 : DELAY_MS, refuse);
			servers.push(server);
			probe.ports[target] = (server.address() as AddressInfo).port;
		}
	});
	afterAll(async () => {
		for (const socket of sockets) socket.destroy();
		for (const server of servers) await new Promise((resolve) => server.close(resolve));
	});

	it('costs what this prints', { timeout: 900_000 }, async () => {
		const lines = [
			summary('sign-up, mail catcher', await runs('catcher', 3, 30)),
			summary(`sign-up, SMTP answering after ${DELAY_MS} ms`, await runs('slow', 1, 5)),
			summary('sign-up, SMTP refusing the recipient', await runs('refusing', 2, 15)),
			`sends during the sign-ups: ${probe.sent} delivered, ${probe.failed} failed`
		];
		// Where the welcome email is left to the email tick, it goes there, once per account.
		probe.target = 'catcher';
		for (const pass of ['first', 'second']) {
			probe.sent = 0;
			probe.failed = 0;
			const start = performance.now();
			await runEmailTick();
			lines.push(
				`${pass} email tick to the mail catcher: ${probe.sent} delivered, ${probe.failed} failed, ${(performance.now() - start).toFixed(0)} ms`
			);
		}
		console.log(lines.join('\n'));
	});
});
