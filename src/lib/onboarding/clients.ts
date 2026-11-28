/** Assistants with a connection guide at /ligar/<client>. */
export const GUIDE_CLIENTS = [
	'claude',
	'chatgpt',
	'cursor',
	'claude-code',
	'gemini',
	'antigravity',
	'gemini-enterprise'
] as const;
export type GuideClient = (typeof GUIDE_CLIENTS)[number];

export function isGuideClient(value: string): value is GuideClient {
	return (GUIDE_CLIENTS as readonly string[]).includes(value);
}
