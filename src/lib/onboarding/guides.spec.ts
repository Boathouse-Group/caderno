import { beforeEach, describe, expect, it } from 'vitest';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import type { GuideClient } from './clients.ts';
import { connectionGuide, guideServerName } from './guides.ts';

const MCP_URL = 'https://notes.example.com/mcp';
const context = { connectorUrl: MCP_URL, oauth: null };
const app = PUBLIC_APP_NAME;
const id = guideServerName();

/** Every numbered step of a guide, in the order the page shows them. */
function steps(client: GuideClient): string[] {
	return connectionGuide(client, context).sections.flatMap((s) =>
		[...s.steps, ...(s.after ?? [])].map((x) => x.text)
	);
}

function claudeSteps(): string[] {
	return connectionGuide('claude', context).sections.flatMap((s) => s.steps.map((x) => x.text));
}

describe("Claude's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('has four steps, from the Plugins menu to the sign-in page', () => {
		expect(claudeSteps()).toEqual([
			'In Claude, open "Plugins" in the left menu and press "Add".',
			`Choose "Add a custom connector", name it ${PUBLIC_APP_NAME} and paste the link above.`,
			'Claude detects the settings by itself. Press "Add" at the bottom.',
			`Claude opens the ${PUBLIC_APP_NAME} sign-in page. Sign in and allow the connection.`
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		expect(claudeSteps()).toEqual([
			'No Claude, abre "Plugins" no menu da esquerda e carrega em "Add".',
			`Escolhe "Add a custom connector", dá-lhe o nome ${PUBLIC_APP_NAME} e cola o link acima.`,
			'O Claude deteta as definições sozinho. Carrega em "Add", no fundo.',
			`O Claude abre a página de entrada do ${PUBLIC_APP_NAME}. Entra e autoriza a ligação.`
		]);
	});
});

const SIGN_IN_EN = `A window opens: sign in to ${app}, name the connection and choose what it can see and do.`;
const SIGN_IN_PT = `Abre-se uma janela: entra no ${app}, dá nome à ligação e escolhe o que pode ver e fazer.`;

describe("ChatGPT's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('adds a custom MCP server from Plugins on the web, then the common sign-in', () => {
		const guide = connectionGuide('chatgpt', context);
		expect(guide.notice).toBe(
			'Do this in ChatGPT on the web: the phone app cannot add your own plugins yet. We tested it on the Free plan. On Business, Enterprise and Edu, only an admin can add it.'
		);
		expect(steps('chatgpt')).toEqual([
			'In ChatGPT, open "Plugins", press "Add" and choose "Add custom MCP server".',
			`Under "Name", type ${app}. Under "Connection", keep "Server URL" and paste the link above. Under "Authentication", keep OAuth.`,
			'Tick "I understand and want to continue" and press "Create as a plugin".',
			SIGN_IN_EN,
			`In a new conversation, ask about your notes, for example "List my folders in ${app}".`
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		expect(connectionGuide('chatgpt', context).notice).toBe(
			'Faz isto no ChatGPT na web: a app do telemóvel ainda não deixa juntar plugins próprios. Testámos no plano Free. Nos planos Business, Enterprise e Edu, só um administrador o pode juntar.'
		);
		expect(steps('chatgpt')).toEqual([
			'No ChatGPT, abre "Plugins", carrega em "Add" e escolhe "Add custom MCP server".',
			`Em "Name", escreve ${app}. Em "Connection", deixa "Server URL" e cola o link acima. Em "Authentication", deixa OAuth.`,
			'Marca "I understand and want to continue" e carrega em "Create as a plugin".',
			SIGN_IN_PT,
			`Numa conversa nova, pede-lhe algo sobre as tuas notas, por exemplo "Lista as minhas pastas no ${app}".`
		]);
	});
});

describe("VS Code's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('adds an HTTP server from the Command Palette, after the policy notice', () => {
		const guide = connectionGuide('vscode', context);
		expect(guide.name).toBe('VS Code');
		expect(guide.notice).toBe(
			'With Copilot Business or Copilot Enterprise, an administrator of your organisation must first turn on the "MCP servers in Copilot" policy.'
		);
		expect(steps('vscode')).toEqual([
			'In VS Code, with GitHub Copilot, open the "Command Palette" (Ctrl+Shift+P, or Cmd+Shift+P on a Mac) and run "MCP: Add Server".',
			`Choose "HTTP (HTTP or Server-Sent Events)", paste the link above and give it the ID ${id}.`,
			'Choose "Global", then "Copilot Global", and accept the request to trust the server.',
			SIGN_IN_EN
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		expect(connectionGuide('vscode', context).notice).toBe(
			'Com o Copilot Business ou o Copilot Enterprise, um administrador da tua organização tem de ligar primeiro a política "MCP servers in Copilot".'
		);
		expect(steps('vscode')).toEqual([
			'No VS Code, com o GitHub Copilot, abre a "Command Palette" (Ctrl+Shift+P, ou Cmd+Shift+P num Mac) e corre "MCP: Add Server".',
			`Escolhe "HTTP (HTTP or Server-Sent Events)", cola o link acima e dá-lhe o ID ${id}.`,
			'Escolhe "Global", depois "Copilot Global", e aceita o pedido para confiares no servidor.',
			SIGN_IN_PT
		]);
	});
});

describe("Codex's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	const variable = `${id.toUpperCase().replaceAll('-', '_')}_TOKEN`;

	it('has the CLI, the editor extension and a token, with their commands', () => {
		const guide = connectionGuide('codex', context);
		expect(guide.notice).toBeUndefined();
		expect(guide.sections.map((s) => s.title)).toEqual([
			'Codex CLI',
			'In the editor extension',
			'Or with a token'
		]);
		expect(guide.sections.map((s) => s.command ?? null)).toEqual([
			`codex mcp add ${id} --url ${MCP_URL}`,
			null,
			`[mcp_servers.${id}]\nurl = "${MCP_URL}"\nbearer_token_env_var = "${variable}"`
		]);
		expect(guide.sections[1].intro).toBe(
			'The Codex extension reads the same configuration as Codex CLI. If you already added the server in the terminal, it is there too.'
		);
		expect(guide.sections[2].steps[0].create).toBe('token');
		expect(steps('codex')).toEqual([
			'In a terminal, run this command:',
			`Then run codex mcp login ${id} to sign in.`,
			SIGN_IN_EN,
			'In the Codex extension, open the gear menu, choose "MCP servers" and then "Add server".',
			`Name it ${id}, choose "Streamable HTTP" and paste the link above. Save it and choose "Restart extension".`,
			`When Codex asks you to sign in, choose "Authenticate". Sign in to ${app}, name the connection and choose what it can see and do.`,
			`In ${app}, open Settings, Assistants and tokens, and create an access token.`,
			`Add this to the file ~/.codex/config.toml and put your token in the environment variable ${variable}:`
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		const guide = connectionGuide('codex', context);
		expect(guide.sections.map((s) => s.title)).toEqual([
			'Codex CLI',
			'Na extensão do editor',
			'Ou com um token'
		]);
		expect(guide.sections[1].intro).toBe(
			'A extensão do Codex lê a mesma configuração que o Codex CLI. Se já juntaste o servidor no terminal, ele também lá está.'
		);
		expect(steps('codex')).toEqual([
			'Num terminal, corre este comando:',
			`Depois, corre codex mcp login ${id} para entrares.`,
			SIGN_IN_PT,
			'Na extensão do Codex, abre o menu da roda dentada, escolhe "MCP servers" e depois "Add server".',
			`Dá-lhe o nome ${id}, escolhe "Streamable HTTP" e cola o link acima. Guarda e escolhe "Restart extension".`,
			`Quando o Codex pedir para entrares, escolhe "Authenticate". Entra no ${app}, dá nome à ligação e escolhe o que pode ver e fazer.`,
			`No ${app}, abre as Definições, Assistentes e tokens, e cria um token de acesso.`,
			`Junta isto ao ficheiro ~/.codex/config.toml e põe o teu token na variável de ambiente ${variable}:`
		]);
	});
});

describe("Perplexity's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('adds a remote connector from Plugins, then signs in from its card', () => {
		expect(connectionGuide('perplexity', context).notice).toBe(
			'In an organisation, an administrator must first turn on "Allow members to add custom connectors".'
		);
		expect(steps('perplexity')).toEqual([
			'In Perplexity, open "Plugins" in the sidebar, then choose "Add custom" and "Add MCP connector".',
			`Choose "Remote", name it ${app} and paste the link above. In "Advanced", choose "OAuth" under "Authentication".`,
			'Tick the acknowledgement box and press "Add". Then select the new connector\'s card to sign in.',
			SIGN_IN_EN
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		expect(connectionGuide('perplexity', context).notice).toBe(
			'Numa organização, um administrador tem de ligar primeiro "Allow members to add custom connectors".'
		);
		expect(steps('perplexity')).toEqual([
			'No Perplexity, abre "Plugins" na barra lateral e escolhe "Add custom" e depois "Add MCP connector".',
			`Escolhe "Remote", dá-lhe o nome ${app} e cola o link acima. Em "Advanced", escolhe "OAuth" em "Authentication".`,
			'Marca a caixa de confirmação e carrega em "Add". Depois, carrega no cartão do conector novo para entrares.',
			SIGN_IN_PT
		]);
	});
});

describe("Le Chat's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	/** Le Chat refuses spaces and special characters in the connector's name. */
	const plain = app.toLowerCase().replace(/[^a-z0-9]+/g, '');

	it('adds a custom MCP connector, with a name of letters and digits only', () => {
		expect(plain).toMatch(/^[a-z0-9]+$/);
		expect(connectionGuide('le-chat', context).notice).toBe(
			"In Le Chat, only an administrator can add connectors. On a Free, Pro or Student account, the account's owner is the administrator."
		);
		expect(steps('le-chat')).toEqual([
			'In Le Chat, open "Connectors" in the side panel and press "+ Add Connector".',
			`Open the "Custom MCP Connector" tab, name it ${plain}, with no spaces, and paste the link above as the server URL.`,
			'Press "Connect". Le Chat detects how to sign in by itself.',
			SIGN_IN_EN
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		expect(connectionGuide('le-chat', context).notice).toBe(
			'No Le Chat, só um administrador pode juntar conectores. Numa conta Free, Pro ou Student, o dono da conta é o administrador.'
		);
		expect(steps('le-chat')).toEqual([
			'No Le Chat, abre "Connectors" no painel lateral e carrega em "+ Add Connector".',
			`Abre o separador "Custom MCP Connector", dá-lhe o nome ${plain}, sem espaços, e cola o link acima como endereço do servidor.`,
			'Carrega em "Connect". O Le Chat deteta sozinho como entrar.',
			SIGN_IN_PT
		]);
	});
});
