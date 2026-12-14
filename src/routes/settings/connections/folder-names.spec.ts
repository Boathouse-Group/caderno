import { eq } from 'drizzle-orm';
import { stringify } from 'devalue';
import { render } from 'svelte/server';
import { afterEach, expect, it, vi } from 'vitest';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { folderSharedWith, shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { page } from '$app/state';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { createApiToken, editConnection } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { share, user } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { placeSharedFolder } from '#lib/server/notes/workspace.ts';
import {
	createFolder,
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

it('keeps a shared folder in the edit of the connection that has it, also in a private folder', async () => {
	const userId = await createUser('Rui');
	const site = siteScope(userId);
	const { shareId } = await folderSharedWith(userId, 'Obra');
	await writeNote(site, 'Casa/b.md', 'b');
	await createFolder(site, 'Diário');
	await setFolderFlags(userId, 'Diário', { isPrivate: true });
	const [{ folderId }] = await db
		.select({ folderId: share.folderId })
		.from(share)
		.where(eq(share.id, shareId));
	const [casa] = await folderIdsByPath(userId, ['Casa']);
	const token = async (name: string, folderIds: string[]) =>
		(await createApiToken({ userId, name, access: 'read', folderIds })).connection.id;
	const given = await token('given', [folderId]);
	const other = await token('other', [casa]);
	await placeSharedFolder(site, '@Obra', 'Diário');

	const data = await loadPage(userId);
	/** The folders that the edit form of a connection offers, and those it posts as it opens. */
	const edit = (id: string) => {
		page.url = new URL(`http://localhost/settings/connections?edit=${id}`);
		const { body } = render(Page, { props: { data, form: null, params: {} } });
		const form = body.split('data-testid="connection-edit"')[1].split('</form>')[0];
		const boxes = [...form.matchAll(/<input[^>]*name="folderIds"[^>]*>/g)].map(([box]) => box);
		const ids = (list: string[]) => list.map((box) => /value="([^"]*)"/.exec(box)![1]);
		return { offered: ids(boxes), chosen: ids(boxes.filter((box) => /\schecked/.test(box))) };
	};
	expect(edit(given)).toEqual({ offered: [casa, folderId], chosen: [folderId] });
	expect(edit(other)).toEqual({ offered: [casa], chosen: [casa] });
	// The server takes the choice as it was, so a save that changes the access does not drop it.
	await editConnection({
		userId,
		connectionId: given,
		access: 'write',
		folderIds: edit(given).chosen,
		recentSignIn: true
	});
	expect((await loadPage(userId)).connections.find((c) => c.id === given)?.folders).toEqual([
		{ path: 'Diário/Obra', kind: 'share' }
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
