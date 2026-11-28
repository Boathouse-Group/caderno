import { beforeEach, describe, expect, it } from 'vitest';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { connectionGuide } from './guides.ts';

const context = { connectorUrl: 'https://notes.example.com/mcp', oauth: null };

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
