/**
 * Creates a demonstration account and fills its notebook, through the running app only:
 *
 *   node --env-file-if-exists=.env scripts/seed-demo.ts [--base <ORIGIN>] [--email demo@example.test] [--force]
 *
 * It signs in with a magic link read from the development MailPit (a new address signs up),
 * creates an API token named "Seed script" in the settings form, writes the notes through the
 * MCP endpoint, and revokes the token in the settings form before it ends. It refuses to touch
 * notes that already exist unless --force is given. It never prints the token or the session.
 * Set MAILPIT_URL when MailPit is not at http://localhost:8025. See wiki/operations/development.md.
 */
import { parseArgs } from 'node:util';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { parse, unflatten } from 'devalue';
import { DEMO_PATHS, DEMO_STEPS } from './demo-notes.ts';

const TOKEN_NAME = 'Seed script';
const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const usage =
	'Usage: node --env-file-if-exists=.env scripts/seed-demo.ts [--base <url>] [--email <address>] [--force]';

const { values } = parseArgs({
	options: {
		base: { type: 'string', default: process.env.ORIGIN ?? 'http://localhost:5190' },
		email: { type: 'string', default: 'demo@example.test' },
		force: { type: 'boolean', default: false },
		help: { type: 'boolean', default: false }
	}
});

class SeedError extends Error {}

function fail(message: string): never {
	throw new SeedError(message);
}

// --- MailPit --------------------------------------------------------------------------------

async function mailpit<T>(path: string): Promise<T> {
	const res = await fetch(new URL(`/api/v1${path}`, MAILPIT_URL));
	if (!res.ok) fail(`MailPit ${path} answered ${res.status}`);
	return (await res.json()) as T;
}

async function emailIdsTo(to: string): Promise<{ ID: string }[]> {
	const { messages } = await mailpit<{ messages: { ID: string }[] }>(
		`/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=20`
	);
	return messages;
}

/** The magic link of the first email to `to` that is not in `known`. */
async function waitForMagicLink(to: string, known: Set<string>, timeoutMs = 30_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const fresh = (await emailIdsTo(to)).find((m) => !known.has(m.ID));
		if (fresh) {
			const { Text } = await mailpit<{ Text: string }>(`/message/${fresh.ID}`);
			const link = Text.match(/https?:\/\/\S+/g)?.find((l) => l.includes('/magic-link/verify'));
			if (link) return link;
		}
		await new Promise((r) => setTimeout(r, 500));
	}
	return fail(
		`No sign-in email for ${to} within ${timeoutMs / 1000} s. Is MailPit at ${MAILPIT_URL}?`
	);
}

// --- The app, as a browser would use it -------------------------------------------------------

class Session {
	private readonly cookies = new Map<string, string>();
	readonly base: URL;

	constructor(base: URL) {
		this.base = base;
	}

	private remember(res: Response): void {
		for (const line of res.headers.getSetCookie()) {
			const [pair] = line.split(';');
			const at = pair.indexOf('=');
			this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1));
		}
	}

	get signedIn(): boolean {
		return this.cookies.size > 0;
	}

	async fetch(path: string, init: RequestInit = {}): Promise<Response> {
		const headers = new Headers(init.headers);
		headers.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
		const res = await fetch(new URL(path, this.base), { ...init, headers, redirect: 'manual' });
		this.remember(res);
		return res;
	}

	/** Posts a form to a SvelteKit action, with the Origin header the app's CSRF check expects. */
	async action(path: string, fields: Record<string, string>): Promise<unknown> {
		const res = await this.fetch(path, {
			method: 'POST',
			headers: {
				origin: this.base.origin,
				accept: 'application/json',
				'x-sveltekit-action': 'true',
				'content-type': 'application/x-www-form-urlencoded'
			},
			body: new URLSearchParams(fields)
		});
		const result = (await res.json()) as { type: string; status?: number; data?: string };
		if (result.type !== 'success')
			fail(`${path} answered ${result.type} (${result.status ?? res.status})`);
		return result.data ? parse(result.data) : undefined;
	}

	/** The data the server loaded for a page, from its `__data.json`. */
	async pageData<T>(path: string): Promise<T> {
		const res = await this.fetch(`${path}/__data.json`);
		const body = (await res.json()) as { nodes?: ({ type: string; data?: unknown[] } | null)[] };
		const node = body.nodes?.findLast((n) => n?.type === 'data');
		if (!res.ok || !node?.data) fail(`${path} did not return its data (${res.status})`);
		return unflatten(node.data) as T;
	}
}

async function signIn(session: Session, email: string): Promise<void> {
	const known = new Set((await emailIdsTo(email)).map((m) => m.ID));
	const sent = (await session.action('/login', { email })) as {
		form?: { message?: { kind?: string } };
	};
	if (sent.form?.message?.kind !== 'sent') {
		fail(`The sign-in email was not sent (${sent.form?.message?.kind ?? 'no answer'}).`);
	}
	const link = new URL(await waitForMagicLink(email, known));
	// The link names the public address; this run talks to --base.
	const res = await session.fetch(`${link.pathname}${link.search}`);
	if (res.status >= 400 || !session.signedIn) fail(`The sign-in link was refused (${res.status}).`);
}

async function createToken(session: Session): Promise<string> {
	const data = (await session.action('/settings/connections?/createToken', {
		name: TOKEN_NAME,
		access: 'write',
		folders: 'all'
	})) as { form: { message?: { kind: string; token?: string } } };
	const message = data.form.message;
	if (message?.kind !== 'created' || !message.token) {
		fail(
			`No API token was created (${message?.kind ?? 'no answer'}). Revoke an old one in settings.`
		);
	}
	return message.token;
}

/** Revokes every active token with the script's name, through the settings form. */
async function revokeTokens(session: Session): Promise<number> {
	const { connections } = await session.pageData<{
		connections: { id: string; name: string; kind: string; status: string }[];
	}>('/settings/connections');
	const mine = connections.filter(
		(c) => c.kind === 'api_token' && c.status === 'active' && c.name === TOKEN_NAME
	);
	for (const c of mine) await session.action('/settings/connections?/revoke', { id: c.id });
	return mine.length;
}

// --- The notebook, through MCP ---------------------------------------------------------------

async function call(client: Client, name: string, args: Record<string, unknown>) {
	const result = await client.callTool({ name, arguments: args });
	if (result.isError) {
		const content = result.content as { type: string; text?: string }[];
		fail(`${name} failed: ${content.map((c) => c.text ?? '').join(' ')}`);
	}
	return result.structuredContent as Record<string, unknown> | undefined;
}

async function seedNotebook(session: Session, token: string, force: boolean): Promise<number> {
	const client = new Client({ name: 'seed-demo', version: '1.0.0' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL('/mcp', session.base), {
			requestInit: { headers: { Authorization: `Bearer ${token}` } }
		})
	);
	try {
		const listed = await call(client, 'list_notes', { limit: 500 });
		const existing = new Set((listed?.notes as { path: string }[]).map((n) => n.path));
		const clash = DEMO_PATHS.filter((p) => existing.has(p));
		if (clash.length > 0 && !force) {
			fail(
				`${clash.length} of the demo notes already exist, so nothing was written. Use --force to replace them.`
			);
		}
		for (const step of DEMO_STEPS) await call(client, step.tool, step.args);
		return DEMO_PATHS.length;
	} finally {
		await client.close();
	}
}

// --- Run ------------------------------------------------------------------------------------

async function main(): Promise<void> {
	if (values.help) {
		console.log(usage);
		return;
	}
	const session = new Session(new URL(values.base));
	await signIn(session, values.email);
	console.log(`Signed in as ${values.email}.`);
	try {
		const token = await createToken(session);
		const count = await seedNotebook(session, token, values.force);
		console.log(`Wrote ${count} notes (${DEMO_STEPS.length} MCP calls).`);
		console.log(`Notebook: ${new URL('/notes', session.base).href}`);
	} finally {
		const revoked = await revokeTokens(session);
		console.log(`Revoked ${revoked} "${TOKEN_NAME}" token${revoked === 1 ? '' : 's'}.`);
	}
}

try {
	await main();
} catch (err) {
	console.error(err instanceof SeedError ? err.message : err);
	process.exitCode = 1;
}
