import { PUBLIC_APP_NAME } from '$app/env/public';
import { m } from '#lib/paraglide/messages.js';
import type { GuideClient } from './clients.ts';

/**
 * The step-by-step guide for each assistant: one source for the public pages at
 * /ligar/<client> and the guide in the settings, so the two never say different things.
 */

/** Something the person creates in the settings before a step can be followed. */
export type GuideCreate = 'token' | 'client';

export interface GuideStep {
	text: string;
	/** In the settings, the step links to the form that creates it. */
	create?: GuideCreate;
}

export interface GuideSection {
	title?: string;
	intro?: string;
	steps: GuideStep[];
	command?: string | null;
	/** Steps that follow the command, numbered on from `steps`. */
	after?: GuideStep[];
	/** Values to copy into the assistant's form, with the label that form uses. */
	fields?: { label: string; value: string }[];
}

export interface Guide {
	client: GuideClient;
	name: string;
	intro: string;
	/** A limit of the assistant itself that the reader should know before starting. */
	notice?: string;
	/** The connector address is a field of its own (Gemini Enterprise) rather than the top box. */
	hideConnectorUrl?: boolean;
	sections: GuideSection[];
	/** Another guide that fits better in some cases. */
	seeAlso?: { client: GuideClient; text: string };
}

/** What a form for a manual OAuth client asks for, besides the client's own ID and secret. */
export interface GuideOAuth {
	authorizationUrl: string;
	tokenUrl: string;
	scopes: string;
	resourceParameter: string;
	host: string;
}

export interface GuideContext {
	connectorUrl: string;
	oauth: GuideOAuth | null;
}

/** The display name of each assistant with a guide. */
export const GUIDE_NAMES: Record<GuideClient, string> = {
	claude: 'Claude',
	chatgpt: 'ChatGPT',
	cursor: 'Cursor',
	'claude-code': 'Claude Code',
	gemini: 'Gemini',
	antigravity: 'Antigravity',
	vscode: 'VS Code',
	codex: 'Codex',
	perplexity: 'Perplexity',
	'le-chat': 'Le Chat',
	'gemini-enterprise': 'Gemini Enterprise'
};

/** The name the configuration snippets give the server: the app's name, as a slug. */
export const guideServerName = () => PUBLIC_APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** The server's name for forms that accept no spaces or special characters (Le Chat). */
const plainServerName = () => PUBLIC_APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '');

const step = (text: string, create?: GuideCreate): GuideStep =>
	create ? { text, create } : { text };

/** The guide for one assistant, in the current language. */
export function connectionGuide(client: GuideClient, { connectorUrl, oauth }: GuideContext): Guide {
	const app = PUBLIC_APP_NAME;
	const serverName = guideServerName();
	const name = GUIDE_NAMES[client];
	const intro = m.guide_intro({ client: name });
	const antigravityConfig = (entry: Record<string, unknown>) =>
		JSON.stringify({ mcpServers: { [serverName]: entry } }, null, 2);

	switch (client) {
		case 'claude':
			return {
				client,
				name,
				intro,
				sections: [
					{
						steps: [
							step(m.guide_claude_1()),
							step(m.guide_claude_2({ app })),
							step(m.guide_claude_3()),
							step(m.guide_claude_4({ app }))
						]
					}
				]
			};
		case 'chatgpt':
			return {
				client,
				name,
				intro,
				notice: m.guide_chatgpt_notice(),
				sections: [
					{
						steps: [
							step(m.guide_chatgpt_1()),
							step(m.guide_chatgpt_2({ app })),
							step(m.guide_chatgpt_3()),
							step(m.guide_common_signin({ app })),
							step(m.guide_chatgpt_4({ app }))
						]
					}
				]
			};
		case 'cursor':
			return {
				client,
				name,
				intro,
				sections: [
					{
						steps: [
							step(m.guide_cursor_1()),
							step(m.guide_cursor_2()),
							step(m.guide_common_signin({ app }))
						],
						command: JSON.stringify(
							{ mcpServers: { [serverName]: { url: connectorUrl } } },
							null,
							2
						)
					}
				]
			};
		case 'claude-code':
			return {
				client,
				name,
				intro,
				sections: [
					{
						steps: [
							step(m.guide_cc_1()),
							step(m.guide_cc_2()),
							step(m.guide_common_signin({ app }))
						],
						command: `claude mcp add --transport http ${serverName} ${connectorUrl}`
					}
				]
			};
		case 'gemini':
			return {
				client,
				name,
				intro,
				notice: m.guide_gemini_notice(),
				sections: [
					{
						steps: [
							step(m.guide_gemini_1()),
							step(m.guide_gemini_2()),
							step(m.guide_gemini_3({ app }), 'client'),
							step(m.guide_common_signin({ app }))
						]
					}
				],
				seeAlso: { client: 'gemini-enterprise', text: m.guide_gemini_enterprise_link() }
			};
		case 'antigravity':
			return {
				client,
				name,
				intro,
				sections: [
					{
						steps: [step(m.guide_antigravity_1()), step(m.guide_antigravity_2())],
						command: antigravityConfig({ serverUrl: connectorUrl }),
						after: [step(m.guide_antigravity_3({ app }))]
					},
					{
						title: m.guide_token_title(),
						steps: [
							step(m.guide_token_create({ app }), 'token'),
							step(m.guide_antigravity_token_1())
						],
						command: antigravityConfig({
							serverUrl: connectorUrl,
							headers: { Authorization: 'Bearer <token>' }
						})
					},
					{
						title: 'Gemini CLI',
						intro: m.guide_gemini_cli_note(),
						steps: [step(m.guide_token_create({ app }), 'token'), step(m.guide_gemini_cli_1())],
						command: `gemini mcp add --transport http --header "Authorization: Bearer <token>" ${serverName} ${connectorUrl}`
					}
				]
			};
		case 'vscode':
			return {
				client,
				name,
				intro,
				notice: m.guide_vscode_notice(),
				sections: [
					{
						steps: [
							step(m.guide_vscode_1()),
							step(m.guide_vscode_2({ name: serverName })),
							step(m.guide_vscode_3()),
							step(m.guide_common_signin({ app }))
						]
					}
				]
			};
		case 'codex': {
			const tokenVariable = `${serverName.toUpperCase().replaceAll('-', '_')}_TOKEN`;
			return {
				client,
				name,
				intro,
				sections: [
					{
						title: 'Codex CLI',
						steps: [step(m.guide_codex_1())],
						command: `codex mcp add ${serverName} --url ${connectorUrl}`,
						after: [
							step(m.guide_codex_2({ name: serverName })),
							step(m.guide_common_signin({ app }))
						]
					},
					{
						title: m.guide_codex_ide_title(),
						intro: m.guide_codex_ide_note(),
						steps: [
							step(m.guide_codex_ide_1()),
							step(m.guide_codex_ide_2({ name: serverName })),
							step(m.guide_codex_ide_3({ app }))
						]
					},
					{
						title: m.guide_token_title(),
						steps: [
							step(m.guide_token_create({ app }), 'token'),
							step(m.guide_codex_token_1({ variable: tokenVariable }))
						],
						command: [
							`[mcp_servers.${serverName}]`,
							`url = "${connectorUrl}"`,
							`bearer_token_env_var = "${tokenVariable}"`
						].join('\n')
					}
				]
			};
		}
		case 'perplexity':
			return {
				client,
				name,
				intro,
				notice: m.guide_perplexity_notice(),
				sections: [
					{
						steps: [
							step(m.guide_perplexity_1()),
							step(m.guide_perplexity_2({ app })),
							step(m.guide_perplexity_3()),
							step(m.guide_common_signin({ app }))
						]
					}
				]
			};
		case 'le-chat':
			return {
				client,
				name,
				intro,
				notice: m.guide_lechat_notice(),
				sections: [
					{
						steps: [
							step(m.guide_lechat_1()),
							step(m.guide_lechat_2({ name: plainServerName() })),
							step(m.guide_lechat_3()),
							step(m.guide_common_signin({ app }))
						]
					}
				]
			};
		case 'gemini-enterprise':
			return {
				client,
				name,
				intro: m.guide_ge_intro({ app }),
				hideConnectorUrl: true,
				sections: [
					{
						steps: [
							step(m.guide_ge_1({ app }), 'client'),
							step(m.guide_ge_2({ app })),
							step(m.guide_ge_3()),
							step(m.guide_ge_4({ app }))
						],
						after: [step(m.guide_ge_5()), step(m.guide_ge_6({ app }))],
						fields: oauth
							? [
									{ label: 'MCP Server URL', value: connectorUrl },
									{ label: 'Authorization URL', value: oauth.authorizationUrl },
									{ label: 'Authorization URL Parameters', value: oauth.resourceParameter },
									{ label: 'Token URL', value: oauth.tokenUrl },
									{ label: 'Scopes', value: oauth.scopes }
								]
							: []
					},
					{
						title: m.guide_ge_blocked_title(),
						intro: m.guide_ge_blocked({ host: oauth?.host ?? '' }),
						steps: []
					}
				]
			};
	}
}
