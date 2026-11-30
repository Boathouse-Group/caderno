/**
 * The size of a note's text while reading (decision 0126): four fixed sizes, 15 px by default.
 * The browser keeps the choice in a cookie, which the server reads so the first HTML already
 * has the right size. The editor is not affected.
 */

export const NOTE_SIZES = [13, 15, 17, 19] as const;
export type NoteSize = (typeof NOTE_SIZES)[number];
export const DEFAULT_NOTE_SIZE: NoteSize = 15;

export const NOTE_SIZE_COOKIE = 'note-size';

/** What the three buttons ask for. */
export type NoteSizeStep = 'smaller' | 'bigger' | 'reset';

const YEAR = 60 * 60 * 24 * 365;

/** The cookie's options, for the server's `cookies.set`. Scripts set it too, so not HTTP-only. */
export const noteSizeCookieOptions = {
	path: '/',
	maxAge: YEAR,
	httpOnly: false,
	sameSite: 'lax'
} as const;

/** A stored value read back: anything but a known size is the default. */
export function noteSize(value: unknown): NoteSize {
	const size = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
	return NOTE_SIZES.find((s) => s === size) ?? DEFAULT_NOTE_SIZE;
}

/** A step read from a form: anything else is no step at all. */
export function noteSizeStep(value: unknown): NoteSizeStep | null {
	return value === 'smaller' || value === 'bigger' || value === 'reset' ? value : null;
}

/** The size after a step, never past the smallest or the largest. */
export function stepNoteSize(size: NoteSize, step: NoteSizeStep): NoteSize {
	if (step === 'reset') return DEFAULT_NOTE_SIZE;
	const index = NOTE_SIZES.indexOf(size) + (step === 'bigger' ? 1 : -1);
	return NOTE_SIZES[Math.min(Math.max(index, 0), NOTE_SIZES.length - 1)];
}

/** The size as a share of the default, as screen readers announce it (13 px is 87 %). */
export function noteSizePercent(size: NoteSize): number {
	return Math.round((size / DEFAULT_NOTE_SIZE) * 100);
}

/** The cookie as `document.cookie` takes it, with the server's options. */
export function noteSizeCookie(size: NoteSize, secure: boolean): string {
	return `${NOTE_SIZE_COOKIE}=${size}; Path=/; Max-Age=${YEAR}; SameSite=Lax${secure ? '; Secure' : ''}`;
}
