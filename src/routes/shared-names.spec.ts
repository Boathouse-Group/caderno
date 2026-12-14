import { createRawSnippet, type Component } from 'svelte';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionHeaders } from '../../tests/helpers/auth';
import { callTool, connectionScope } from '../../tests/helpers/mcp';
import { folderSharedWith } from '../../tests/helpers/sharing';
import { createUser } from '../../tests/helpers/users';
import { m } from '#lib/paraglide/messages.js';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { createApiToken, editConnection } from '#lib/server/connections.ts';
import { setFavourite } from '#lib/server/notes/favourites.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { folderIdsByPath } from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import * as layout from './(notebook)/+layout.server';
import Layout from './(notebook)/+layout.svelte';
import * as folderPage from './(notebook)/folder/[...path]/+page.server';
import FolderPage from './(notebook)/folder/[...path]/+page.svelte';
import * as home from './(notebook)/notes/+page.server';
import Home from './(notebook)/notes/+page.svelte';
import * as notePage from './(notebook)/notes/[...path]/+page.server';
import NotePage from './(notebook)/notes/[...path]/+page.svelte';
import * as search from './(notebook)/search/+page.server';
import Search from './(notebook)/search/+page.svelte';
import * as shared from './(notebook)/shared/+page.server';
import Shared from './(notebook)/shared/+page.svelte';
import * as activity from './settings/activity/+page.server';
import Activity from './settings/activity/+page.svelte';
import * as connections from './settings/connections/+page.server';
import Connections from './settings/connections/+page.svelte';
import * as plan from './settings/plan/+page.server';
import Plan from './settings/plan/+page.svelte';
import * as sharing from './settings/sharing/+page.server';
import Sharing from './settings/sharing/+page.svelte';
import * as team from './settings/team/+page.server';
import Team from './settings/team/+page.svelte';

/*
 * Nothing a person reads on the site has the "@" of a shared folder's path, and everything that
 * opens it does. The pages render outside the app: the address is fixed and no form posts.
 */

vi.mock('$app/state', () => ({
	page: {
		url: new URL('http://localhost/notes'),
		form: null,
		status: 200,
		state: {},
		params: {},
		route: { id: '/(notebook)/notes' }
	},
	navigating: { to: null },
	updated: { current: false }
}));
// Better Auth sets its cookies on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

const locale = getLocale;
let me: string;
let site: Scope;
/** The name of the team space: unique for each person. */
let space: string;

/** What the event of every load here has. */
async function event(path: string, params: Record<string, string> = {}) {
	const url = new URL(path, 'http://localhost');
	return {
		url,
		params,
		request: new Request(url, { headers: await sessionHeaders(me) }),
		locals: {
			user: { id: me, name: 'Rui', email: `${me}@example.test` },
			session: { createdAt: new Date() }
		},
		cookies: { get: () => undefined },
		depends: () => undefined
	} as never;
}

type Load = (event: never) => unknown;

/** The HTML of a page with its own data, over that of the notebook's layout when it is in it. */
async function html(
	page: Component<never>,
	load: Load,
	path: string,
	params: Record<string, string> = {},
	form: unknown = null
): Promise<string> {
	const given = await event(path, params);
	const data = { ...(await (layout.load as Load)(given))!, ...(await load(given))! };
	const children = createRawSnippet(() => ({ render: () => '<p>x</p>' }));
	return render(page as Component<Record<string, unknown>>, {
		props: { data, form, params, children }
	}).body;
}

const decoded = (text: string) => decodeURIComponent(text.replace(/%(?![0-9a-f]{2})/gi, '%25'));

/** The text of the page, with the names only assistive technology or a pointer reaches. */
function read(body: string): string {
	const names = [...body.matchAll(/(?:aria-label|title|alt|placeholder)="([^"]*)"/g)];
	return [body.replace(/<[^>]*>/g, ' '), ...names.map(([, name]) => name)].join('\n');
}

const hrefs = (body: string) =>
	[...body.matchAll(/href="([^"]*)"/g)].map(([, href]) => decoded(href));

/** Each shared folder icon's name with the first words after it. */
const marked = (body: string) =>
	[...body.matchAll(/<svg[^>]*data-testid="shared-folder-icon"[^>]*>/g)].map((icon) => {
		const after = body.slice(body.indexOf('</svg>', icon.index) + '</svg>'.length);
		const words = after.slice(0, 2000).replace(/<[^>]*(>|$)/g, '  ');
		return [/aria-label="([^"]*)"/.exec(icon[0])?.[1] ?? null, words.trim().split(/\s{2,}/)[0]];
	});

beforeEach(async () => {
	overwriteGetLocale(() => 'en');
	me = await createUser('Rui');
	site = siteScope(me);
	space = `Equipa ${me.slice(0, 5)}`;
	// A folder of the person's, one shared with them with the same name, and the team space.
	await ws.writeNote(site, 'Obra/Lista.md', 'zarolho');
	await folderSharedWith(me, 'Obra');
	await createTeam({ creatorId: me, name: space, trial: true });
	expect((await teamFor(me))!.mount).toBe(space);
	await ws.writeNote(site, '@Obra/Medidas.md', 'zarolho');
	await ws.writeNote(site, `@${space}/Ata.md`, 'zarolho');
});
afterEach(() => overwriteGetLocale(locale));

/** No page shows the "@", in either language, and the ones that open a folder still use it. */
async function expectNames(
	page: Component<never>,
	load: Load,
	path: string,
	{ params, form, opens }: { params?: Record<string, string>; form?: unknown; opens?: RegExp } = {}
): Promise<string> {
	let body = '';
	for (const language of ['pt-pt', 'en'] as const) {
		overwriteGetLocale(() => language);
		body = await html(page, load, path, params, form);
		const text = read(body);
		expect(text).toMatch(/Obra|Equipa/);
		expect(text).not.toMatch(/@(Obra|Equipa)|@name|@nome/);
		if (opens) expect(hrefs(body).some((href) => opens.test(href))).toBe(true);
	}
	return body;
}

const SHARE = 'Shared with you';
const TEAM = 'Team space';

describe('the notebook', () => {
	it('names a shared folder without "@" in the sidebar, with its icon', async () => {
		const body = await expectNames(Layout, layout.load, '/notes', { opens: /\/folder\/@Obra$/ });
		expect(marked(body)).toEqual([
			[TEAM, space],
			[SHARE, 'Obra']
		]);
		expect(read(body)).toContain(
			m.notes_open_folder({ name: m.folder_label_share({ folder: 'Obra', owner: 'Ana' }) })
		);
	});

	it('names it without "@" on its page and in the list of the folder that holds it', async () => {
		const body = await expectNames(FolderPage, folderPage.load, '/folder/@Obra', {
			params: { path: '@Obra' },
			opens: /\/notes\/@Obra\/Medidas\.md$/
		});
		expect(body).toMatch(/<h1[^>]*>[\s\S]*shared-folder-icon[\s\S]*<\/h1>/);
		await ws.createFolder(site, 'Projetos');
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		const holder = await html(FolderPage, folderPage.load, '/folder/Projetos', {
			path: 'Projetos'
		});
		expect(marked(holder.split('data-testid="folder-contents"')[1])).toEqual([[SHARE, 'Obra']]);
	});

	it('names it without "@" above a note', async () => {
		const path = '@Obra/Medidas.md';
		const body = await expectNames(NotePage, notePage.load, `/notes/${path}`, {
			params: { path },
			opens: /\/folder\/@Obra$/
		});
		expect(marked(body.split('<ol')[1].split('</ol>')[0])).toEqual([[SHARE, 'Obra']]);
	});

	it('tells the notes of two folders with one name apart on Home and in the search', async () => {
		await setFavourite(me, '@Obra/Medidas.md', true);
		const cards = await expectNames(Home, home.load, '/notes', {
			opens: /\/notes\/@Obra\/Medidas\.md$/
		});
		const recent = cards.split('data-testid="recent"')[1].split('data-testid="note-card"').slice(1);
		expect(recent.map((card) => marked(card)[0] ?? null)).toEqual([
			[TEAM, `In ${space}`],
			[SHARE, 'In Obra'],
			[SHARE, 'In Obra'],
			null
		]);
		const found = await expectNames(Search, search.load, '/search?q=zarolho', {
			opens: /\/notes\/@Obra\/Medidas\.md$/
		});
		expect(marked(found).sort()).toEqual([
			[SHARE, 'Obra/Medidas.md'],
			[TEAM, `${space}/Ata.md`]
		]);
		expect(read(found)).toContain('Obra/Lista.md');
	});

	it('names it without "@" in "Shared with me", after the answer too', async () => {
		const path = '@Obra/Playbook.md';
		const ana = await folderSharedWith(me, 'Horta');
		await ws.writeNote(siteScope(ana.ownerId), 'Horta/Playbook.md', '# Playbook');
		const answer = (at: string) =>
			expectNames(Shared, shared.load, '/shared', {
				form: { answered: { kind: 'accepted', name: 'Obra', path: at } },
				opens: /\/folder\/@Obra$/
			});
		const body = await answer('@Obra');
		expect(read(body)).toContain('You accepted "Obra". It is at the top of your notebook.');
		expect(read(body)).toContain('Horta/Playbook.md');
		expect(read(body)).not.toContain(path);
		// The name comes a second time only when it is another one, and the place is the real one.
		for (const [at, text] of [
			['@Obra (Ana)', 'It is at the top of your notebook, with the name "Obra (Ana)".'],
			['Casa/Nova/Obra', 'You accepted "Obra". It is in your folder "Casa/Nova".'],
			['Casa/Obra (Ana)', 'It is in your folder "Casa", with the name "Obra (Ana)".']
		]) {
			expect(read(await answer(at))).toContain(text);
		}
	});
});

describe('the settings', () => {
	it('name it without "@" in the shares', async () => {
		const body = await expectNames(Sharing, sharing.load, '/settings/sharing', {
			opens: /\/folder\/@Obra$/
		});
		expect(marked(body)).toEqual([[null, 'Obra']]);
	});

	it('name it without "@" in the connections and their choices', async () => {
		await createApiToken({ userId: me, name: 'x', access: 'read', folderIds: 'all' });
		const body = await expectNames(Connections, connections.load, '/settings/connections');
		expect(marked(body.split('data-testid="folder-choices"')[1])).toEqual([
			[TEAM, space],
			[SHARE, 'Obra']
		]);
	});

	it('name it without "@" in the activity, where a change of its place has its icon', async () => {
		const { connection } = await createApiToken({
			userId: me,
			name: 'Claude',
			access: 'write',
			folderIds: 'all'
		});
		await ws.createFolder(site, 'Projetos');
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		const claude = connectionScope(me, connection.id);
		const moved = await callTool(claude, 'move_folder', { folder: 'Projetos/Obra', into: '' });
		expect(moved.isError).toBeFalsy();
		const body = await expectNames(Activity, activity.load, '/settings/activity');
		// The person's own change and the assistant's, each with the top-level place marked.
		expect(marked(body)).toEqual([
			[SHARE, 'Obra'],
			[SHARE, 'Obra']
		]);
		expect(read(body).replace(/\s+/g, ' ')).toMatch(/Projetos\/Obra → ?to Obra/);
	});

	it('say whose folder a connection got, next to an own folder with the same name', async () => {
		const made = await createApiToken({
			userId: me,
			name: 'Claude',
			access: 'read',
			folderIds: await folderIdsByPath(me, ['Obra'])
		});
		const all = await ws.listFolders(site);
		await editConnection({
			userId: me,
			connectionId: made.connection.id,
			access: 'read',
			folderIds: ws.scopeChoices(all).map((f) => f.id),
			recentSignIn: true
		});
		const body = await expectNames(Activity, activity.load, '/settings/activity');
		expect(read(body)).toContain('Obra (shared by Ana)');
		expect(read(body)).toContain(`${space} (team space)`);
	});

	it('name the team space without "@" on the plan and team pages', async () => {
		for (const [page, load, path] of [
			[Plan, plan.load, '/settings/plan'],
			[Team, team.load, '/settings/team']
		] as const) {
			const body = await expectNames(page as Component<never>, load as Load, path, {
				opens: /\/folder\/@Equipa/
			});
			expect(read(body)).toContain(`"${space}"`);
		}
	});
});
