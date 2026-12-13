/**
 * The changes to notes in this process take turns per note (decision 0138). Every change of a
 * note's text, path or version waits for the earlier ones of the same note here, whoever makes
 * it, so a section edit sees no other change of this process between the parse of its headings
 * and its transaction. Across processes the row lock orders the transactions, and a section
 * edit whose note changed meanwhile reads and parses it again.
 *
 * A turn is taken before its transaction opens and never inside one: a transaction that waits
 * for a turn while it holds row locks could wait for a turn whose holder waits for those locks.
 */

import { logger } from '#lib/server/logger.ts';
import { NoteError } from './scope';

/** The end of the last turn of each key, while one is under way. */
const chains = new Map<string, Promise<void>>();

/**
 * How long a change waits for the earlier turns of its notes. Past it the change fails with
 * `busy` and changes nothing; the turns after it still wait for the ones before it. A section
 * edit parses the headings inside its turn, and it keeps that parse work within this wait: the
 * first parse waits for a worker at most the write wait, a retry at most the read wait, and no
 * parse starts that could end after the wait (`parseLimits`, `editSection` in `service.ts`).
 */
export const TURN_WAIT_MS = 60_000;

/** What a change that waited too long for its turn answers. */
export const TURN_BUSY_MESSAGE =
	'The note is busy with another change. Nothing was changed. Try again in a moment.';

const NOTE_KEY = 'note:';

/** The key of a note's turn. */
export function noteKey(id: string): string {
	return `${NOTE_KEY}${id}`;
}

/** The key of the turn at a path with no live note, for a write that creates one there. */
export function newNoteKey(ownerId: string, path: string): string {
	return `new:${ownerId}\0${path}`;
}

/**
 * Runs `fn` once the earlier turns of every key have ended, and holds those keys until it ends.
 * A turn waits only for turns taken before it, so turns of several keys never wait in a circle.
 * A turn that waits more than `waitMs` fails with `busy` without running `fn`; its place in the
 * line ends only when the turns before it end, so the turns after it still wait for those.
 */
export async function inTurn<T>(
	keys: Iterable<string>,
	fn: () => Promise<T>,
	waitMs = TURN_WAIT_MS
): Promise<T> {
	const held = [...new Set(keys)];
	const before = Promise.all(held.map((key) => chains.get(key) ?? Promise.resolve()));
	let end!: () => void;
	const ended = new Promise<void>((resolve) => (end = resolve));
	for (const key of held) chains.set(key, ended);
	const release = () => {
		end();
		for (const key of held) if (chains.get(key) === ended) chains.delete(key);
	};
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<'late'>((resolve) => (timer = setTimeout(resolve, waitMs, 'late')));
	const came = await Promise.race([before.then(() => 'now' as const), late]);
	clearTimeout(timer);
	if (came === 'late') {
		logger.warn({ keys: held.length, waitMs }, 'a note change gave up waiting for its turn');
		void before.then(release);
		throw new NoteError('busy', TURN_BUSY_MESSAGE);
	}
	try {
		return await fn();
	} finally {
		release();
	}
}

/** What a transaction checks against the turn it runs in. */
export interface NoteTurn {
	/**
	 * Inside the transaction, before it changes the note of `key`: when the turn does not hold
	 * that key (the notes changed between the read of the keys and the transaction), throws, so
	 * that the transaction rolls back and the change takes its turn again with the keys of now.
	 */
	hold(key: string): void;
	/**
	 * Whether `hold` lets the change go on with `key`. A change asks it before it has read
	 * anything, to take first what it needs in that case.
	 */
	allows(key: string): boolean;
	/** The ids of the notes of the turn, for a transaction that locks their rows first. */
	noteIds: string[];
}

/** Thrown by `NoteTurn.hold` when the turn does not hold a key. */
class OtherNotes extends Error {
	name = 'OtherNotes';
}

/** How many times a change takes its turn; the last time it checks no key. */
const TURN_ATTEMPTS = 3;

/**
 * Runs `fn` in the turn of the keys `keysNow` reads (the notes the change will touch, read
 * before its transaction). When the transaction finds a note it did not expect, it takes its
 * turn again with fresh keys, at most `TURN_ATTEMPTS` times.
 */
export async function inNotesTurn<T>(
	keysNow: () => Promise<string[]>,
	fn: (turn: NoteTurn) => Promise<T>
): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		const keys = new Set(await keysNow());
		const last = attempt === TURN_ATTEMPTS;
		const allows = (key: string) => last || keys.has(key);
		const turn: NoteTurn = {
			allows,
			noteIds: [...keys]
				.filter((key) => key.startsWith(NOTE_KEY))
				.map((key) => key.slice(NOTE_KEY.length)),
			hold(key) {
				if (!allows(key)) throw new OtherNotes('the note is not in this turn');
			}
		};
		try {
			return await inTurn(keys, () => fn(turn));
		} catch (err) {
			if (!(err instanceof OtherNotes)) throw err;
		}
	}
}
