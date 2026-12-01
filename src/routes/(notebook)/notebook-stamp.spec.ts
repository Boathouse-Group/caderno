import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { setFavourite } from '#lib/server/notes/favourites.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { writeNote } from '#lib/server/notes/service.ts';
import { notebookStamp } from '#lib/server/notes/stamp.ts';
import { load as layoutLoad } from './+layout.server';
import { load as notesLoad } from './notes/+page.server';

/*
 * The page compares later checks with the stamp it loaded with, so what the layout and the pages
 * read must never be older than that stamp: a write that lands while a load runs either shows in
 * the data or leaves the stamp behind, so the next check reloads.
 */

const hooks = vi.hoisted(() => ({
	/** Runs once, inside the next stamp, before it reads its numbers. */
	insideStamp: null as null | (() => Promise<void>),
	read: () => {}
}));

vi.mock('#lib/server/sharing/sharing.ts', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/server/sharing/sharing.ts')>();
	return {
		...real,
		mountsForScope: async (...args: Parameters<typeof real.mountsForScope>) => {
			const hook = hooks.insideStamp;
			hooks.insideStamp = null;
			if (hook) await hook();
			return real.mountsForScope(...args);
		}
	};
});

vi.mock('#lib/server/notes/workspace.ts', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/server/notes/workspace.ts')>();
	return {
		...real,
		listNotePaths: async (...args: Parameters<typeof real.listNotePaths>) => {
			const notes = await real.listNotePaths(...args);
			hooks.read();
			return notes;
		}
	};
});

vi.mock('#lib/server/notes/favourites.ts', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/server/notes/favourites.ts')>();
	return {
		...real,
		listFavourites: async (...args: Parameters<typeof real.listFavourites>) => {
			const favourites = await real.listFavourites(...args);
			hooks.read();
			return favourites;
		}
	};
});

let me: string;

beforeEach(async () => {
	me = await createUser('Ana');
	await writeNote(siteScope(me), 'Plano.md', 'o plano');
});

/**
 * Makes a write land inside the next stamp, once the loads that run beside it have read (or
 * after a while, when nothing reads before the stamp).
 */
function writeInsideStamp(write: () => Promise<unknown>) {
	hooks.insideStamp = async () => {
		await new Promise<void>((resolve) => {
			hooks.read = resolve;
			setTimeout(resolve, 300);
		});
		hooks.read = () => {};
		await write();
	};
}

function event() {
	return {
		locals: { user: { id: me } },
		cookies: { get: () => undefined },
		depends: () => {}
	} as never;
}

describe('the stamp the notebook view loads with', () => {
	it('is taken before the layout reads its lists', async () => {
		writeInsideStamp(() => writeNote(siteScope(me), 'Nova.md', 'nova'));
		const data = (await layoutLoad(event())) as { stamp: string; notes: { path: string }[] };
		expect(data.stamp).toBe(await notebookStamp(me));
		expect(data.notes.map((n) => n.path)).toContain('Nova.md');
	});

	it('is taken before the notes page reads, the two loads running together', async () => {
		writeInsideStamp(() => setFavourite(me, 'Plano.md', true));
		const request = event();
		const [layout, page] = (await Promise.all([layoutLoad(request), notesLoad(request)])) as [
			{ stamp: string },
			{ favourites: { path: string }[] }
		];
		expect(layout.stamp).toBe(await notebookStamp(me));
		expect(page.favourites.map((f) => f.path)).toEqual(['Plano.md']);
	});
});
