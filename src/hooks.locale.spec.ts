import { eq } from 'drizzle-orm';
import type { Handle } from '@sveltejs/kit/hooks';
import { expect, it, vi } from 'vitest';
import { createUser } from '../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailPreference } from '#lib/server/db/schema.ts';
import { cookieName } from '#lib/paraglide/runtime.js';

const session = vi.hoisted(() => ({ userId: '' }));

vi.mock('#lib/server/auth.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/auth.ts')>();
	return {
		...actual,
		auth: {
			...actual.auth,
			api: {
				...actual.auth.api,
				getSession: () => Promise.resolve({ session: {}, user: { id: session.userId } })
			}
		}
	};
});
// `sequence` needs a request store that only the server runtime makes: keep the handlers apart.
vi.mock('@sveltejs/kit/hooks', () => ({ sequence: (...handlers: unknown[]) => handlers }));
vi.mock('better-auth/svelte-kit', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	svelteKitHandler: ({
		event,
		resolve
	}: {
		event: unknown;
		resolve: (event: unknown) => Promise<Response>;
	}) => resolve(event)
}));

const storedLocale = async (userId: string) =>
	(
		await db
			.select({ locale: emailPreference.locale })
			.from(emailPreference)
			.where(eq(emailPreference.userId, userId))
	)[0]?.locale;

/** One request through the hook that works on the session, from a person whose cookie says `chosen`. */
async function request(handlers: Handle[], chosen: string): Promise<void> {
	const handle = handlers[handlers.length - 1];
	const url = new URL('http://localhost/healthz');
	const event = {
		url,
		request: new Request(url, { headers: { cookie: `${cookieName}=${chosen}` } }),
		locals: {},
		cookies: { get: (name: string) => (name === cookieName ? chosen : undefined) },
		getClientAddress: () => '127.0.0.1'
	};
	const resolve = () => Promise.resolve(new Response('ok'));
	await handle({ event, resolve } as unknown as Parameters<Handle>[0]);
}

// Loading hooks.server.ts imports the whole server graph.
it(
	'stores the language of the cookie even when another process changed it in between',
	{
		timeout: 30_000
	},
	async () => {
		const { handle } = (await import('./hooks.server')) as unknown as { handle: Handle[] };
		session.userId = await createUser();

		await request(handle, 'en');
		expect(await storedLocale(session.userId)).toBe('en');

		// Another app process stores the other language; the cookie still says English.
		await db
			.update(emailPreference)
			.set({ locale: 'pt-pt' })
			.where(eq(emailPreference.userId, session.userId));

		await request(handle, 'en');
		expect(await storedLocale(session.userId)).toBe('en');
	}
);
