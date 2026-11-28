/** Redirect addresses offered as presets when a person creates a manual OAuth client. */
export const REDIRECT_PRESETS = [
	{
		id: 'gemini-enterprise',
		name: 'Gemini Enterprise',
		uri: 'https://vertexaisearch.cloud.google.com/oauth-redirect'
	},
	{ id: 'antigravity', name: 'Antigravity', uri: 'https://antigravity.google/oauth-callback' }
] as const;

/** How a manual client proves itself at the token endpoint: one method per client. */
export const CLIENT_AUTH_METHODS = ['client_secret_basic', 'client_secret_post'] as const;
export type ClientAuthMethod = (typeof CLIENT_AUTH_METHODS)[number];

/** Most redirect addresses one manual client may have. */
export const MAX_REDIRECT_URIS = 10;

/** The redirect addresses typed in the form, one per line, without blanks or repeats. */
export function redirectLines(text: string): string[] {
	return [
		...new Set(
			text
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter(Boolean)
		)
	];
}
