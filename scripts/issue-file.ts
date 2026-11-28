import { parse } from 'yaml';

/** The opt-in lists an issue goes to: news (the marketing consent) or releases and security notices. */
export const ISSUE_LISTS = ['news', 'releases'] as const;
export type IssueList = (typeof ISSUE_LISTS)[number];

/** Stands in for the app's address when a file is checked without it. */
const PLACEHOLDER_ORIGIN = 'https://app.invalid';

/**
 * Whether a button may lead to `url`: any https address, or a path of the app. A path counts
 * only when it resolves to the app's own origin, so `//host` and `/\host` are refused.
 */
export function isSafeButtonUrl(url: string, origin?: string): boolean {
	if (/\s/.test(url)) return false;
	try {
		const base = new URL(origin || PLACEHOLDER_ORIGIN);
		const resolved = new URL(url, base);
		if (/^https:\/\//i.test(url)) return resolved.protocol === 'https:';
		return url.startsWith('/') && resolved.origin === base.origin;
	} catch {
		return false;
	}
}

export interface IssueText {
	subject: string;
	/** Markdown. */
	body: string;
	/** The email's one button; the notebook when it is null. */
	button: { label: string; url: string } | null;
}

/**
 * Reads one language of an issue: front matter with `subject` (required) and, together,
 * `button` and `url` (an https address or a path of the app such as `/notes`), then the
 * markdown body.
 */
export function parseIssueFile(source: string, name: string, origin?: string): IssueText {
	// `origin` is the app's ORIGIN when known; a path must resolve to it.
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
	if (!match) throw new Error(`${name}: start with front matter: ---, subject: ..., ---`);
	const meta: unknown = parse(match[1]) ?? {};
	if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) {
		throw new Error(`${name}: the front matter must be key: value lines`);
	}
	const { subject, button, url } = meta as Record<string, unknown>;
	if (typeof subject !== 'string' || !subject.trim())
		throw new Error(`${name}: subject is missing`);
	if (subject.length > 150) throw new Error(`${name}: subject is longer than 150 characters`);
	if ((button === undefined) !== (url === undefined)) {
		throw new Error(`${name}: give both button and url, or neither`);
	}
	if (button !== undefined && (typeof button !== 'string' || !button.trim())) {
		throw new Error(`${name}: button must be a short text`);
	}
	if (url !== undefined && (typeof url !== 'string' || !isSafeButtonUrl(url, origin))) {
		throw new Error(`${name}: url must be an https:// address or a path of the app such as /notes`);
	}
	const body = match[2].trim();
	if (!body) throw new Error(`${name}: the body is empty`);
	return {
		subject: subject.trim(),
		body,
		button: typeof button === 'string' ? { label: button.trim(), url: url as string } : null
	};
}
