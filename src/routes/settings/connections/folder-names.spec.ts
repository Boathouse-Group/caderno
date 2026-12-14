import { eq } from 'drizzle-orm';
import { stringify } from 'devalue';
import { render } from 'svelte/server';
import { afterEach, expect, it, vi } from 'vitest';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { createApiToken } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import {
	deleteFolder,
	folderIdsByPath,
	setFolderFlags,
	writeNote
} from '#lib/server/notes/service.ts';
import { load } from './+page.server';
import Page from './+page.svelte';
import type { PageData } from './$types';

// Better Auth sets its cookies on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

// The page renders outside the app: its address is fixed and its forms post nowhere.
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/settings/connections'), form: null, status: 200 },
	navigating: { to: null }
}));

const locale = getLocale;
afterEach(() => overwriteGetLocale(locale));

const emailOf = async (id: string) =>
	(await db.select({ email: user.email }).from(user).where(eq(user.id, id)))[0].email;

async function loadPage(userId: string): Promise<PageData> {
	const request = new Request('http://localhost/settings/connections', {
		headers: await sessionHeaders(userId)
	});
	const locals = {
		user: { id: userId, email: await emailOf(userId) },
		session: { createdAt: new Date() }
	};
	return (await load({ request, locals } as never)) as PageData;
}

const plain = (part: string) =>
	part
		.replace(/<[^>]*>/g, '')
		.replace(/\s+/g, ' ')
		.trim();

/** The HTML of the first folders badge: its names are text, with an icon before a shared one. */
const foldersPart = (html: string) =>
	/data-testid="connection-folders"[^>]*>([\s\S]*?)<\/span>/.exec(html)![1];

/** The text of the folders badge of each card, by the connection's name. */
function folderBadges(html: string): Record<string, string> {
	const cards = html.split('data-testid="connection-card"').slice(1);
	return Object.fromEntries(
		cards.map((card) => [
			plain(/<h3[^>]*>([\s\S]*?)<\/h3>/.exec(card)![1]),
			plain(foldersPart(card))
		])
	);
}

it('sends the page each chosen folder as the person sees it', async () => {
	const ownerId = await createUser('Ana');
	const userId = await createUser('Rui');
	const place = 'Quimera/Zarolho/Obra';
	await writeNote(siteScope(ownerId), `${place}/a.md`, 'a');
	await writeNote(siteScope(userId), 'Casa/b.md', 'b');
	const [folderId] = await folderIdsByPath(ownerId, [place]);
	const [own] = await folderIdsByPath(userId, ['Casa']);
	await shareAccepted({ ownerId, folderId, email: await emailOf(userId), access: 'read' });
	await createApiToken({ userId, name: 'x', access: 'read', folderIds: [folderId, own] });

	const page = async () => {
		const data = await loadPage(userId);
		expect(stringify(data)).not.toMatch(/quimera|zarolho/i);
		return data.connections.map((c) => c.folders);
	};
	const casa = { path: 'Casa', kind: null };
	expect(await page()).toEqual([[{ path: '@Obra', kind: 'share' }, casa]]);
	await setFolderFlags(ownerId, place, { isPrivate: true });
	expect(await page()).toEqual([[casa, null]]);
});

it('names a shared folder on the card and in the choices without "@", with its icon', async () => {
	const ownerId = await createUser('Ana');
	const userId = await createUser('Rui');
	await writeNote(siteScope(ownerId), 'Obra/a.md', 'a');
	await writeNote(siteScope(userId), 'Obra/b.md', 'b');
	const [folderId] = await folderIdsByPath(ownerId, ['Obra']);
	const [own] = await folderIdsByPath(userId, ['Obra']);
	await shareAccepted({ ownerId, folderId, email: await emailOf(userId), access: 'read' });
	await createApiToken({ userId, name: 'x', access: 'read', folderIds: [folderId, own] });

	overwriteGetLocale(() => 'en');
	const data = await loadPage(userId);
	const { body } = render(Page, { props: { data, form: null, params: {} } });
	expect(folderBadges(body)).toEqual({ x: 'Obra, Obra' });
	expect(foldersPart(body).match(/aria-label="[^"]*"/g)).toEqual(['aria-label="Shared with you"']);
	const choices = body.split('data-testid="folder-choices"')[1].split('</fieldset>')[0];
	const labels = [...choices.matchAll(/<label[^>]*>([\s\S]*?)<\/label>/g)].map(([, label]) => [
		/aria-label="([^"]*)"/.exec(label)?.[1] ?? null,
		plain(label)
	]);
	expect(labels).toEqual([
		[null, 'Obra'],
		['Shared with you', 'Obra']
	]);
});

it('says on the card that a connection has no folder left, in each language', async () => {
	const userId = await createUser('Rui');
	const site = siteScope(userId);
	await writeNote(site, 'Work/a.md', 'a');
	await writeNote(site, 'Home/b.md', 'b');
	const [work, home] = [
		...(await folderIdsByPath(userId, ['Work'])),
		...(await folderIdsByPath(userId, ['Home']))
	];
	const token = (name: string, folderIds: string[] | 'all') =>
		createApiToken({ userId, name, access: 'read', folderIds });
	await token('limited', [work]);
	await token('both', [work, home]);
	await token('everything', 'all');
	await deleteFolder(site, 'Work');

	const data = await loadPage(userId);
	const badges = (language: 'en' | 'pt-pt') => {
		overwriteGetLocale(() => language);
		const { body } = render(Page, { props: { data, form: null, params: {} } });
		return folderBadges(body);
	};
	expect(badges('en')).toEqual({
		limited: 'No folders',
		both: 'Home',
		everything: 'All folders'
	});
	expect(badges('pt-pt')).toEqual({
		limited: 'Sem pastas',
		both: 'Home',
		everything: 'Todas as pastas'
	});
});
