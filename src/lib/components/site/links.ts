import { PUBLIC_SOURCE_URL } from '$app/env/public';

/** The public repository, for the self-hosted install and the footer (from configuration). */
export const SOURCE_URL = PUBLIC_SOURCE_URL;

/** The folder a `git clone` of the repository creates. */
export const SOURCE_FOLDER =
	new URL(SOURCE_URL).pathname.split('/').filter(Boolean).at(-1) ?? 'notebook';

/** Assistants with a connection guide shown on the public pages, with their display names. */
export const SITE_GUIDES = [
	{ client: 'claude', name: 'Claude' },
	{ client: 'chatgpt', name: 'ChatGPT' },
	{ client: 'cursor', name: 'Cursor' },
	{ client: 'gemini', name: 'Gemini' },
	{ client: 'antigravity', name: 'Antigravity' },
	{ client: 'vscode', name: 'VS Code' },
	{ client: 'codex', name: 'Codex' },
	{ client: 'perplexity', name: 'Perplexity' },
	{ client: 'le-chat', name: 'Le Chat' }
] as const;
