/**
 * The notebook's sidebar from 1024 px: open or collapsed, and how wide. The browser keeps both
 * choices in cookies, which the server reads so the first HTML is already right, and in
 * localStorage.
 */

export type SidebarState = 'open' | 'collapsed';

export const SIDEBAR_COOKIE = 'notes-sidebar';
export const SIDEBAR_STORAGE_KEY = 'notes-sidebar';

export const SIDEBAR_WIDTH_COOKIE = 'notes-sidebar-width';
export const SIDEBAR_WIDTH_STORAGE_KEY = 'notes-sidebar-width';

/**
 * The sidebar's widths, in pixels at the browser's default text size (16 to a rem): the page
 * writes them in rem, so they grow with a larger text size. An arrow key moves one `step`.
 */
export const SIDEBAR_WIDTH = { min: 256, default: 288, max: 448, step: 16 } as const;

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

/** A stored width read back: anything but a whole number between the limits is no choice. */
export function sidebarWidth(value: unknown): number | null {
	if (typeof value !== 'string' || !/^\d{3}$/.test(value)) return null;
	const width = Number(value);
	return width >= SIDEBAR_WIDTH.min && width <= SIDEBAR_WIDTH.max ? width : null;
}

/** A width the person asks for, as a whole number between the limits. */
export function clampSidebarWidth(width: number): number {
	return Math.round(Math.min(Math.max(width, SIDEBAR_WIDTH.min), SIDEBAR_WIDTH.max));
}

/** A width as the page's CSS takes it. */
export function sidebarWidthRem(width: number): string {
	return `${width / 16}rem`;
}

/** A cookie as `document.cookie` takes it, with the server's options. */
function cookie(name: string, value: string, secure: boolean): string {
	return `${name}=${value}; Path=/; Max-Age=${YEAR}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function sidebarCookie(state: SidebarState, secure: boolean): string {
	return cookie(SIDEBAR_COOKIE, state, secure);
}

export function sidebarWidthCookie(width: number, secure: boolean): string {
	return cookie(SIDEBAR_WIDTH_COOKIE, String(width), secure);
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
