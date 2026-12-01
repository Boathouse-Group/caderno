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

/** The end of the last turn of each key, while one is under way. */
const chains = new Map<string, Promise<void>>();

/** The key of a note's turn. */
export function noteKey(id: string): string {
	return `note:${id}`;
}

/** The key of the turn at a path with no live note, for a write that creates one there. */
export function newNoteKey(ownerId: string, path: string): string {
	return `new:${ownerId}\0${path}`;
}

/**
 * Runs `fn` once the earlier turns of every key have ended, and holds those keys until it ends.
 * A turn waits only for turns taken before it, so turns of several keys never wait in a circle.
 */
export async function inTurn<T>(keys: Iterable<string>, fn: () => Promise<T>): Promise<T> {
	const held = [...new Set(keys)];
	const before = Promise.all(held.map((key) => chains.get(key) ?? Promise.resolve()));
	let end!: () => void;
	const ended = new Promise<void>((resolve) => (end = resolve));
	for (const key of held) chains.set(key, ended);
	try {
		await before;
		return await fn();
	} finally {
		end();
		for (const key of held) if (chains.get(key) === ended) chains.delete(key);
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
		const turn: NoteTurn = {
			hold(key) {
				if (!last && !keys.has(key)) throw new OtherNotes('the note is not in this turn');
			}
		};
		try {
			return await inTurn(keys, () => fn(turn));
		} catch (err) {
			if (!(err instanceof OtherNotes)) throw err;
		}
	}
}
