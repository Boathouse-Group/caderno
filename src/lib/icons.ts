/**
 * The brand's icon files, each served at `/<name>` by `src/routes/[icon=icon]/+server.ts`. The
 * defaults are the Passagem icons in `src/lib/assets/icons/` (rendered by
 * scripts/render-icons.ts); APP_ICON_DIR replaces all of them with a directory of files of
 * these names.
 */
export const ICON_TYPES = {
	'favicon.ico': 'image/x-icon',
	'favicon.svg': 'image/svg+xml',
	'favicon-48.png': 'image/png',
	'icon.svg': 'image/svg+xml',
	'icon-192.png': 'image/png',
	'icon-512.png': 'image/png',
	'apple-touch-icon.png': 'image/png'
} as const;

export type IconName = keyof typeof ICON_TYPES;

export const ICON_NAMES = Object.keys(ICON_TYPES) as IconName[];

export function isIconName(name: string): name is IconName {
	return Object.hasOwn(ICON_TYPES, name);
}

/** A request path that is one of the icons, such as `/favicon.ico`. */
export function isIconPath(pathname: string): boolean {
	return pathname.startsWith('/') && isIconName(pathname.slice(1));
}
