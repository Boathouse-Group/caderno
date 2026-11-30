/**
 * The sources of the comparison page (`/comparar`), as recorded in
 * `raw/2026-11-30-comparison-research.md` and its addendum (N12, O7). Titles are the pages' own, in their language; a page
 * the research names without a title shows its address. The app's own facts link to the public
 * wiki pages they come from.
 */

/** The day every source was read, as `YYYY-MM-DD`. */
export const COMPARISON_CHECKED = '2026-11-30';

/** The compared products, the app first, in the order of the columns. */
export const COMPARED = ['app', 'notion', 'onenote', 'obsidian'] as const;
export type Compared = (typeof COMPARED)[number];

/** The other products' names, shown in text only. */
export const PRODUCT_NAMES: Record<Exclude<Compared, 'app'>, string> = {
	notion: 'Notion',
	onenote: 'OneNote',
	obsidian: 'Obsidian'
};

export interface SourceLink {
	url: string;
	/** The page's title, or null when the research names none: the address is shown instead. */
	title: string | null;
}

export interface Source {
	id: string;
	links: SourceLink[];
}

const WIKI = 'https://github.com/Boathouse-Group/caderno/blob/main/wiki/features';

const wiki = (page: string, title: string): SourceLink => ({ url: `${WIKI}/${page}.md`, title });

const NOTION_MCP: SourceLink = {
	url: 'https://developers.notion.com/guides/mcp/get-started-with-mcp',
	title: 'Connect to Notion MCP'
};

const OBSIDIAN_CONNECTORS: SourceLink = {
	url: 'https://obsidian.md/help/connectors',
	title: 'Connectors'
};

/** Every footnote of the page, grouped by product in the order of the columns. */
export const SOURCES: Record<Compared, Source[]> = {
	app: [
		{ id: 'C1', links: [wiki('mcp-connector', 'MCP connector')] },
		{
			id: 'C2',
			links: [
				wiki('connections-and-oauth', 'Connections and OAuth'),
				wiki('api-tokens', 'API tokens')
			]
		},
		{ id: 'C3', links: [wiki('versions-and-activity', 'Versions and activity')] },
		{ id: 'C4', links: [wiki('connections-and-oauth', 'Connections and OAuth')] },
		{
			id: 'C5',
			links: [wiki('private-folders-and-protected-notes', 'Private folders and protected notes')]
		},
		{ id: 'C6', links: [wiki('skills', 'Skills')] }
	],
	notion: [
		{ id: 'N1', links: [NOTION_MCP] },
		{
			id: 'N2',
			links: [
				{
					url: 'https://www.notion.com/help/notion-mcp',
					title: 'Connect AI tools to your workspace with Notion MCP'
				}
			]
		},
		{
			id: 'N3',
			links: [
				{
					url: 'https://www.notion.com/help/duplicate-delete-and-restore-content',
					title: 'Delete & restore content in Notion'
				}
			]
		},
		{
			id: 'N4',
			links: [
				{
					url: 'https://developers.notion.com/guides/mcp/tools-faqs.md',
					title: 'Notion MCP tool FAQs'
				}
			]
		},
		{
			id: 'N5',
			links: [
				{
					url: 'https://developers.notion.com/guides/mcp/tools-search-reference.md',
					title: 'Search and read information, technical reference'
				}
			]
		},
		{ id: 'N6', links: [NOTION_MCP] },
		{
			id: 'N7',
			links: [
				{
					url: 'https://www.notion.com/help/use-notion-pages-in-chatgpt',
					title: 'Use Notion pages in ChatGPT & Claude'
				}
			]
		},
		{
			id: 'N8',
			links: [{ url: 'https://developers.notion.com/reference/patch-page', title: 'Update page' }]
		},
		{
			id: 'N9',
			links: [
				{
					url: 'https://developers.notion.com/guides/mcp/notion-skills.md',
					title: 'Use Notion Skills with MCP'
				}
			]
		},
		{
			id: 'N10',
			links: [
				{
					url: 'https://developers.notion.com/prompts/setup.md',
					title: 'Set up Notion for your agent'
				}
			]
		},
		{
			id: 'N11',
			links: [
				{
					url: 'https://developers.notion.com/guides/mcp/mcp-security-best-practices.md',
					title: 'Security best practices'
				}
			]
		},
		{ id: 'N12', links: [NOTION_MCP] }
	],
	onenote: [
		{
			id: 'M1',
			links: [
				{
					url: 'https://learn.microsoft.com/en-us/microsoft-agent-365/tooling-servers-overview',
					title: 'Understand MCP server options in Agent 365'
				}
			]
		},
		{
			id: 'M3',
			links: [
				{
					url: 'https://learn.microsoft.com/en-us/graph/api/resources/onenote-api-overview',
					title: 'Use the OneNote REST API'
				}
			]
		},
		{
			id: 'M4',
			links: [
				{
					url: 'https://learn.microsoft.com/en-us/graph/permissions-reference',
					title: 'Microsoft Graph permissions reference'
				}
			]
		},
		{
			id: 'M5',
			links: [
				{
					url: 'https://support.microsoft.com/en-us/onenote/onenote-for-web-help-and-learning/differences-between-using-a-notebook-in-the-browser-and-in-onenote',
					title: 'Differences between using a notebook in the browser and in OneNote'
				}
			]
		},
		{
			id: 'M6',
			links: [
				{
					url: 'https://support.microsoft.com/en-us/office/show-authors-in-a-shared-notebook-in-onenote-for-windows-b6a043bd-e46b-4d50-9e96-b6df1b0ce569',
					title: 'Show authors in a shared notebook in OneNote for Windows'
				}
			]
		},
		{
			id: 'M7',
			links: [
				{
					url: 'https://learn.microsoft.com/en-us/graph/api/resources/onenotepage',
					title: 'onenotePage resource type'
				}
			]
		},
		{
			id: 'M8',
			links: [
				{
					url: 'https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/protect-your-notes-with-a-password',
					title: 'Protect your notes with a password'
				}
			]
		},
		{
			id: 'M9',
			links: [
				{
					url: 'https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/how-to-share-a-onenote-notebook',
					title: 'How to share a OneNote notebook'
				}
			]
		},
		{
			id: 'M10',
			links: [
				{
					url: 'https://support.microsoft.com/en-us/microsoft-365-copilot/provide-custom-instructions-for-your-microsoft-365-copilot-notebook',
					title: 'Provide custom instructions for your Microsoft Copilot Notebook'
				},
				{
					url: 'https://support.microsoft.com/en-us/microsoft-365-copilot/compare-microsoft-365-copilot-notebooks-and-microsoft-onenote-notebooks',
					title: null
				}
			]
		}
	],
	obsidian: [
		{ id: 'O1', links: [OBSIDIAN_CONNECTORS] },
		{ id: 'O2', links: [{ url: 'https://obsidian.md/help/cli', title: 'Obsidian CLI' }] },
		{
			id: 'O3',
			links: [{ url: 'https://obsidian.md/help/sync/version-history', title: 'Version history' }]
		},
		{
			id: 'O4',
			links: [{ url: 'https://obsidian.md/help/plugins/file-recovery', title: 'File recovery' }]
		},
		{
			id: 'O5',
			links: [
				{
					url: 'https://obsidian.md/help/sync/collaborate',
					title: 'Collaborate on a shared vault'
				}
			]
		},
		{ id: 'O6', links: [OBSIDIAN_CONNECTORS] },
		{ id: 'O7', links: [{ url: 'https://obsidian.md/pricing', title: 'Pricing - Obsidian' }] }
	]
};

/** The anchor of a source's entry in the list, for the footnote markers. */
export function sourceAnchor(id: string): string {
	return `source-${id.toLowerCase()}`;
}
