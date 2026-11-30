/**
 * Measures the look-up of links to notes that moved (`movedLinks`, decision 0116) on a large
 * notebook in the test database. Skipped in the normal suite. Run it alone:
 *
 *   MEASURE_MOVED=1 pnpm exec vitest run --project server --silent=false scripts/moved-links-timing.spec.ts
 *
 * The notebook has 5,000 notes in 360 folders with 20 versions each, a tenth of them moved
 * once; 500 notes sit in a folder shared with a second person. Nine other accounts hold 5,000
 * notes each with 4 versions, so the table is not the one notebook alone. It prints the
 * database round trip and `movedLinks` for a note with two moved links and two that never
 * existed, for the owner and for the recipient: the median, the 10th and 90th percentiles.
 */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createUser } from '../tests/helpers/users';
import { shareAccepted } from '../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { folderIdsByPath } from '#lib/server/notes/service.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as ws from '#lib/server/notes/workspace.ts';

const NOTES = 5_000;
const VERSIONS = 20;
const OTHERS = 9;
const OTHER_VERSIONS = 4;
const SHARED = 500;
const WARM_UP = 5;
const RUNS = 40;

function quantile(sorted: number[], q: number): number {
	const i = (sorted.length - 1) * q;
	const lo = Math.floor(i);
	return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

async function measure(label: string, run: () => Promise<unknown>): Promise<string> {
	const ms: number[] = [];
	for (let i = 0; i < WARM_UP + RUNS; i++) {
		const start = performance.now();
		await run();
		if (i >= WARM_UP) ms.push(performance.now() - start);
	}
	ms.sort((a, b) => a - b);
	const f = (n: number) => n.toFixed(2);
	return `${label}: median ${f(quantile(ms, 0.5))} ms, p10 ${f(quantile(ms, 0.1))}, p90 ${f(quantile(ms, 0.9))} (n=${ms.length})`;
}

/** 5,000 notes of one account with their versions, written in a few statements. */
async function seed(owner: string, versions: number): Promise<void> {
	const place = sql`case when i < ${SHARED} then 'Partilha/S' || (i % 30) else 'F' || (i % 330) end`;
	await db.execute(sql`
		insert into folder (owner_id, path)
		select ${owner}, p from (
			select 'F' || i as p from generate_series(0, 329) i
			union all select 'Partilha'
			union all select 'Partilha/S' || i from generate_series(0, 29) i
		) f
		on conflict do nothing`);
	await db.execute(sql`
		insert into note (owner_id, path, content, version)
		select ${owner}, ${place} || '/Note ' || i || '.md', repeat('Some words of a note. ', 20), ${versions}
		from generate_series(0, ${NOTES - 1}) i`);
	// A tenth of the notes were created as "Old <i>" and moved once; every note was then edited.
	await db.execute(sql`
		insert into note_version (note_id, version, kind, path, content, actor_user_id)
		select n.id, v,
			(case when v = 1 then 'create' when v = 2 and i % 10 = 0 then 'move' else 'update' end)::change_kind,
			case when v = 1 and i % 10 = 0 then ${place} || '/Old ' || i || '.md' else n.path end,
			n.content, ${owner}
		from generate_series(0, ${NOTES - 1}) i
		join note n on n.owner_id = ${owner} and n.path = ${place} || '/Note ' || i || '.md'
		cross join generate_series(1, ${versions}) v`);
}

const OWN_TARGETS = ['F10/Old 1000', 'Old 2000', 'Never there', 'F1/Nope'];
const SHARE_TARGETS = ['Partilha/S10/Old 10', 'Old 20', 'Never there'];
const links = (targets: string[]) => targets.map((t) => `[[${t}]]`).join(' ');

describe.skipIf(!process.env.MEASURE_MOVED)('moved links on a large notebook', () => {
	it('costs what this prints', { timeout: 900_000 }, async () => {
		const owner = await createUser('Owner');
		const friend = await createUser('Friend');
		const site = siteScope(owner);
		// Written before the bulk notes, which the test plan's note limit would refuse.
		await ws.writeNote(site, 'Index.md', links(OWN_TARGETS));
		await ws.writeNote(site, 'Partilha/Index.md', links(SHARE_TARGETS));
		await seed(owner, VERSIONS);
		for (let i = 0; i < OTHERS; i++) await seed(await createUser(`Other ${i}`), OTHER_VERSIONS);
		await db.execute(sql`analyze folder, note, note_version`);
		const [folderId] = await folderIdsByPath(owner, ['Partilha']);
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, friend));
		await shareAccepted({ ownerId: owner, folderId, email, access: 'write' });

		const ownLinks = await ws.resolveLinks(site, 'Index.md', OWN_TARGETS);
		const shareScope = siteScope(friend);
		const shareLinks = await ws.resolveLinks(shareScope, '@Partilha/Index.md', SHARE_TARGETS);
		expect(await ws.movedLinks(site, 'Index.md', ownLinks)).toHaveLength(2);
		expect(await ws.movedLinks(shareScope, '@Partilha/Index.md', shareLinks)).toHaveLength(2);

		const lines = [
			await measure('round trip (select 1)', () => db.execute(sql`select 1`)),
			await measure('movedLinks, owner', () => ws.movedLinks(site, 'Index.md', ownLinks)),
			await measure('movedLinks, recipient', () =>
				ws.movedLinks(shareScope, '@Partilha/Index.md', shareLinks)
			)
		];
		console.log(lines.join('\n'));
	});
});
