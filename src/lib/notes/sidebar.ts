/**
 * The notebook's sidebar, open or collapsed from 1024 px. The browser keeps the choice in a
 * cookie, which the server reads so the first HTML is already right, and in localStorage.
 */

export type SidebarState = 'open' | 'collapsed';

export const SIDEBAR_COOKIE = 'notes-sidebar';
export const SIDEBAR_STORAGE_KEY = 'notes-sidebar';

/** Ctrl+\ (⌘\ on Apple platforms), as ui-sdk's shortcuts write it. */
export const SIDEBAR_SHORTCUT = 'mod+\\';

const YEAR = 60 * 60 * 24 * 365;

/** The cookie's options, for the server's `cookies.set`. Scripts set it too, so not HTTP-only. */
export const sidebarCookieOptions = {
	path: '/',
	maxAge: YEAR,
	httpOnly: false,
	sameSite: 'lax'
} as const;

/** A stored value read back: anything but a known state is no choice at all. */
export function sidebarState(value: unknown): SidebarState | null {
	return value === 'open' || value === 'collapsed' ? value : null;
}

/** The cookie as `document.cookie` takes it, with the server's options. */
export function sidebarCookie(state: SidebarState, secure: boolean): string {
	return `${SIDEBAR_COOKIE}=${state}; Path=/; Max-Age=${YEAR}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * Where to go back after the sidebar changes without scripts: the page it was changed on, as a
 * path of this origin. Anything else (another origin, a malformed address) goes to the notes.
 */
export function backTo(value: unknown, base: URL, fallback: string): string {
	if (typeof value !== 'string' || value === '') return fallback;
	let target: URL;
	try {
		target = new URL(value, base);
	} catch {
		return fallback;
	}
	if (target.origin !== base.origin) return fallback;
	return `${target.pathname}${target.search}`;
}
