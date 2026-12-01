import { PUBLIC_SOURCE_URL } from '$app/env/public';
import type { GuideClient } from '#lib/onboarding/clients.ts';
import { guideLinkLabel, guideName } from '#lib/onboarding/guides.ts';

/** The public repository, for the self-hosted install and the footer (from configuration). */
export const SOURCE_URL = PUBLIC_SOURCE_URL;

/** The folder a `git clone` of the repository creates. */
export const SOURCE_FOLDER =
	new URL(SOURCE_URL).pathname.split('/').filter(Boolean).at(-1) ?? 'notebook';

/** Assistants with a connection guide shown on the public pages, in their order. */
export const SITE_GUIDE_CLIENTS = [
	'claude',
	'chatgpt',
	'cursor',
	'gemini',
	'antigravity',
	'github-copilot',
	'codex',
	'perplexity',
	'mistral-vibe',
	'terminal-agents'
] as const satisfies readonly GuideClient[];

/** The guides of the public pages, with their names and link labels in the current language. */
export function siteGuides(): { client: GuideClient; name: string; label: string }[] {
	return SITE_GUIDE_CLIENTS.map((client) => ({
		client,
		name: guideName(client),
		label: guideLinkLabel(client)
	}));
}
