import { PUBLIC_APP_NAME } from '$app/env/public';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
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
	/** The page's heading and title. */
	title: string;
	/** The page's meta description. */
	description: string;
	intro: string;
	/** When the steps were last checked against the assistant's documentation, as a sentence. */
	checked?: string;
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

/** The display names of the assistants with a guide; the terminal agents' guide has its own. */
const NAMES: Record<Exclude<GuideClient, 'terminal-agents'>, string> = {
	claude: 'Claude',
	chatgpt: 'ChatGPT',
	cursor: 'Cursor',
	'claude-code': 'Claude Code',
	gemini: 'Gemini',
	antigravity: 'Antigravity',
	'github-copilot': 'GitHub Copilot',
	codex: 'Codex',
	perplexity: 'Perplexity',
	'mistral-vibe': 'Mistral Vibe',
	'gemini-enterprise': 'Gemini Enterprise'
};

/** The name of a guide, in the current language: the assistant's name. */
export function guideName(client: GuideClient): string {
	return client === 'terminal-agents' ? m.guide_terminal_name() : NAMES[client];
}

/** The label of a link to a guide, in the current language. */
export function guideLinkLabel(client: GuideClient): string {
	return client === 'terminal-agents'
		? m.guide_terminal_link()
		: m.site_guide_link({ client: NAMES[client] });
}

/** The day each guide's steps were last checked against the assistant's documentation. */
export const GUIDE_CHECKED: Partial<Record<GuideClient, string>> = {
	'github-copilot': '2026-12-01',
	'mistral-vibe': '2026-12-01',
	'terminal-agents': '2026-12-01'
};

/** The sentence with the day a guide was last checked, in the current language. */
function checkedSentence(day: string | undefined): string | undefined {
	if (!day) return undefined;
	const date = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeZone: 'UTC' }).format(
		new Date(`${day}T00:00:00Z`)
	);
	return m.guide_checked({ date });
}

/** The name the configuration snippets give the server: the app's name, as a slug. */
export const guideServerName = () => PUBLIC_APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** The server's name for forms that accept no spaces or special characters (Vibe Work). */
const plainServerName = () => PUBLIC_APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '');

const step = (text: string, create?: GuideCreate): GuideStep =>
	create ? { text, create } : { text };

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** The guide for one assistant, in the current language. */
export function connectionGuide(client: GuideClient, context: GuideContext): Guide {
	const name = guideName(client);
	const app = PUBLIC_APP_NAME;
	const titled = client === 'terminal-agents';
	const guide = guideBody(client, name, context);
	const checked = checkedSentence(GUIDE_CHECKED[client]);
	return {
		...guide,
		title: titled ? m.guide_terminal_title({ app }) : m.guide_title({ client: name, app }),
		description: titled ? m.guide_terminal_meta({ app }) : m.guide_meta({ client: name, app }),
		...(checked ? { checked } : {})
	};
}

type GuideBody = Omit<Guide, 'title' | 'description' | 'checked'>;

function guideBody(
	client: GuideClient,
	name: string,
	{ connectorUrl, oauth }: GuideContext
): GuideBody {
	const app = PUBLIC_APP_NAME;
	const serverName = guideServerName();
	const intro = m.guide_intro({ client: name });
	const antigravityConfig = (entry: Record<string, unknown>) =>
		json({ mcpServers: { [serverName]: entry } });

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
		case 'github-copilot': {
			// An Agents secret of the repository holds the whole header, as GitHub's examples do.
			const cloudSecret = `COPILOT_MCP_${serverName.toUpperCase().replaceAll('-', '_')}_AUTH`;
			return {
				client,
				name,
				intro,
				notice: m.guide_copilot_notice(),
				sections: [
					{
						title: 'VS Code',
						steps: [
							step(m.guide_vscode_1()),
							step(m.guide_vscode_2({ name: serverName })),
							step(m.guide_vscode_3()),
							step(m.guide_common_signin({ app }))
						]
					},
					{
						title: 'Copilot CLI',
						steps: [step(m.guide_cc_1())],
						command: `copilot mcp add --transport http ${serverName} ${connectorUrl}`,
						after: [
							step(m.guide_copilot_cli_2({ name: serverName })),
							step(m.guide_common_signin({ app })),
							step(m.guide_copilot_cli_note())
						]
					},
					{
						title: 'Visual Studio',
						steps: [
							step(m.guide_copilot_vs_1()),
							step(m.guide_copilot_vs_2({ name: serverName })),
							step(m.guide_copilot_vs_3()),
							step(m.guide_common_signin({ app }))
						]
					},
					{
						title: m.guide_copilot_editors_title(),
						intro: m.guide_copilot_editors_note(),
						steps: [
							step(m.guide_token_create({ app }), 'token'),
							step(m.guide_copilot_editors_1()),
							step(m.guide_copilot_editors_2())
						],
						command: json({
							servers: {
								[serverName]: {
									url: connectorUrl,
									requestInit: { headers: { Authorization: 'Bearer <token>' } }
								}
							}
						})
					},
					{
						title: m.guide_copilot_cloud_title(),
						intro: m.guide_copilot_cloud(),
						steps: [
							step(m.guide_token_create({ app }), 'token'),
							step(m.guide_copilot_cloud_1({ secret: cloudSecret })),
							step(m.guide_copilot_cloud_2())
						],
						command: json({
							mcpServers: {
								[serverName]: {
									type: 'http',
									url: connectorUrl,
									headers: { Authorization: `$${cloudSecret}` },
									tools: ['*']
								}
							}
						}),
						after: [step(m.guide_copilot_cloud_3())]
					}
				]
			};
		}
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
		case 'mistral-vibe':
			return {
				client,
				name,
				intro: m.guide_vibe_intro(),
				notice: m.guide_vibe_notice(),
				sections: [
					{
						title: 'Vibe Work',
						intro: m.guide_vibe_work_note(),
						steps: [
							step(m.guide_vibe_work_1()),
							step(m.guide_vibe_work_2({ name: plainServerName() })),
							step(m.guide_vibe_work_3()),
							step(m.guide_common_signin({ app }))
						]
					},
					{
						title: 'Vibe Code',
						intro: m.guide_vibe_code_note(),
						steps: [step(m.guide_cc_1())],
						command: `vibe mcp add ${serverName} --url ${connectorUrl}`,
						after: [
							step(m.guide_vibe_code_2({ app })),
							step(m.guide_vibe_code_3({ name: serverName }))
						]
					}
				]
			};
		case 'terminal-agents':
			return {
				client,
				name,
				intro: m.guide_terminal_intro(),
				sections: [
					{
						title: m.guide_terminal_any_title(),
						intro: m.guide_terminal_any_note({ app }),
						steps: [
							step(m.guide_terminal_any_1()),
							step(m.guide_terminal_any_2()),
							step(m.guide_common_signin({ app }))
						]
					},
					{
						title: m.guide_token_title(),
						intro: m.guide_terminal_token_note(),
						steps: [step(m.guide_token_create({ app }), 'token'), step(m.guide_terminal_token_1())],
						command: 'Authorization: Bearer <token>'
					},
					{
						title: 'OpenCode',
						intro: m.guide_opencode_note(),
						steps: [step(m.guide_opencode_1())],
						command: json({
							mcp: { servers: { [serverName]: { type: 'remote', url: connectorUrl } } }
						}),
						after: [
							step(m.guide_opencode_2({ name: serverName })),
							step(m.guide_common_signin({ app }))
						]
					},
					{
						title: 'Oh My Pi (omp)',
						intro: m.guide_omp_note(),
						steps: [step(m.guide_omp_1())],
						command: json({ mcpServers: { [serverName]: { type: 'http', url: connectorUrl } } }),
						after: [step(m.guide_omp_2({ name: serverName })), step(m.guide_common_signin({ app }))]
					},
					{
						title: 'Pi',
						intro: m.guide_pi_note(),
						steps: [step(m.guide_pi_1())],
						command: json({ mcpServers: { [serverName]: { url: connectorUrl } } }),
						after: [step(m.guide_pi_2({ name: serverName })), step(m.guide_common_signin({ app }))]
					},
					{
						title: 'Hermes Agent',
						steps: [step(m.guide_hermes_1())],
						command: [
							'mcp_servers:',
							`  ${serverName}:`,
							`    url: "${connectorUrl}"`,
							'    auth: oauth'
						].join('\n'),
						after: [
							step(m.guide_hermes_2({ name: serverName })),
							step(m.guide_common_signin({ app }))
						]
					},
					{
						title: m.guide_herdr_title(),
						intro: m.guide_herdr({ app }),
						steps: []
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
