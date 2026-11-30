/**
 * The sources of the comparison page (`/comparar`), as recorded in
 * `raw/2026-11-30-comparison-research.md`, its addendum,
 * `raw/2026-11-30-comparison-research-rework.md`, `raw/2026-11-30-chatgpt-test.md` and
 * `raw/2026-11-30-basic-memory-sources.md`. Titles are the pages' own, in their language; a page
 * the research names without a title, or whose title holds prices, shows its address. The app's
 * own facts link to the public wiki pages they come from. The page lists only the sources its
 * cells cite.
 */

import { m } from '#lib/paraglide/messages.js';

/** The day every source was read, as `YYYY-MM-DD`. */
export const COMPARISON_CHECKED = '2026-11-30';

/** The compared products, the app first, in the order of the columns. */
export const COMPARED = ['app', 'notion', 'onenote', 'obsidian', 'basicmemory'] as const;
export type Compared = (typeof COMPARED)[number];

/** The sources of the prices section's figures: they show the date the prices were read. */
export const PRICE_SOURCES: ReadonlySet<string> = new Set(['N18', 'M14', 'M15', 'O7', 'O8', 'B13']);

/** The groups of the sources list: the products, then the assistants the page names. */
export const SOURCE_GROUPS = [...COMPARED, 'claude', 'chatgpt'] as const;
export type SourceGroup = (typeof SOURCE_GROUPS)[number];

/** The other products' and the assistants' names, shown in text only. */
export const PRODUCT_NAMES: Record<Exclude<SourceGroup, 'app'>, string> = {
	notion: 'Notion',
	onenote: 'OneNote',
	obsidian: 'Obsidian',
	basicmemory: 'Basic Memory',
	claude: 'Claude',
	chatgpt: 'ChatGPT'
};

/**
 * How a product's cell compares with the app's on its row: the same, partly, or not at all (or
 * not in the product's official documentation). The app's own cells have none.
 */
export type Mark = 'same' | 'partly' | 'no';

export interface SourceLink {
	url: string;
	/**
	 * The page's title, or null when the research names none: the address is shown instead. Our
	 * own records have a title in each language, as a message.
	 */
	title: string | null | (() => string);
}

export interface Source {
	id: string;
	links: SourceLink[];
}

const WIKI = 'https://github.com/Boathouse-Group/caderno/blob/main/wiki/features';

const wiki = (page: string, title: string): SourceLink => ({ url: `${WIKI}/${page}.md`, title });

const link = (url: string, title: string | null): SourceLink => ({ url, title });

const NOTION_MCP = link(
	'https://developers.notion.com/guides/mcp/get-started-with-mcp',
	'Connect to Notion MCP'
);

const OBSIDIAN_CONNECTORS = link('https://obsidian.md/help/connectors', 'Connectors');

const BASIC_MEMORY_DOCS = 'https://docs.basicmemory.com';

const basicMemory = (page: string, title: string): SourceLink =>
	link(`${BASIC_MEMORY_DOCS}/${page}`, title);

/** Every footnote the page can show, grouped in the order of SOURCE_GROUPS. */
export const SOURCES: Record<SourceGroup, Source[]> = {
	app: [
		{ id: 'C1', links: [wiki('mcp-connector', 'MCP connector')] },
		{ id: 'C3', links: [wiki('versions-and-activity', 'Versions and activity')] },
		{ id: 'C4', links: [wiki('connections-and-oauth', 'Connections and OAuth')] },
		{
			id: 'C5',
			links: [wiki('private-folders-and-protected-notes', 'Private folders and protected notes')]
		},
		{ id: 'C6', links: [wiki('skills', 'Skills')] },
		{ id: 'C7', links: [wiki('onboarding', 'Onboarding')] },
		{ id: 'C8', links: [wiki('skills', 'Skills'), wiki('mcp-connector', 'MCP connector')] },
		{
			id: 'C9',
			links: [{ url: `${WIKI}/onboarding.md`, title: m.compare_source_c9_title }]
		}
	],
	notion: [
		{
			id: 'N2',
			links: [
				link(
					'https://www.notion.com/help/notion-mcp',
					'Connect AI tools to your workspace with Notion MCP'
				)
			]
		},
		{
			id: 'N3',
			links: [
				link(
					'https://www.notion.com/help/duplicate-delete-and-restore-content',
					'Delete & restore content in Notion'
				)
			]
		},
		{
			id: 'N4',
			links: [
				link('https://developers.notion.com/guides/mcp/tools-faqs.md', 'Notion MCP tool FAQs')
			]
		},
		{ id: 'N6', links: [NOTION_MCP] },
		{
			id: 'N7',
			links: [
				link(
					'https://www.notion.com/help/use-notion-pages-in-chatgpt',
					'Use Notion pages in ChatGPT & Claude'
				)
			]
		},
		{
			id: 'N8',
			links: [link('https://developers.notion.com/reference/patch-page', 'Update page')]
		},
		{
			id: 'N11',
			links: [
				link(
					'https://developers.notion.com/guides/mcp/mcp-security-best-practices.md',
					'Security best practices'
				)
			]
		},
		{
			id: 'N13',
			links: [link('https://claude.com/marketplace/connectors/notion', 'Notion connector')]
		},
		{ id: 'N14', links: [NOTION_MCP] },
		{
			id: 'N15',
			links: [
				link(
					'https://help.openai.com/en/articles/12532955-notion-app-and-setup-in-chatgpt',
					'Notion app and setup in ChatGPT'
				)
			]
		},
		{
			id: 'N16',
			links: [
				link('https://www.notion.com/help/skills-for-notion-agent', 'Skills for Notion Agent')
			]
		},
		{
			id: 'N17',
			links: [link('https://claude.com/plugins/notion', 'Notion | Claude by Anthropic')]
		},
		{
			id: 'N18',
			links: [
				link(
					'https://www.notion.com/pricing',
					'Notion Pricing Plans: Free, Plus, Business, & Enterprise.'
				)
			]
		},
		{
			id: 'N19',
			links: [
				link(
					'https://www.notion.com/help/understanding-block-usage',
					'Understanding block usage in Notion'
				)
			]
		}
	],
	onenote: [
		{
			id: 'M5',
			links: [
				link(
					'https://support.microsoft.com/en-us/onenote/onenote-for-web-help-and-learning/differences-between-using-a-notebook-in-the-browser-and-in-onenote',
					'Differences between using a notebook in the browser and in OneNote'
				)
			]
		},
		{
			id: 'M6',
			links: [
				link(
					'https://support.microsoft.com/en-us/office/show-authors-in-a-shared-notebook-in-onenote-for-windows-b6a043bd-e46b-4d50-9e96-b6df1b0ce569',
					'Show authors in a shared notebook in OneNote for Windows'
				)
			]
		},
		{
			id: 'M8',
			links: [
				link(
					'https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/protect-your-notes-with-a-password',
					'Protect your notes with a password'
				)
			]
		},
		{
			id: 'M9',
			links: [
				link(
					'https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/how-to-share-a-onenote-notebook',
					'How to share a OneNote notebook'
				)
			]
		},
		{
			id: 'M10',
			links: [
				link(
					'https://support.microsoft.com/en-us/microsoft-365-copilot/provide-custom-instructions-for-your-microsoft-365-copilot-notebook',
					'Provide custom instructions for your Microsoft Copilot Notebook'
				),
				link(
					'https://support.microsoft.com/en-us/microsoft-365-copilot/compare-microsoft-365-copilot-notebooks-and-microsoft-onenote-notebooks',
					null
				)
			]
		},
		{
			id: 'M11',
			links: [link('https://support.claude.com/en/articles/15183774', 'Connect to Microsoft 365')]
		},
		{
			id: 'M12',
			links: [
				link(
					'https://help.openai.com/en/articles/20001511-using-onenote-in-chatgpt-and-codex',
					'Using OneNote in ChatGPT and Codex'
				)
			]
		},
		{
			id: 'M13',
			links: [
				link(
					'https://support.microsoft.com/en-us/topic/a624e692-b78b-4c09-b07f-46181958118f',
					"What's the difference between the OneNote versions?"
				)
			]
		},
		{
			id: 'M14',
			links: [
				link(
					'https://www.microsoft.com/pt-pt/microsoft-365/buy/compare-all-microsoft-365-products',
					'Comparar Todos os Planos e Preços do Microsoft 365 (anteriormente, Office 365)'
				),
				link(
					'https://www.microsoft.com/en-us/microsoft-365/buy/compare-all-microsoft-365-products',
					'Compare Microsoft 365 Plans & Pricing (Formerly Office 365)'
				)
			]
		},
		{
			id: 'M15',
			links: [
				link(
					'https://www.microsoft.com/pt-pt/microsoft-365/basic',
					'Guia de Utilizador do Microsoft 365 para Utilizadores Individuais'
				),
				link('https://www.microsoft.com/en-us/microsoft-365/basic', null)
			]
		}
	],
	obsidian: [
		{ id: 'O1', links: [OBSIDIAN_CONNECTORS] },
		{ id: 'O2', links: [link('https://obsidian.md/help/cli', 'Obsidian CLI')] },
		{
			id: 'O3',
			links: [link('https://obsidian.md/help/sync/version-history', 'Version history')]
		},
		{
			id: 'O4',
			links: [link('https://obsidian.md/help/plugins/file-recovery', 'File recovery')]
		},
		{ id: 'O6', links: [OBSIDIAN_CONNECTORS] },
		{ id: 'O7', links: [link('https://obsidian.md/pricing', 'Pricing - Obsidian')] },
		{ id: 'O8', links: [link('https://obsidian.md/sync', 'Obsidian Sync')] }
	],
	basicmemory: [
		{ id: 'B1', links: [basicMemory('start-here/quickstart-cloud', 'Quickstart: Cloud')] },
		{ id: 'B2', links: [basicMemory('integrations/claude-desktop', 'Claude Desktop')] },
		{ id: 'B3', links: [basicMemory('integrations/chatgpt', 'ChatGPT')] },
		{ id: 'B4', links: [basicMemory('start-here/quickstart-local', 'Quickstart: Local')] },
		{
			id: 'B5',
			links: [basicMemory('reference/mcp-tools-reference', 'MCP Tools Reference')]
		},
		{ id: 'B6', links: [basicMemory('cloud/file-history', 'File History')] },
		{ id: 'B7', links: [basicMemory('cloud/web-app', 'Web App')] },
		{ id: 'B8', links: [basicMemory('cloud/api-keys', 'API Keys')] },
		{ id: 'B9', links: [basicMemory('teams/seats-and-billing', 'Plans and Billing')] },
		{ id: 'B10', links: [basicMemory('cloud/routing', 'Local & Cloud Routing')] },
		{ id: 'B11', links: [basicMemory('integrations/skills', 'Agent Skills')] },
		{
			id: 'B12',
			links: [basicMemory('reference/ai-assistant-guide', 'AI Assistant Guide')]
		},
		// The page's own title holds prices, so the address stands in for it.
		{ id: 'B13', links: [link('https://basicmemory.com/pricing', null)] },
		{
			id: 'B14',
			links: [basicMemory('start-here/what-is-basic-memory', 'What is Basic Memory')]
		}
	],
	claude: [
		{
			id: 'A1',
			links: [
				link(
					'https://support.claude.com/en/articles/11176164-use-connectors',
					"Use connectors to extend Claude's capabilities"
				)
			]
		},
		{
			id: 'A2',
			links: [
				link(
					'https://support.claude.com/en/articles/11175166',
					'Get started with custom connectors using remote MCP'
				)
			]
		},
		{ id: 'A3', links: [link('https://claude.com/docs/plugins/overview', 'Plugins')] },
		{
			id: 'A4',
			links: [
				link(
					'https://support.claude.com/en/articles/13837440-use-plugins-in-claude-cowork',
					'Use plugins in Claude'
				)
			]
		}
	],
	chatgpt: [
		{
			id: 'G2',
			links: [
				link(
					'https://help.openai.com/en/articles/20001256-plugins-in-chatgpt-and-codex',
					'Plugins in ChatGPT'
				)
			]
		},
		{
			id: 'G3',
			links: [
				link(
					'https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-apps-in-chatgpt',
					'Connecting custom MCP servers in ChatGPT'
				)
			]
		}
	]
};

/** The anchor of a source's entry in the list, for the footnote markers. */
export function sourceAnchor(id: string): string {
	return `source-${id.toLowerCase()}`;
}
