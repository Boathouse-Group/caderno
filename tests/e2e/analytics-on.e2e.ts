import { expect, test, type BrowserContext, type Page } from './helpers/test';
import { sql } from './helpers/database';
import { signUp } from './helpers/flows';
import type { Captured } from './helpers/fake-posthog';
import { fakePostHog, testProvider } from './helpers/test-provider';

/**
 * PostHog with a key (decision 0097), on the second app, which sends to a fake PostHog that
 * keeps every request decompressed (fake-posthog.ts) and whose project settings turn on
 * everything they can. A person signs up, makes a folder and a note, reads, searches and edits:
 * none of what they wrote or typed reaches PostHog, every URL is a route id, the browser keeps
 * nothing in its storage, and it connects only to the app. Sign-ups refused while sign-ups are
 * closed are counted by the server, without the address.
 */

test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const email = `e2e-posthog-${stamp}@${testProvider.allowedDomain}`;
const folder = `Zanzibar${stamp}`;
const note = `Quokka${stamp}`;
const body = `Narwhal body ${stamp}`;
const typed = `Pangolin typed ${stamp}`;
const search = `Axolotl${stamp}`;
/** Written to the browser's console during the recording; the project's settings ask for console capture. */
const consoleLine = `Platypus console ${stamp}`;

async function captured(): Promise<Captured[]> {
	return (await fetch(`${fakePostHog.host}/__captured`)).json() as Promise<Captured[]>;
}

async function resetCaptured(): Promise<void> {
	await fetch(`${fakePostHog.host}/__reset`);
}

interface CapturedEvent {
	event: string;
	distinct_id?: string;
	options?: Record<string, unknown>;
	properties: Record<string, unknown>;
	$set?: Record<string, unknown>;
	$set_once?: Record<string, unknown>;
}

/** Every event in the captured requests: a batch is an array, a single event an object. */
function eventsIn(requests: Captured[]): CapturedEvent[] {
	return requests.flatMap((request) => {
		try {
			const parsed: unknown = JSON.parse(request.body);
			const list = Array.isArray(parsed)
				? parsed
				: ((parsed as { batch?: unknown[] }).batch ?? [parsed]);
			return list
				.filter(
					(item): item is CapturedEvent => !!item && typeof item === 'object' && 'event' in item
				)
				.map((item) => ({
					...item,
					// The browser puts it among the properties, the server SDK beside them.
					distinct_id: item.distinct_id ?? (item.properties?.distinct_id as string | undefined)
				}));
		} catch {
			return [];
		}
	});
}

/** Waits until the fake PostHog has received what `ready` looks for. */
async function waitFor(ready: (events: CapturedEvent[]) => boolean, what: string): Promise<void> {
	await expect
		.poll(async () => ready(eventsIn(await captured())), { message: what, timeout: 45_000 })
		.toBe(true);
}

interface StorageWrite {
	area: string;
	key: string;
	op: string;
	/** The frame that called it, for a failure's message. */
	from?: string;
}

/**
 * Records every write to cookies, localStorage, sessionStorage and IndexedDB from the first
 * script of every page on, across full loads.
 */
async function watchStorage(context: BrowserContext): Promise<StorageWrite[]> {
	const writes: StorageWrite[] = [];
	await context.exposeBinding('__storageWrite', (_source, write: StorageWrite) => {
		writes.push(write);
	});
	await context.addInitScript(() => {
		const record = (window as unknown as { __storageWrite: (w: unknown) => void }).__storageWrite;
		const areaOf = (store: Storage) => (store === window.localStorage ? 'local' : 'session');
		/** A prototype's own function, to call with the right `this` from the wrapper. */
		const own = <T>(proto: object, name: string) =>
			Object.getOwnPropertyDescriptor(proto, name)!.value as T;
		const setItem = own<(this: Storage, key: string, value: string) => void>(
			Storage.prototype,
			'setItem'
		);
		const removeItem = own<(this: Storage, key: string) => void>(Storage.prototype, 'removeItem');
		const clear = own<(this: Storage) => void>(Storage.prototype, 'clear');
		Storage.prototype.setItem = function (key: string, value: string) {
			record({ area: areaOf(this), key, op: 'set', from: new Error().stack?.split('\n')[2] });
			setItem.call(this, key, value);
		};
		Storage.prototype.removeItem = function (key: string) {
			record({ area: areaOf(this), key, op: 'remove' });
			removeItem.call(this, key);
		};
		Storage.prototype.clear = function () {
			record({ area: areaOf(this), key: '*', op: 'clear' });
			clear.call(this);
		};
		const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!;
		const { get: getCookie, set: setCookie } = cookie as {
			get: (this: Document) => string;
			set: (this: Document, value: string) => void;
		};
		Object.defineProperty(Document.prototype, 'cookie', {
			configurable: true,
			get(this: Document) {
				return getCookie.call(this);
			},
			set(this: Document, value: string) {
				record({ area: 'cookie', key: String(value).split('=')[0].trim(), op: 'set' });
				setCookie.call(this, value);
			}
		});
		const open = own<(this: IDBFactory, name: string, version?: number) => IDBOpenDBRequest>(
			IDBFactory.prototype,
			'open'
		);
		IDBFactory.prototype.open = function (name: string, version?: number) {
			record({ area: 'indexeddb', key: name, op: 'open' });
			return open.call(this, name, version);
		};
	});
	return writes;
}

/**
 * The app's own storage: the sidebar's state and width, a cookie and a localStorage key each
 * (decisions 0063 and 0162), and SvelteKit's scroll positions and snapshots in sessionStorage.
 */
const isAppKey = (key: string) =>
	key === 'notes-sidebar' || key === 'notes-sidebar-width' || key.startsWith('sveltekit:');

/** An elements chain with a tag and a position per element and nothing else. */
const CHAIN =
	/^[a-z][a-z0-9-]*:nth-child="\d+"nth-of-type="\d+"(;[a-z][a-z0-9-]*:nth-child="\d+"nth-of-type="\d+")*$/i;

let context: BrowserContext;
let page: Page;
let writes: StorageWrite[];
const requested: string[] = [];
const scripts: { url: string; posthog: boolean }[] = [];

/** A desktop Chrome's user agent: the SDK drops the events of a headless browser as a bot's. */
const PERSON_UA =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

test.beforeAll(async ({ browser }) => {
	context = await browser.newContext({ userAgent: PERSON_UA });
	// Nor a browser that says it is driven by automation, or whose brands name headless Chrome.
	await context.addInitScript(() => {
		Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
		Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
	});
	writes = await watchStorage(context);
	page = await context.newPage();
	page.on('request', (request) => requested.push(request.url()));
	page.on('response', async (response) => {
		if (response.request().resourceType() !== 'script') return;
		const code = await response.text().catch(() => '');
		scripts.push({ url: response.url(), posthog: code.includes('__PosthogExtensions__') });
	});
});

test.afterAll(() => context.close());

test('nothing a person writes or types reaches PostHog, and the browser keeps nothing', async ({
	baseURL
}) => {
	const origin = new URL(baseURL!).origin;
	await resetCaptured();

	await test.step('sign up, typing the email', async () => {
		await signUp(page, email);
		await page.waitForLoadState('networkidle');
	});

	await test.step('a folder and a note with a body, typed in the dialogs and the editor', async () => {
		await page.getByTestId('new-folder').click();
		const folderDialog = page.getByRole('dialog', { name: 'New folder' });
		await folderDialog.getByLabel('Name').fill(folder);
		await folderDialog.getByRole('button', { name: 'Create folder' }).click();
		await expect(page).toHaveURL(new RegExp(`/folder/${folder}$`));
		await page.getByTestId('folder-new-note').click();
		const noteDialog = page.getByRole('dialog', { name: 'New note' });
		await noteDialog.getByLabel('Name').fill(note);
		await noteDialog.getByRole('button', { name: 'Create note' }).click();
		await expect(page).toHaveURL(new RegExp(`/notes/${folder}/${note}\\.md$`));
		const editor = page.getByRole('textbox', { name: 'Note text' });
		await expect(editor).toBeFocused();
		await page.keyboard.type(`${body}\n\n${typed}`);
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.getByTestId('note-content')).toContainText(body);
	});

	await test.step('read the note, its folder, its history, and search', async () => {
		await page.goto(`/notes/${folder}/${note}.md`, { waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-content')).toContainText(body);
		await page.getByTestId('notes-search-wide').getByRole('searchbox').fill(search);
		await page.getByTestId('notes-search-wide').getByRole('searchbox').press('Enter');
		await expect(page).toHaveURL(new RegExp(`/search\\?q=${search}$`));
		await page.goto(`/history/${folder}/${note}.md`, { waitUntil: 'networkidle' });
		await page.goto(`/folder/${folder}`, { waitUntil: 'networkidle' });
		await expect(page.getByRole('heading', { level: 1 })).toContainText(folder);
		await page.goto('/notes', { waitUntil: 'networkidle' });
	});

	await test.step('the page writes to its console while it is recorded', async () => {
		await page.evaluate((line) => {
			console.log(line);
			console.warn(line);
			console.error(line);
		}, consoleLine);
		// A click and a moment, so the recording flushes after the console lines.
		await page.getByTestId('notes-search-wide').getByRole('searchbox').click();
		await page.waitForTimeout(3000);
	});

	await test.step('the recording, the page views and autocapture arrived', async () => {
		await waitFor(
			(events) =>
				events.some((e) => e.event === '$snapshot') &&
				events.some(
					(e) =>
						e.event === '$pageview' && e.properties.$current_url === `${origin}/folder/[...path]`
				),
			'a recording and the page view of the folder'
		);
		const events = eventsIn(await captured());
		const snapshots = events.filter((e) => e.event === '$snapshot');
		const frames = snapshots.flatMap(
			(e) => (e.properties.$snapshot_data as { type: number; data: unknown }[]) ?? []
		);
		// A full snapshot of a page (rrweb type 2), so the recording is real and was checked.
		expect(frames.some((frame) => frame.type === 2)).toBe(true);
		// Masked text is in the recording: the page was recorded, its words replaced.
		expect(JSON.stringify(frames)).toMatch(/"textContent":"\*{3,}/);
		const pages = new Set(
			events.filter((e) => e.event === '$pageview').map((e) => e.properties.$current_url)
		);
		expect(pages).toContain(`${origin}/notes/[...path]`);
		expect(pages).toContain(`${origin}/search`);
		expect(pages).toContain(`${origin}/history/[...path]`);
		expect(events.some((e) => e.event === '$autocapture')).toBe(true);
	});

	await test.step('none of it is in anything sent, in any form', async () => {
		const requests = await captured();
		const sent = JSON.stringify(requests);
		const [account] = await sql<{ id: string }>('select id from "user" where email = $1', [email]);
		for (const secret of [
			folder,
			note,
			body,
			'Narwhal',
			typed,
			'Pangolin',
			search,
			consoleLine,
			'Platypus',
			email,
			`e2e-posthog-${stamp}`,
			encodeURIComponent(email),
			account.id
		]) {
			expect(sent, `"${secret}" reached PostHog`).not.toContain(secret);
		}
		const events = eventsIn(requests);
		for (const event of events) {
			for (const props of [event.properties, event.$set ?? {}, event.$set_once ?? {}]) {
				expect(
					Object.keys(props).filter((key) => /title/i.test(key)),
					event.event
				).toEqual([]);
				// The elements chain, when there is one, holds tags and positions only.
				if ('$elements_chain' in props) expect(props.$elements_chain, event.event).toMatch(CHAIN);
				for (const [key, value] of Object.entries(props)) {
					if (!/url|pathname|referrer/i.test(key) || typeof value !== 'string') continue;
					// Paths of the app are route ids; no query, no fragment.
					if (value.startsWith(origin)) expect(value, key).not.toMatch(/[?#]/);
				}
			}
		}
		// Autocapture arrives with its tags and positions (the project sends the chain as a string),
		// and none of the page's content is in them.
		const chains = events
			.filter((e) => e.event === '$autocapture')
			.map((e) => e.properties.$elements_chain);
		expect(chains.length).toBeGreaterThan(0);
		expect(chains.some((chain) => typeof chain === 'string' && CHAIN.test(chain))).toBe(true);
		for (const chain of chains) {
			for (const content of [folder, note, body, typed, search, email]) {
				expect(String(chain)).not.toContain(content);
			}
		}
		// No console logs, no network requests and no exception events, whatever the project says.
		expect(events.filter((e) => /exception|heatmap|dead_click|web_vitals/.test(e.event))).toEqual(
			[]
		);
		expect(sent).not.toContain('rrweb/console');
		expect(sent).not.toContain('rrweb/network');
		// The browser is identified by an opaque id, never the account's id or email.
		const identify = events.find((e) => e.event === '$identify');
		expect(identify?.distinct_id).toMatch(/^[A-Za-z0-9_-]{43}$/);
	});

	await test.step('the browser connects only to the app, and loads PostHog from the app', () => {
		const elsewhere = requested.filter((url) => {
			const host = new URL(url).origin;
			return host !== origin && !url.startsWith('data:');
		});
		expect(elsewhere).toEqual([]);
		expect(requested.some((url) => url.startsWith(`${origin}/eventos/`))).toBe(true);
		expect(scripts.filter((s) => s.posthog).length).toBeGreaterThan(0);
		expect(scripts.filter((s) => s.posthog).every((s) => s.url.startsWith(origin))).toBe(true);
	});

	await test.step('PostHog keeps nothing in cookies, localStorage, sessionStorage or IndexedDB', async () => {
		const others = writes.filter((w) => !isAppKey(w.key));
		// The SDK checks once per page that localStorage works, writing a fixed test value and
		// removing it in the same call; nothing about the person, and nothing stays. Every other
		// call it makes removes keys it never wrote.
		const probe = others.filter((w) => w.key === '__mplssupport__');
		const rest = others.filter((w) => w.key !== '__mplssupport__' && w.op !== 'remove');
		expect(rest).toEqual([]);
		expect(probe.filter((w) => w.op === 'set').length).toBe(
			probe.filter((w) => w.op === 'remove').length
		);
		const kept = await page.evaluate(async () => ({
			local: Object.keys(localStorage),
			session: Object.keys(sessionStorage),
			cookies: document.cookie
				.split(';')
				.map((c) => c.split('=')[0].trim())
				.filter(Boolean),
			databases: (await indexedDB.databases()).map((d) => d.name)
		}));
		expect(kept.local.filter((key) => !isAppKey(key))).toEqual([]);
		expect(kept.session.filter((key) => !isAppKey(key))).toEqual([]);
		expect(kept.cookies.filter((name) => /ph_|posthog/i.test(name))).toEqual([]);
		expect(kept.databases).toEqual([]);
	});

	await test.step('signing out starts a new anonymous id', async () => {
		const identified = eventsIn(await captured()).find((e) => e.event === '$identify')!.distinct_id;
		expect(identified).toBeTruthy();
		await page.getByRole('button', { name: 'Sign out' }).first().click();
		await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
		// The homepage signing out lands on, without a reload, and then another page.
		await expect(page).toHaveURL(`${origin}/`);
		const landed = `${origin}/`;
		await page.getByTestId('site-header').getByRole('link', { name: 'Pricing' }).click();
		await expect(page).toHaveURL(/\/precos$/);
		const signedOut = (events: CapturedEvent[]) =>
			events.filter(
				(e) =>
					e.event === '$pageview' &&
					[landed, `${origin}/precos`].includes(e.properties.$current_url as string)
			);
		await waitFor((events) => signedOut(events).length >= 2, 'two page views after signing out');
		const ids = new Set(signedOut(eventsIn(await captured())).map((e) => e.distinct_id));
		expect(ids.has(identified)).toBe(false);
		expect(ids.size).toBe(1);
	});
});

test('the server counts sign-ups refused while sign-ups are closed, without the address', async ({
	browser
}) => {
	const stranger = `e2e-ph-stranger-${stamp}@example.test`;
	const fresh = await (await browser.newContext()).newPage();
	await resetCaptured();

	await test.step('by email', async () => {
		await fresh.goto('/login', { waitUntil: 'networkidle' });
		await fresh.locator('input[name="email"]').fill(stranger);
		await fresh.locator('form:has(input[name="email"]) button[type="submit"]').click();
		// The same answer as for any address; the hosted service says it opens soon.
		await expect(fresh.getByTestId('sign-in-code')).toBeVisible();
	});

	await test.step('with the provider', async () => {
		await fresh.goto('/login', { waitUntil: 'networkidle' });
		await fresh.getByTestId('provider-sign-in').click();
		await expect(fresh).toHaveURL(new RegExp(`^${testProvider.issuer}/authorize`));
		await fresh.getByLabel('Email', { exact: true }).fill(`e2e-ph-provider-${stamp}@example.test`);
		await fresh.getByRole('button', { name: 'Continue' }).click();
		await expect(fresh).toHaveURL(/\/login\?error=SIGNUP_CLOSED/);
	});

	await test.step('two events, each with its own random id and no person', async () => {
		await waitFor(
			(events) => events.filter((e) => e.event === 'signup_refused_closed').length >= 2,
			'two refused sign-ups'
		);
		const requests = await captured();
		const refused = eventsIn(requests).filter((e) => e.event === 'signup_refused_closed');
		expect(refused.map((e) => e.properties.source).sort()).toEqual(['email', 'provider']);
		for (const event of refused) {
			expect(event.properties.page).toBe('/login');
			expect(event.properties.locale).toBe('en');
			// The server SDK sends `$process_person_profile` as the event's option.
			expect(event.options?.process_person_profile).toBe(false);
			expect(event.distinct_id).toMatch(/^[0-9a-f-]{36}$/);
		}
		expect(refused[0].distinct_id).not.toBe(refused[1].distinct_id);
		const sent = JSON.stringify(requests);
		for (const secret of [stranger, `e2e-ph-stranger-${stamp}`, `e2e-ph-provider-${stamp}`]) {
			expect(sent, `"${secret}" reached PostHog`).not.toContain(secret);
		}
	});
	await fresh.context().close();
});

test('the analytics address forwards only what the SDK uses', async ({ request }) => {
	expect((await request.get('/eventos/api/projects/')).status()).toBe(404);
	expect((await request.post('/eventos/decide/', { data: '{}' })).status()).toBe(404);
});
