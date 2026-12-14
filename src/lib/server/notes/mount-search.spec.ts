import { and, eq, isNull, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, note, share, team, teamMember, user } from '#lib/server/db/schema.ts';
import { buildMcpServer } from '#lib/server/mcp/server.ts';
import { acceptInvitation, createTeam, inviteMember } from '#lib/server/teams/teams.ts';
import { load } from '../../../routes/(notebook)/search/+page.server';
import { siteScope } from './scope';
import * as service from './service';
import { startSession } from './session';
import * as workspace from './workspace';

/** The name every person here gives the mount. */
const MOUNT = '@Obra';

/**
 * Places of the mounted folder in its owner's notebook. The words of the first ones are also in
 * the notes or in the queries below; the next ones join or cut the words next to them, and the
 * last ones repeat a word that PostgreSQL and JavaScript may put in lower case differently.
 */
const ROOTS = [
	'Quimera velha/Zarolho da costa/Magenta água',
	'X',
	'Plano/Casa/mesa 🍳 carvalho/🍳🍳',
	'foo.com',
	'Preço <b/Magenta',
	'Preço <!-- quimera/Magenta',
	'~casa/~500 b',
	`${'velha '.repeat(20)}x`,
	`${'x b '.repeat(60)}casa`,
	`${'İa ia '.repeat(17)}x`,
	`${'Ⓐ ⓐ '.repeat(30)}x`,
	`${'ΑΣ ασ ας '.repeat(12)}x`
];

/** The notes of the folder, by the path the person sees after the mount's name. */
const NOTES: Record<string, string> = {
	'Plano geral.md': 'mesa de carvalho e cadeira de faia',
	'Costa.md': 'A quimera velha mora na costa.\n\nMagenta magenta, e uma mesa.',
	'Casa/Cor magenta.md': 'mesa mesa mesa',
	'Casa/Água fria.md': 'Um órgão e a Água do ZAROLHO.',
	'Casa/Cor azul.md': 'nada em comum',
	'Casa/a.md': 'x',
	"Casa/d'Ávila b.md": "mesa d'Ávila foo.com/plano",
	'b.md': 'primeira palavra, quimera',
	'Lado <b esquerdo.md': 'cadeira > mesa de faia',
	'Lado <!-- direito.md': 'cadeira --> mesa velha',
	'foo.com/Plano.md': 'cadeira velha',
	'Ligação.md': "mesa foo.com/d'a e foo.com/d",
	'Letras.md': 'ia İa IA, Ⓐ ⓐ ⓐ, ΑΣ ας ασ ασ',
	'İa.md': 'ia x b',
	'Ⓐ ας.md': 'mesa Ⓐ',
	'Til.md': '~500 euros de sinal',
	'Cor <b <!-- velha --> cinza> rosa.md': 'mesa baixa',
	'~500 notas.md': 'sinal do mar',
	'~casa/Mar.md': '~casa/mar.md e sinal'
};

/**
 * The notes whose name opens a tag or a comment. In the own notebook the tag goes on into the
 * text (`note.search` is one text), and in a mount the name ends it.
 */
const OPEN = ['Lado <b esquerdo.md', 'Lado <!-- direito.md'];

/**
 * The notes whose path starts with a `~`. At the very start of the own notebook's path PostgreSQL
 * reads `~500` as a file name, and in a mount it is the word `500`, as anywhere in a text.
 */
const TILDE = ['~500 notas.md', '~casa/Mar.md'];

/** Each form a search takes, with words above the mount, below it, in the text and in several. */
const QUERIES = [
	...['quimera', 'QUIMERA', 'zarolho', 'magenta', 'velha', 'água', 'Agua', 'órgão', 'x', 'b'],
	...['mesa', 'costa', 'casa', 'plano', 'geral', 'foo.com', 'preço', 'inexistente', '🍳', '!!'],
	...['quimera velha', 'zarolho mesa', 'magenta mesa', 'da costa', 'casa cor', 'preço mesa'],
	...['"quimera velha"', '"zarolho da costa"', '"velha zarolho"', '"magenta água"', '"da costa"'],
	...['"magenta plano"', '"água casa"', '"magenta.md mesa"', '"b.md primeira palavra"'],
	...['"geral.md mesa de"', '"plano geral.md mesa"', '"a.md x"', '"esquerdo.md cadeira"'],
	...['quimera or cadeira', 'zarolho or inexistente', 'mesa or magenta', '"da costa" or faia'],
	...['-quimera', '-zarolho', 'mesa -magenta', 'mesa -quimera', 'mesa -"zarolho da costa"'],
	...['mesa -velha', 'mesa -"da costa"', 'cadeira or -quimera', 'mesa -preço', '-x'],
	...['quimera/zarolho', 'costa/magenta', 'x/costa.md', 'plano.md', 'casa/a.md', 'Casa/Cor'],
	...['água/plano', 'água/casa/a.md', '"água/casa/a.md"', 'foo.com/plano', 'foo.com/plano.md'],
	...['foo.com/costa.md', '/costa.md', 'magenta.md', '"cor magenta.md"', "d'ávila", "'a' \\ mesa"],
	...["foo.com/d'a", `"foo.com/d'a"`, "mesa -foo.com/d'a", 'foo.com/d', 'ia', 'İa', 'İA ia'],
	...['Ⓐ', 'ⓐ', '"Ⓐ ⓐ"', 'ΑΣ', 'ας', 'ασ', '"ασ ασ"', 'ia or ασ or ⓐ', 'ia -b', 'b or ia'],
	...['500', '~500', '500 euros', '"500 euros de"', '~500 euros', '500 sinal', 'notas sinal'],
	...['casa/mar.md', '~casa/mar.md', 'casa/mar.md sinal', '-500', 'cinza mesa', 'rosa.md mesa'],
	...['esquerdo', 'direito', 'cadeira -velha', '"esquerdo.md cadeira mesa"']
];

interface Place {
	ownerId: string;
	callerId: string;
}

/** A query and its hits in order, with everything the search gives of each. */
type Result = [query: string, hits: { path: string }[]];

async function emailOf(id: string): Promise<string> {
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
	return row.email;
}

async function fill(ownerId: string, root: string, notes: Record<string, string>): Promise<void> {
	for (const [path, content] of Object.entries(notes)) {
		await service.writeNote(siteScope(ownerId), `${root}/${path}`, content);
	}
}

async function aShare(root: string, notes = NOTES): Promise<Place> {
	const ownerId = await createUser('Ana');
	const callerId = await createUser('Rui');
	await fill(ownerId, root, notes);
	const [folderId] = await service.folderIdsByPath(ownerId, [root]);
	await shareAccepted({
		ownerId,
		folderId,
		email: await emailOf(callerId),
		access: 'read'
	});
	await nameMount(ownerId);
	return { ownerId, callerId };
}

/** Gives the share of the owner the same name whatever its folder is named. */
async function nameMount(ownerId: string): Promise<void> {
	await db
		.update(share)
		.set({ mountName: MOUNT.slice(1) })
		.where(eq(share.ownerId, ownerId));
}

async function aTeamSpace(root: string, notes = NOTES): Promise<Place> {
	const adminId = await createUser('Ana');
	const callerId = await createUser('Rui');
	await createTeam({ creatorId: adminId, name: 'Oficina', trial: true });
	const { invitation } = await inviteMember(adminId, await emailOf(callerId));
	await acceptInvitation(callerId, invitation.id);
	await db
		.update(teamMember)
		.set({ mountName: MOUNT.slice(1) })
		.where(eq(teamMember.userId, callerId));
	const [space] = await db
		.select({ ownerId: team.ownerUserId, folderId: team.folderId })
		.from(team)
		.innerJoin(teamMember, eq(teamMember.teamId, team.id))
		.where(eq(teamMember.userId, callerId));
	await db.update(folder).set({ path: root }).where(eq(folder.id, space.folderId));
	await fill(space.ownerId, root, notes);
	return { ownerId: space.ownerId, callerId };
}

/** Takes the words of the text from the person's notes, as if stored before the column. */
async function withoutTextWords(ownerId: string): Promise<void> {
	await db.transaction(async (tx) => {
		await tx.execute(sql`alter table note disable trigger note_text_words_set`);
		await tx.update(note).set({ textWords: null }).where(eq(note.ownerId, ownerId));
		await tx.execute(sql`alter table note enable trigger note_text_words_set`);
	});
}

/** The hits of `search_notes` for each query, as an assistant of the person gets them. */
async function byConnector(userId: string, queries: string[], limit?: number): Promise<Result[]> {
	const scope = { ...siteScope(userId), agent: true };
	const server = buildMcpServer(scope, []);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'mount-search-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		const results: Result[] = [];
		for (const query of queries) {
			const r = await client.callTool({ name: 'search_notes', arguments: { query, limit } });
			results.push([query, (r.structuredContent as { hits: Result[1] }).hits]);
		}
		return results;
	} finally {
		await client.close();
		await server.close();
	}
}

/** The hits of the search page for each query. */
async function onSite(userId: string, queries: string[]): Promise<Result[]> {
	const results: Result[] = [];
	for (const q of queries) {
		const event = {
			url: new URL(`https://caderno.test/search?${new URLSearchParams({ q }).toString()}`),
			locals: { user: { id: userId } },
			depends: () => undefined
		} as unknown as Parameters<typeof load>[0];
		results.push([q, ((await load(event)) as { hits: Result[1] }).hits]);
	}
	return results;
}

/** The paths a search in the person's workspace gives, in order, without the mount's name. */
async function paths(place: Place, query: string, limit = 100): Promise<string[]> {
	const hits = await workspace.searchNotes(siteScope(place.callerId), query, limit);
	return hits.map((h) => h.path.replace(`${MOUNT}/`, ''));
}

describe.each([
	['a shared folder', aShare],
	['a team space', aTeamSpace]
])('a search in %s matches the path the person sees', (_, make) => {
	it('with the same hits in the same order wherever the folder is', async () => {
		// The same notes in a notebook of their own, at the paths the person sees.
		const ownId = await createUser();
		for (const [path, content] of Object.entries(NOTES)) {
			await service.writeNote(siteScope(ownId), path, content);
		}
		const inMount = (results: Result[]): Result[] =>
			results.map(([q, hits]) => [q, hits.map((h) => ({ ...h, path: `${MOUNT}/${h.path}` }))]);
		const connector = inMount(await byConnector(ownId, QUERIES));
		const site = inMount(await onSite(ownId, QUERIES));
		expect(connector.filter(([, hits]) => hits.length > 0).length).toBeGreaterThan(40);

		const first = await make(ROOTS[0]);
		const all = await byConnector(first.callerId, QUERIES);
		const allOnSite = await onSite(first.callerId, QUERIES);
		const open = new Set([...OPEN, ...TILDE].map((path) => `${MOUNT}/${path}`));
		const closed = (results: Result[]): Result[] =>
			results.map(([q, hits]) => [q, hits.filter((h) => !open.has(h.path))]);
		expect(closed(all)).toEqual(closed(connector));
		expect(closed(allOnSite)).toEqual(closed(site));
		for (const root of ROOTS.slice(1)) {
			const { callerId } = await make(root);
			expect(await byConnector(callerId, QUERIES), root).toEqual(all);
			expect(await onSite(callerId, QUERIES), root).toEqual(allOnSite);
		}
	}, 240_000);

	it('and the same while a note has no words of its text stored', async () => {
		const place = await make('Quimera velha/Preço <b/Magenta');
		const stored = await byConnector(place.callerId, QUERIES);
		await withoutTextWords(place.ownerId);
		const without = and(eq(note.ownerId, place.ownerId), isNull(note.textWords));
		expect(await db.$count(note, without)).toBeGreaterThanOrEqual(Object.keys(NOTES).length);
		expect(await byConnector(place.callerId, QUERIES)).toEqual(stored);
	}, 60_000);

	it('and cuts the same hits at the limit', async () => {
		const queries = ['mesa', 'magenta or mesa', 'velha or cadeira', '-quimera', 'zarolho'];
		const [a, b] = [await make(ROOTS[0]), await make(ROOTS[1])];
		for (const limit of [1, 2, 3]) {
			expect(await byConnector(a.callerId, queries, limit)).toEqual(
				await byConnector(b.callerId, queries, limit)
			);
		}
	}, 60_000);
});

describe('a search in a shared folder', () => {
	let place: Place;

	beforeEach(async () => {
		place = await aShare('Quimera velha/Zarolho da costa/Magenta');
	});

	it('finds words of the text and of the path below the folder', async () => {
		expect(await paths(place, 'zarolho')).toEqual(['Casa/Água fria.md']);
		expect(await paths(place, '"quimera velha"')).toEqual(['Costa.md']);
		expect(await paths(place, 'casa/a.md')).toEqual(['Casa/a.md']);
		expect(await paths(place, '"plano geral.md mesa de carvalho"')).toEqual(['Plano geral.md']);
		expect(await paths(place, '"da costa"')).toEqual([]);
		expect(await paths(place, 'magenta/costa.md')).toEqual([]);
		expect(await paths(place, 'faia -quimera')).toEqual(['Lado <b esquerdo.md', 'Plano geral.md']);
	});

	it('follows a note that moves in it, and the folder when its owner moves it', async () => {
		const owner = siteScope(place.ownerId);
		const root = 'Quimera velha/Zarolho da costa/Magenta';
		await service.moveNote(owner, `${root}/Casa/a.md`, `${root}/Casa/Nova zebra.md`);
		expect(await paths(place, 'zebra')).toEqual(['Casa/Nova zebra.md']);
		await service.renameFolder(owner, root, 'Zebra parda');
		expect(await paths(place, 'zebra')).toEqual(['@Zebra parda/Casa/Nova zebra.md']);
		expect(await paths(place, 'parda')).toEqual([]);
	});

	it('gives the same hits after edits, moves and a rename as in a folder made that way', async () => {
		const owner = siteScope(place.ownerId);
		const root = 'Quimera velha/Zarolho da costa/Magenta';
		const texts: Record<string, string> = {
			...NOTES,
			'b.md': 'mesa <b nova> zarolho',
			'Casa/a.md': 'x casa magenta'
		};
		await service.writeNote(owner, `${root}/b.md`, texts['b.md']);
		await service.editNote(owner, `${root}/Casa/a.md`, {
			operation: 'append',
			content: 'casa magenta'
		});
		texts['Casa/a.md'] = (await service.readNote(owner, `${root}/Casa/a.md`)).content;
		await service.moveNote(owner, `${root}/Costa.md`, `${root}/Casa/Mar.md`);
		const { 'Costa.md': moved, ...rest } = texts;
		await service.renameFolder(owner, root, 'Velha <b/ΑΣ ασ ia x');
		await nameMount(place.ownerId);
		const made = await aShare('X', { ...rest, 'Casa/Mar.md': moved });
		expect(await byConnector(place.callerId, QUERIES)).toEqual(
			await byConnector(made.callerId, QUERIES)
		);
	}, 60_000);

	it('finds the first word of a text or a path that starts with ~', async () => {
		expect((await paths(place, '500 sinal')).sort()).toEqual(['Til.md', '~500 notas.md']);
		expect(await paths(place, '"500 euros"')).toEqual(['Til.md']);
		expect((await paths(place, '~500')).sort()).toEqual(['~500 notas.md']);
		const own = siteScope(await createUser());
		for (const path of ['Til.md', TILDE[0]]) await service.writeNote(own, path, NOTES[path]);
		const hits = await service.searchNotes(own, '500 sinal');
		expect(hits.map((h) => h.path)).toEqual(['Til.md']);
	});

	it('finds no word inside a comment or a tag in a name', async () => {
		expect(await paths(place, 'cor mesa baixa')).toEqual(['Cor <b <!-- velha --> cinza> rosa.md']);
		expect(await paths(place, 'cinza mesa')).toEqual([]);
		expect(await paths(place, 'velha baixa')).toEqual([]);
	});

	it('finds the text after a name that opens a tag, which the own notebook reads as the tag', async () => {
		expect((await paths(place, 'lado cadeira')).sort()).toEqual([...OPEN].sort());
		const own = siteScope(await createUser());
		for (const path of OPEN) await service.writeNote(own, path, NOTES[path]);
		expect(await service.searchNotes(own, 'lado cadeira')).toEqual([]);
		expect(await service.searchNotes(own, 'lado mesa')).toHaveLength(2);
	});

	it('covers the own notebook, where the whole path counts, and every mount', async () => {
		const own = siteScope(place.callerId);
		const mine = 'Quimera velha/Zarolho da costa/minha.md';
		await service.writeNote(own, mine, 'texto');
		expect(await paths(place, 'zarolho')).toEqual([mine, 'Casa/Água fria.md']);
		for (const q of ['da', '"da costa/minha.md texto"', 'velha/zarolho']) {
			expect(await paths(place, q), q).toEqual([mine]);
		}
		expect(await paths(place, 'mora texto')).toEqual([]);
		expect(await paths(place, 'mora or texto')).toEqual([mine, 'Costa.md']);
	});

	it('answers a start_session topic the same way', async () => {
		const person = siteScope(place.callerId);
		expect((await startSession(person, 'da costa')).hits).toEqual([]);
		expect((await startSession(person, 'velha mora')).hits.map((h) => h.path)).toEqual([
			`${MOUNT}/Costa.md`
		]);
	});
});

it('gives long notes and repeated words the same hits and order wherever the folder is', async () => {
	const far = (n: number) => `${'um '.repeat(n)}perto dele aqui`;
	const notes: Record<string, string> = {
		'far 14.md': far(14_870),
		'far 15.md': far(15_500),
		'far 16.md': far(16_377),
		'far 17.md': far(16_381),
		'far 18.md': far(17_000)
	};
	for (const n of [30, 200, 239, 240, 254, 255, 256, 300]) {
		notes[`velha ${n}.md`] = 'velha '.repeat(n);
		notes[`letras ${n}.md`] = 'İa ia Ⓐ ΑΣ ασ ας '.repeat(n);
		notes[`d ${n}.md`] = `${'d '.repeat(n)}fim`;
	}
	notes[`${'d '.repeat(60)}.md`] = `${'d '.repeat(300)}fim`;
	const queries = ['velha', '"velha velha"', 'velha or d', 'd fim', '"perto dele"', 'perto aqui'];
	queries.push('ia', '"İa ia"', 'Ⓐ', 'ΑΣ', 'ασ', '"ασ ας"', 'ia or ασ or velha');
	queries.push('perto or aqui', '"um perto"', '"dele aqui"', 'perto -"perto dele"', 'd -velha');
	const ownId = await createUser();
	for (const [path, content] of Object.entries(notes)) {
		await service.writeNote(siteScope(ownId), path, content);
	}
	const own: [string, string[]][] = [];
	for (const q of queries) {
		own.push([q, (await service.searchNotes(siteScope(ownId), q, 100)).map((h) => h.path)]);
	}
	const results: [string, string[]][][] = [];
	for (const root of [
		'Velha d velha/Um dois',
		'X',
		`${'d '.repeat(16)}velha`,
		'a b c d e f g h i',
		'Velha <b/Um',
		`${'d '.repeat(120)}velha`,
		`${'İa ia '.repeat(17)}x`,
		`${'Ⓐ '.repeat(40)}x`,
		`${'ΑΣ ασ '.repeat(17)}x`
	]) {
		const place = await aShare(root, notes);
		const got: [string, string[]][] = [];
		for (const q of queries) got.push([q, await paths(place, q)]);
		results.push(got);
	}
	for (const got of results.slice(1)) expect(got).toEqual(results[0]);
	// The own notebook finds the same notes. Its order can differ for a word with 255 uses or
	// more: PostgreSQL counts 255 of them in one text, and 256 in two joined ones.
	const sets = (got: [string, string[]][]) => got.map(([q, hits]) => [q, [...hits].sort()]);
	expect(sets(results[0])).toEqual(sets(own));
	expect(results[0]).toContainEqual(['velha', expect.arrayContaining(['velha 300.md'])]);
}, 120_000);
