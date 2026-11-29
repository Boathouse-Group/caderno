// The sign-up allow list as text: emails and `@domain` entries. Erasable TypeScript with no
// imports, so the app (src/lib/schemas/instance.ts) and the account deletion inside the image
// read it the same way.

/** The entries of an allow list, in lower case, split on whitespace, commas and semicolons. */
export function parseAllowList(text: string | null | undefined): string[] {
	return (text ?? '')
		.split(/[\s,;]+/)
		.map((entry) => entry.trim().toLowerCase())
		.filter(Boolean);
}
