import { beforeEach, describe, expect, it } from 'vitest';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { GUIDE_CLIENTS, isGuideClient, renamedGuide, type GuideClient } from './clients.ts';
import {
	connectionGuide,
	GUIDE_CHECKED,
	guideLinkLabel,
	guideName,
	guideServerName
} from './guides.ts';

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

/** The token entry of an editor whose Copilot documentation shows only a header. */
const copilotEditorsConfig = JSON.stringify(
	{
		servers: {
			[id]: { url: MCP_URL, requestInit: { headers: { Authorization: 'Bearer <token>' } } }
		}
	},
	null,
	2
);

const cloudSecret = `COPILOT_MCP_${id.toUpperCase().replaceAll('-', '_')}_AUTH`;
const copilotCloudConfig = JSON.stringify(
	{
		mcpServers: {
			[id]: {
				type: 'http',
				url: MCP_URL,
				headers: { Authorization: `$${cloudSecret}` },
				tools: ['*']
			}
		}
	},
	null,
	2
);

describe("GitHub Copilot's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('has a section per surface, after the policy notice', () => {
		const guide = connectionGuide('github-copilot', context);
		expect(guide.name).toBe('GitHub Copilot');
		expect(guide.title).toBe(`Connect GitHub Copilot to ${app}`);
		expect(guide.notice).toBe(
			'With Copilot Business or Copilot Enterprise, an administrator of your organisation must first turn on the "MCP servers in Copilot" policy.'
		);
		expect(guide.sections.map((s) => s.title)).toEqual([
			'VS Code',
			'Copilot CLI',
			'Visual Studio',
			'JetBrains, Xcode and Eclipse',
			'Copilot cloud agent on GitHub.com'
		]);
		expect(guide.sections.map((s) => s.command ?? null)).toEqual([
			null,
			`copilot mcp add --transport http ${id} ${MCP_URL}`,
			null,
			copilotEditorsConfig,
			copilotCloudConfig
		]);
		expect(guide.sections[1].intro).toBeUndefined();
		expect(guide.sections[3].intro).toBe(
			"For these editors, GitHub's documentation shows a token in a header and does not describe an OAuth sign-in. Connect them with a token."
		);
		expect(guide.sections[3].steps[0].create).toBe('token');
		expect(guide.sections[4].intro).toBe(
			"GitHub's documentation says that the Copilot cloud agent does not support remote MCP servers that sign in with OAuth today. Connect it with a token, in the repository's settings."
		);
		expect(guide.sections[4].steps[0].create).toBe('token');
		expect(steps('github-copilot')).toEqual([
			'In VS Code, with GitHub Copilot, open the "Command Palette" (Ctrl+Shift+P, or Cmd+Shift+P on a Mac) and run "MCP: Add Server".',
			`Choose "HTTP (HTTP or Server-Sent Events)", paste the link above and give it the ID ${id}.`,
			'Choose "Global", then "Copilot Global", and accept the request to trust the server.',
			SIGN_IN_EN,
			'In a terminal, run this command:',
			`Then, in a Copilot CLI session, run /mcp auth ${id} to sign in.`,
			SIGN_IN_EN,
			'Instead of the command, you can add the server inside a session: run /mcp add, choose "HTTP" as the server type and paste the link above as the URL.',
			'In Visual Studio 17.14 or later, open "View", then "GitHub Copilot Chat", and choose "Agent" mode. Select the tools icon, then the plus icon.',
			`Add a custom MCP server ("Add custom MCP server" in Visual Studio 2026, the "Add MCP server" dialog in 17.14): give it the server ID ${id}, choose HTTP as the type, paste the link above as the URL and save.`,
			'In the file mcp.json, select "Authentication Required" or "Manage Authentication" in the CodeLens above the server.',
			SIGN_IN_EN,
			`In ${app}, open Settings, Assistants and tokens, and create an access token.`,
			'Open the editor\'s file mcp.json. In JetBrains IDEs: the Copilot icon, "Open Chat" in Agent mode, then "Add MCP Tools". In Xcode: the extension\'s "Settings", the "MCP" tab, then "Edit Config". In Eclipse: the Copilot icon, "Open Chat", the "Configure Tools..." icon, then "Server Configurations".',
			'Add this server, with your token in place of <token>, and save:',
			`In ${app}, open Settings, Assistants and tokens, and create an access token.`,
			`In the repository on GitHub.com, open "Settings", then "Secrets and variables", then "Agents", and add a secret named ${cloudSecret}. Its value is the word Bearer, a space and your token.`,
			'In the repository\'s "Settings", open "Copilot", then "MCP servers", and add this to "MCP configuration":',
			'Press "Save MCP configuration". With "tools": ["*"] the agent can use every tool; GitHub recommends listing only the tools it needs.'
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		const guide = connectionGuide('github-copilot', context);
		expect(guide.title).toBe(`Ligar o GitHub Copilot ao ${app}`);
		expect(guide.notice).toBe(
			'Com o Copilot Business ou o Copilot Enterprise, um administrador da tua organização tem de ligar primeiro a política "MCP servers in Copilot".'
		);
		expect(guide.sections.map((s) => s.title)).toEqual([
			'VS Code',
			'Copilot CLI',
			'Visual Studio',
			'JetBrains, Xcode e Eclipse',
			'Copilot cloud agent no GitHub.com'
		]);
		expect(guide.sections[4].intro).toBe(
			'A documentação do GitHub diz que o Copilot cloud agent ainda não aceita servidores MCP remotos que entram com OAuth. Liga-o com um token, nas definições do repositório.'
		);
		expect(steps('github-copilot')).toEqual([
			'No VS Code, com o GitHub Copilot, abre a "Command Palette" (Ctrl+Shift+P, ou Cmd+Shift+P num Mac) e corre "MCP: Add Server".',
			`Escolhe "HTTP (HTTP or Server-Sent Events)", cola o link acima e dá-lhe o ID ${id}.`,
			'Escolhe "Global", depois "Copilot Global", e aceita o pedido para confiares no servidor.',
			SIGN_IN_PT,
			'Num terminal, corre este comando:',
			`Depois, numa sessão do Copilot CLI, corre /mcp auth ${id} para entrares.`,
			SIGN_IN_PT,
			'Em vez do comando, podes juntar o servidor dentro de uma sessão: corre /mcp add, escolhe "HTTP" como tipo de servidor e cola o link acima como URL.',
			'No Visual Studio 17.14 ou mais recente, abre "View", depois "GitHub Copilot Chat", e escolhe o modo "Agent". Carrega no ícone das ferramentas e depois no ícone de mais.',
			`Junta um servidor MCP próprio ("Add custom MCP server" no Visual Studio 2026, a janela "Add MCP server" no 17.14): dá-lhe o ID de servidor ${id}, escolhe HTTP como tipo, cola o link acima como URL e guarda.`,
			'No ficheiro mcp.json, carrega em "Authentication Required" ou "Manage Authentication" no CodeLens por cima do servidor.',
			SIGN_IN_PT,
			`No ${app}, abre as Definições, Assistentes e tokens, e cria um token de acesso.`,
			'Abre o ficheiro mcp.json do editor. Nos IDEs da JetBrains: o ícone do Copilot, "Open Chat" no modo Agent e depois "Add MCP Tools". No Xcode: as "Settings" da extensão, o separador "MCP" e depois "Edit Config". No Eclipse: o ícone do Copilot, "Open Chat", o ícone "Configure Tools..." e depois "Server Configurations".',
			'Junta este servidor, com o teu token no lugar de <token>, e guarda:',
			`No ${app}, abre as Definições, Assistentes e tokens, e cria um token de acesso.`,
			`No repositório no GitHub.com, abre "Settings", depois "Secrets and variables", depois "Agents", e junta um secret com o nome ${cloudSecret}. O valor é a palavra Bearer, um espaço e o teu token.`,
			'Nas "Settings" do repositório, abre "Copilot", depois "MCP servers", e junta isto em "MCP configuration":',
			'Carrega em "Save MCP configuration". Com "tools": ["*"] o agente pode usar todas as ferramentas; o GitHub recomenda indicar só as ferramentas de que precisa.'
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

describe("Mistral Vibe's guide", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	/** Vibe Work refuses spaces and special characters in the connector's name. */
	const plain = app.toLowerCase().replace(/[^a-z0-9]+/g, '');

	it('has Vibe Work, with a name of letters and digits only, and Vibe Code', () => {
		expect(plain).toMatch(/^[a-z0-9]+$/);
		const guide = connectionGuide('mistral-vibe', context);
		expect(guide.name).toBe('Mistral Vibe');
		expect(guide.title).toBe(`Connect Mistral Vibe to ${app}`);
		// The old name, once, so a search for it finds the guide.
		expect(guide.intro).toBe(
			'Mistral Vibe, formerly Le Chat, connects in Vibe Work, in the browser, and in Vibe Code, in the terminal or in VS Code. It takes about a minute, and you choose what it can see and do.'
		);
		expect(guide.notice).toBe(
			"In Vibe Work, only an administrator can add connectors. On a Free, Pro or Student plan, the account's owner is the administrator."
		);
		expect(guide.sections.map((s) => s.title)).toEqual(['Vibe Work', 'Vibe Code']);
		expect(guide.sections.map((s) => s.intro)).toEqual([
			"Do this on the web: Mistral's documentation describes adding connectors only in Vibe Work on the web.",
			"Vibe Code's command-line tool and its VS Code extension share one configuration. Add the server once in the terminal, and the extension has it too."
		]);
		expect(guide.sections[1].command).toBe(`vibe mcp add ${id} --url ${MCP_URL}`);
		expect(steps('mistral-vibe')).toEqual([
			'In Vibe Work, open the "Connectors" page and press "+ Add Connector".',
			`Open the "Custom MCP Connector" tab, name it ${plain}, with no spaces, and paste the link above as the "Server URL".`,
			'Press "Connect". Vibe detects how to sign in by itself.',
			SIGN_IN_EN,
			'In a terminal, run this command:',
			`Vibe opens your browser: sign in to ${app}, name the connection and choose what it can see and do.`,
			`If you skipped the sign-in, run /mcp login ${id} in a Vibe session, in the terminal or in the VS Code extension.`
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		const guide = connectionGuide('mistral-vibe', context);
		expect(guide.intro).toBe(
			'O Mistral Vibe, que se chamava Le Chat, liga-se no Vibe Work, no browser, e no Vibe Code, no terminal ou no VS Code. Demora cerca de um minuto, e tu escolhes o que pode ver e fazer.'
		);
		expect(guide.notice).toBe(
			'No Vibe Work, só um administrador pode juntar conectores. Num plano Free, Pro ou Student, o dono da conta é o administrador.'
		);
		expect(steps('mistral-vibe')).toEqual([
			'No Vibe Work, abre a página "Connectors" e carrega em "+ Add Connector".',
			`Abre o separador "Custom MCP Connector", dá-lhe o nome ${plain}, sem espaços, e cola o link acima em "Server URL".`,
			'Carrega em "Connect". O Vibe deteta sozinho como entrar.',
			SIGN_IN_PT,
			'Num terminal, corre este comando:',
			`O Vibe abre o browser: entra no ${app}, dá nome à ligação e escolhe o que pode ver e fazer.`,
			`Se saltaste a entrada, corre /mcp login ${id} numa sessão do Vibe, no terminal ou na extensão do VS Code.`
		]);
	});
});

describe('the guide for terminal coding agents', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('starts with any agent and a token, then gives each agent its file and sign-in', () => {
		const guide = connectionGuide('terminal-agents', context);
		expect(guide.name).toBe('Terminal coding agents');
		expect(guide.title).toBe(`Connect terminal coding agents to ${app}`);
		expect(guide.description).toBe(
			`How to connect terminal coding agents, such as OpenCode, Oh My Pi, Pi and Hermes Agent, to ${app}, step by step.`
		);
		expect(guide.notice).toBeUndefined();
		expect(guide.sections.map((s) => s.title)).toEqual([
			'Any agent',
			'Or with a token',
			'OpenCode',
			'Oh My Pi (omp)',
			'Pi',
			'Hermes Agent',
			'herdr and other agent multiplexers'
		]);
		expect(guide.sections.map((s) => s.command ?? null)).toEqual([
			null,
			'Authorization: Bearer <token>',
			JSON.stringify({ mcp: { servers: { [id]: { type: 'remote', url: MCP_URL } } } }, null, 2),
			JSON.stringify({ mcpServers: { [id]: { type: 'http', url: MCP_URL } } }, null, 2),
			JSON.stringify({ mcpServers: { [id]: { url: MCP_URL } } }, null, 2),
			`mcp_servers:\n  ${id}:\n    url: "${MCP_URL}"\n    auth: oauth`,
			null
		]);
		expect(guide.sections[1].steps[0].create).toBe('token');
		expect(guide.sections.map((s) => s.intro ?? null)).toEqual([
			`Any agent that accepts remote MCP servers connects this way. An agent that can start only local servers cannot reach ${app} by itself.`,
			'When the agent cannot sign in with OAuth but accepts a header or an API key for a remote server.',
			'This is the configuration of OpenCode V2. OpenCode V1 puts the server directly under "mcp", without "servers", and V2 still reads that shape.',
			'You can also run /mcp add in omp for a guided setup. Its documentation does not say whether the sign-in works without a client registered beforehand. If it fails, use a token in "headers", as above.',
			'Pi has MCP built in since version 0.99.0.',
			null,
			`herdr runs other agents in its terminals and has no MCP configuration of its own. Connect ${app} in each agent's own configuration, with that agent's guide.`
		]);
		expect(steps('terminal-agents')).toEqual([
			'In the agent\'s MCP configuration, add a remote server with the link above. If it asks for a transport, choose Streamable HTTP, which some agents call "http" or "remote".',
			'Keep the authentication on OAuth, or leave it empty. The agent finds how to sign in by itself and opens your browser.',
			SIGN_IN_EN,
			`In ${app}, open Settings, Assistants and tokens, and create an access token.`,
			'Send it in this header, with your token in place of <token>:',
			'Add this to the file opencode.json in your project, or to ~/.config/opencode/opencode.json for every project:',
			`Then run opencode mcp auth ${id} to sign in.`,
			SIGN_IN_EN,
			'Add this server to the file ~/.omp/agent/mcp.json, or to .omp/mcp.json in a project:',
			`In omp, run /mcp reauth ${id} to sign in.`,
			SIGN_IN_EN,
			'Add this server to the file ~/.pi/agent/mcp.json, or to .pi/mcp.json in a project:',
			`Then run pi mcp login ${id} to sign in.`,
			SIGN_IN_EN,
			'Add this to the file ~/.hermes/config.yaml:',
			`Then run hermes mcp login ${id} in a terminal to sign in: Hermes opens your browser, or prints the address to open. Restart Hermes, or run /reload mcp in a session, to load the server.`,
			SIGN_IN_EN
		]);
	});

	it('says the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		const guide = connectionGuide('terminal-agents', context);
		expect(guide.name).toBe('Agentes de programação no terminal');
		expect(guide.title).toBe(`Ligar agentes de programação no terminal ao ${app}`);
		expect(guide.sections.map((s) => s.title)).toEqual([
			'Qualquer agente',
			'Ou com um token',
			'OpenCode',
			'Oh My Pi (omp)',
			'Pi',
			'Hermes Agent',
			'herdr e outros multiplexadores de agentes'
		]);
		expect(guide.sections[6].intro).toBe(
			`O herdr corre outros agentes nos seus terminais e não tem configuração MCP própria. Liga o ${app} na configuração de cada agente, com o guia desse agente.`
		);
		expect(steps('terminal-agents')).toEqual([
			'Na configuração MCP do agente, junta um servidor remoto com o link acima. Se pedir um transporte, escolhe Streamable HTTP, a que alguns agentes chamam "http" ou "remote".',
			'Deixa a autenticação em OAuth, ou vazia. O agente descobre sozinho como entrar e abre o browser.',
			SIGN_IN_PT,
			`No ${app}, abre as Definições, Assistentes e tokens, e cria um token de acesso.`,
			'Envia-o neste cabeçalho, com o teu token no lugar de <token>:',
			'Junta isto ao ficheiro opencode.json do teu projeto, ou a ~/.config/opencode/opencode.json para todos os projetos:',
			`Depois, corre opencode mcp auth ${id} para entrares.`,
			SIGN_IN_PT,
			'Junta este servidor ao ficheiro ~/.omp/agent/mcp.json, ou a .omp/mcp.json num projeto:',
			`No omp, corre /mcp reauth ${id} para entrares.`,
			SIGN_IN_PT,
			'Junta este servidor ao ficheiro ~/.pi/agent/mcp.json, ou a .pi/mcp.json num projeto:',
			`Depois, corre pi mcp login ${id} para entrares.`,
			SIGN_IN_PT,
			'Junta isto ao ficheiro ~/.hermes/config.yaml:',
			`Depois corre hermes mcp login ${id} num terminal para entrares: o Hermes abre o browser ou mostra o endereço a abrir. Reinicia o Hermes, ou corre /reload mcp numa sessão, para carregar o servidor.`,
			SIGN_IN_PT
		]);
	});
});

describe('guide names, links and check dates', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('names each guide after its assistant, and links to it with that name', () => {
		expect(GUIDE_CLIENTS.map(guideName)).toEqual([
			'Claude',
			'ChatGPT',
			'Cursor',
			'Claude Code',
			'Gemini',
			'Antigravity',
			'GitHub Copilot',
			'Codex',
			'Perplexity',
			'Mistral Vibe',
			'Terminal coding agents',
			'Gemini Enterprise'
		]);
		expect(guideLinkLabel('mistral-vibe')).toBe('How to connect Mistral Vibe');
		expect(guideLinkLabel('terminal-agents')).toBe('How to connect terminal coding agents');
		overwriteGetLocale(() => 'pt-pt');
		expect(guideLinkLabel('github-copilot')).toBe('Como ligar o GitHub Copilot');
		expect(guideLinkLabel('terminal-agents')).toBe('Como ligar agentes de programação no terminal');
	});

	it('shows the day the steps were last checked, in the reader language', () => {
		for (const client of ['github-copilot', 'mistral-vibe', 'terminal-agents'] as const) {
			expect(GUIDE_CHECKED[client]).toBe('2026-12-01');
			expect(connectionGuide(client, context).checked).toBe(
				'Steps checked against the official documentation on December 1, 2026.'
			);
		}
		overwriteGetLocale(() => 'pt-pt');
		expect(connectionGuide('mistral-vibe', context).checked).toBe(
			'Passos verificados na documentação oficial a 1 de dezembro de 2026.'
		);
	});

	it('shows no date for a guide that has none', () => {
		expect(connectionGuide('claude', context).checked).toBeUndefined();
	});
});

describe('the old guide addresses', () => {
	it('lead to the guides that replaced them', () => {
		expect(renamedGuide('le-chat')).toBe('mistral-vibe');
		expect(renamedGuide('vscode')).toBe('github-copilot');
		expect(isGuideClient('le-chat')).toBe(false);
		expect(isGuideClient('vscode')).toBe(false);
	});

	it('lead nowhere for any other value', () => {
		for (const value of ['claude', 'unknown', 'constructor', 'toString', '']) {
			expect(renamedGuide(value)).toBeUndefined();
		}
	});
});
