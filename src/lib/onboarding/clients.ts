/** Assistants with a connection guide at /ligar/<client>. */
export const GUIDE_CLIENTS = [
	'claude',
	'chatgpt',
	'cursor',
	'claude-code',
	'gemini',
	'antigravity',
	'github-copilot',
	'codex',
	'perplexity',
	'mistral-vibe',
	'terminal-agents',
	'gemini-enterprise'
] as const;
export type GuideClient = (typeof GUIDE_CLIENTS)[number];

export function isGuideClient(value: string): value is GuideClient {
	return (GUIDE_CLIENTS as readonly string[]).includes(value);
}

/** Old guide addresses, with the guide that replaced each one. They redirect permanently. */
export const RENAMED_GUIDES: Readonly<Record<string, GuideClient>> = {
	'le-chat': 'mistral-vibe',
	vscode: 'github-copilot'
};

/** The guide that replaced an old guide address, or undefined for any other value. */
export function renamedGuide(value: string): GuideClient | undefined {
	return Object.hasOwn(RENAMED_GUIDES, value) ? RENAMED_GUIDES[value] : undefined;
}
