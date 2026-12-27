import { expect, test, type Page } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/**
 * Editing a note looks like reading it (decision 0170): every word stands where the reader has
 * it, and the part the cursor is in shows its markdown.
 */

const PATH = 'Casa/Obras.md';
const PLAN = 'Casa/Plano.md';

const NOTE = `---
tags: [casa]
description: Obras da casa
---

# Obras na cozinha

Primeiro **fechado** com o *amigo*, ver [[Plano]] e [[Nada|coisa nenhuma]]. Custa ==muito== e fica em [o site](https://example.org), com \`código\` e ~~riscado~~. #obras

Um parágrafo **comprido** com muitas *palavras* e [[Plano|ligações]] pelo meio, para as linhas **mudarem** de sítio em *larguras* diferentes: \`uma\`, ==duas==, **três**, *quatro*, [[Plano|cinco]], \`seis\`, ==sete==, **oito**, *nove*, [[Plano|dez]], \`onze\`, ==doze==, **treze**, *catorze*, [[Plano|quinze]] e **acabou** o parágrafo *aqui*.

## Por fazer

- [x] Pedir orçamento
- [ ] Escolher azulejos
	- [ ] Ver amostras
- Ponto simples
  - Ponto dentro
- Epsilon com texto comprido que passa para a linha seguinte quando a janela é estreita, e serve para ver o recuo dela

1. Numerado
   1. Numerado dentro
2. Numerado depois
10. Numerado fora da conta

- Solto primeiro

- Solto segundo

### Título três

Depois do três.

#### Título quatro

Depois do quatro.

---

> [!warning] Atenção
> Cortar o gás **antes**.

> [!note]- Dobrado
> Escondido.

> Citação simples
> em duas linhas
>
> e outro parágrafo.

| Opção | Preço |
| --- | ---: |
| Pedra | 1000 |
| Madeira | 1200 |

\`\`\`js
const pedra = 1;
\`\`\`

    linha recuada

Colada à lista:
- Zeta colado
- Eta colado

Fórmula $a^2$ e nota[^1] e <kbd>Ctrl</kbd>.

$$
\\int_0^1 x\\,dx
$$

![[Plano]]

- Lista com código

  \`\`\`js
  let dentro = 2;
  \`\`\`

- Lista acabada

# Grande a meio

Último parágrafo.

[^1]: Rodapé da nota.
`;

/** Where each piece of text on the page of the note is: its first letter and its last one. */
function places(page: Page) {
	return page.evaluate(() => {
		const found: Record<string, number[]> = {};
		const article = document.querySelector('article');
		if (!article) return found;
		const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const text = walker.currentNode.nodeValue ?? '';
			const words = text.trim();
			// Neither formulas, whose text is there twice, nor what only one of the two has.
			if (
				words.length < 3 ||
				walker.currentNode.parentElement?.closest('math, svg, button, .sr-only')
			)
				continue;
			const letter = (at: number) => {
				const range = document.createRange();
				range.setStart(walker.currentNode, at);
				range.setEnd(walker.currentNode, at + 1);
				const box = range.getClientRects()[0] ?? new DOMRect();
				return [box.left, box.top + scrollY, box.width, box.height];
			};
			const start = text.indexOf(words);
			const place = [...letter(start), ...letter(start + words.length - 1)];
			if (place[2] >= 1) found[words] ??= place;
		}
		return found;
	});
}

/** The words that are more than 1 px from where they were, or not there. */
function movedIn(read: Record<string, number[]>, edited: Record<string, number[]>) {
	return Object.entries(read)
		.filter(([words, place]) => {
			const now = edited[words];
			return !now || place.some((value, i) => Math.abs(value - now[i]) > 1);
		})
		.map(([words, place]) => ({ words, place, now: edited[words] }));
}

for (const [name, viewport] of [
	['a computer', { width: 1280, height: 3600 }],
	['a phone', { width: 390, height: 3600 }],
	['a narrow phone', { width: 344, height: 3600 }]
] as const) {
	test(`a note is edited as it is read, on ${name}`, async ({ page, baseURL }) => {
		await signIn(page, `edit-${viewport.width}-${Date.now()}@example.test`);
		const token = await createTokenInUi(page, 'Editor');
		const client = await connectWithToken(new URL('/mcp', baseURL), token);
		for (const [path, content] of [
			[PLAN, '# Plano\n\nTexto do plano.\n'],
			[PATH, NOTE]
		]) {
			await client.callTool({ name: 'write_note', arguments: { path, content } });
		}
		await client.close();
		await page.setViewportSize(viewport);
		await page.goto(`/notes/${PATH}`, { waitUntil: 'networkidle' });
		const text = page.locator('.cm-content');

		await test.step('every word stays where it was', async () => {
			await expect(page.getByTestId('note-content').locator('.note-embed')).toBeVisible();
			const read = await places(page);
			await page.getByTestId('note-edit').click();
			await expect(text).toBeFocused();
			await expect(text.locator('.note-embed')).toBeVisible();
			await expect(text.locator('table')).toBeVisible();
			await expect(text.locator('math').first()).toBeVisible();

			await expect(async () => {
				const edited = await places(page);
				expect(movedIn(read, edited)).toEqual([]);
			}).toPass({ timeout: 8_000 });
			expect(Object.keys(read).length).toBeGreaterThan(50);
		});

		await test.step('a click shows the markdown of what it is on', async () => {
			await text.getByText('fechado').click();
			await expect(text.getByText('**fechado**')).toBeVisible();
			await text.getByText('Por fazer').click();
			await expect(text.getByText('## Por fazer')).toBeVisible();
			await expect(text.getByText('**fechado**')).toHaveCount(0);
			await text.getByText('Madeira').click();
			await expect(text.getByText('| Madeira | 1200 |')).toBeVisible();
			await page.getByTestId('edit-properties').click();
			await expect(text.getByText('tags: [casa]')).toBeVisible();
		});

		await test.step('what is written is saved as markdown', async () => {
			await text.getByRole('checkbox').nth(1).click();
			await text.getByText('Último parágrafo.').click();
			await page.keyboard.press('End');
			await page.keyboard.type(' Mais **isto**.');
			await page.locator('form[action="?/save"] button[type="submit"]').click();
			const saved = page.getByTestId('note-content');
			await expect(saved.locator('strong', { hasText: 'isto' })).toBeVisible();
			await expect(saved.getByRole('checkbox', { checked: true })).toHaveCount(2);

			const reader = await connectWithToken(new URL('/mcp', baseURL), token);
			const result = await reader.callTool({ name: 'read_note', arguments: { path: PATH } });
			await reader.close();
			const [{ text: saidBy }] = result.content as { text: string }[];
			// All of the rest is as it was written.
			expect(saidBy).toContain(
				NOTE.replace('- [ ] Escolher', '- [x] Escolher')
					.replace('Último parágrafo.', 'Último parágrafo. Mais **isto**.')
					.trim()
			);
		});
	});
}

/** Lists with blank lines in some places, which the reader gives more space. */
const LISTS = [
	'- Aaa1\n- Bbb1\n\n- Ccc1\n\nFim11',
	'- Aaa2\n  - Dentro2\n- Bbb2\n\n- Ccc2\n\nFim22',
	'- Aaa3\n\n  - Dentro3\n  - Outro3\n\n- Bbb3\n\nFim33',
	'- Aaa4\n  - Dentro4\n\n  - Outro4\n- Bbb4\n\nFim44',
	'- Aaa5\n\n  Parag5\n- Bbb5\n\nFim55',
	'- Aaa6\n  - Dentro6\n\n    Parag6\n- Bbb6\n\nFim66',
	'1. Aaa7\n2. Bbb7\n\n3. Ccc7\n\nFim77',
	'- [ ] Aaa8\n- [ ] Bbb8\n  - [ ] Dentro8\n\n- [ ] Ccc8\n\nFim88',
	'> - Aaa9\n> - Bbb9\n>\n> - Ccc9\n\nFim99',
	'- Aaa0\n  - Dentro0\n    - Fundo0\n\n    - Fundo00\n  - Volta0\n\nFim00',
	'> - Aqa\n> - Bqa\n>\n>   Pqa\n> - Cqa\n\nFimq',
	'> [!note] Tit\n> - Aca\n>   - Dca\n> - Bca\n>\n> Pca\n\nFimc',
	'- Ada\n\n\n- Bda\n\n\n  Pda\n\nFimd',
	'> - Aea\n>   - Bea\n>\n>   - Cea\n> - Dea\n\nFime',
	'- Afa\n\n  Pfa um **forte** e texto comprido que passa para a linha seguinte porque tem muitas palavras e a janela nunca chega para todas elas\n  segunda linha\n\n  - Dfa\n\n  Qfa\n- Bfa\n\nFimf',
	'* Aga\n* Bga\n\n+ Outra lista\n+ Cga\n\nFimg',
	'- - Umm\n  - Dois\n\nFimm'
];

/** Blocks whose first or last space goes with what is beside them. */
const BLOCKS = [
	'Um xNx',
	'- Um xNx\n- Dois xNx',
	'- Um xNx\n\n- Dois xNx',
	'- [ ] Um xNx\n- [ ] Dois xNx',
	'> Um xNx\n> Dois xNx',
	'> - Um xNx\n> - Dois xNx',
	'> - Um xNx\n>\n> - Dois xNx',
	'> [!note] Título xNx\n> Um xNx',
	'> [!note]- Dobrado xNx\n> Um xNx',
	'```\ncódigo xNx\n```',
	'| a xNx | b |\n| - | - |\n| c xNx | d |',
	'<div>Um xNx</div>',
	'- Um xNx\n\n  ```\n  código xNx\n  ```\n\n- Dois xNx',
	'- Um xNx\n  ```\n  código xNx\n  ```',
	'- Um xNx\n\n  ```\n  código xNx\n  ```',
	'> Um xNx\n>\n> ```\n> código xNx\n> ```',
	'> > Um xNx',
	'##### Título xNx\n\n##### Outro xNx',
	'![alt xNx](https://example.org/a.png)',
	`\`\`\`\n${'código xNx '.repeat(20)}\n\`\`\``,
	`    ${'código xNx '.repeat(20)}`,
	'$$a_{N}+b$$',
	'Um xNx<br>quebra xNx'
];

test('blocks of every shape stay where they were, in a note outside any folder', async ({
	page,
	baseURL
}) => {
	await signIn(page, `edit-lists-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Editor');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	const marked = (n: number) => BLOCKS[n].replaceAll('xNx', `x${n}x`);
	const after = (lead: string) =>
		BLOCKS.map((_, n) => `${lead.replace('N', `${n}`)}\n\n${marked(n)}\n\nDepois ${n}`).join(
			'\n\n'
		);
	const last = '\n\nFim de tudo\n';
	await page.setViewportSize({ width: 1280, height: 6000 });
	for (const [name, content] of [
		['Listas', `# Listas\n\n${LISTS.join('\n\n')}${last}`],
		['Depois de títulos', `# Outro nome\n\n${after('### Parte N')}${last}`],
		['Depois de linhas', `# Outro nome\n\n${after('Texto N\n\n---')}${last}`],
		// Neither the title nor the line that opens the front matter is in the text.
		['Sem título', `---\ntags: [casa]\n---\n\n${marked(2)}${last}`],
		['Citada', `# Citada\n\n${marked(4)}${last}`]
	]) {
		await test.step(name, async () => {
			const path = `${name}.md`;
			await client.callTool({ name: 'write_note', arguments: { path, content } });
			await page.goto(`/notes/${encodeURIComponent(path)}`, { waitUntil: 'networkidle' });
			await expect(page.getByTestId('note-content').getByText('Fim de tudo')).toBeVisible();
			const read = await places(page);
			await page.getByTestId('note-edit').click();
			await expect(page.locator('.cm-content')).toBeFocused();
			await expect(async () => {
				expect(movedIn(read, await places(page))).toEqual([]);
			}).toPass({ timeout: 8_000 });
			expect(read['Fim de tudo']).toBeDefined();
		});
	}
	await client.close();
});

test('Edit keeps the scroll and the open properties, and a new text its title', async ({
	page,
	baseURL
}) => {
	await signIn(page, `edit-swap-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Editor');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	const write = (content: string) =>
		client.callTool({ name: 'write_note', arguments: { path: PLAN, content } });
	const long = Array.from({ length: 40 }, (_, n) => `Parágrafo ${n}`).join('\n\n');
	await write(`---\nestado: aberto\n---\n\n# Plano\n\n${long}\n`);
	await page.goto(`/notes/${PLAN}`, { waitUntil: 'networkidle' });
	await page.getByTestId('note-properties').locator('summary').click();
	await page.evaluate(() => scrollTo(0, 400));
	const read = await places(page);
	// A click would scroll to the button first.
	await page.getByTestId('note-edit').dispatchEvent('click');
	await expect(page.locator('.cm-content')).toBeFocused();
	await expect(page.getByTestId('note-properties')).toHaveAttribute('open');
	expect(await page.evaluate(() => scrollY)).toBe(400);
	expect(
		movedIn({ text: read['Parágrafo 3'] }, { text: (await places(page))['Parágrafo 3'] })
	).toEqual([]);

	// Keys after a click on the date go nowhere, and the editor says so: it has lost the focus.
	await page.getByText(/Version 1/).click();
	await expect(page.locator('.cm-content')).not.toBeFocused();

	// Another text took the place of this one, and its first line is not the title.
	await write('Sem título aqui\n\nFim\n');
	await page.locator('.cm-content').getByText('Parágrafo 1', { exact: true }).click();
	await page.keyboard.type('x');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.getByRole('button', { name: 'Reload' }).click();
	await expect(page.locator('.cm-content')).toContainText('Sem título aqui');
	await expect(page.getByTestId('note-title')).toBeVisible();
	await expect(page.getByTestId('note-title')).not.toHaveClass(/sr-only/);

	// And the other way: the title is in the text, and not over it too.
	await write('# a_b_c\n\nFim\n');
	await page.locator('.cm-content').getByText('Fim', { exact: true }).click();
	await page.keyboard.type('x');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.getByRole('button', { name: 'Reload' }).click();
	await expect(page.locator('.cm-note-title')).toHaveText('a_b_c');
	await expect(page.getByTestId('note-title')).toHaveClass(/sr-only/);
	await expect(page.locator('.cm-content')).toBeFocused();
	await client.close();
});

test('a title with marks in it is the title of the page, in both modes', async ({
	page,
	baseURL
}) => {
	await signIn(page, `edit-titles-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Editor');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	for (const [n, [written, shown]] of [
		['notas_do_projeto', 'notas_do_projeto'],
		['5 * 3 * 2', '5 * 3 * 2'],
		['[Ligação](https://example.org) e fim', 'Ligação e fim'],
		['A &amp; B', 'A & B'],
		['Escapa \\*isto\\*', 'Escapa *isto*'],
		['Plano da **casa** e `código`', 'Plano da casa e código'],
		['Nota[^1]', 'Nota'],
		['Tag #obra', 'Tag #obra']
	].entries()) {
		await test.step(written, async () => {
			const content = `# ${written}\n\nTexto da nota\n\n[^1]: Uma nota.\n`;
			await client.callTool({ name: 'write_note', arguments: { path: `T${n}.md`, content } });
			await page.goto(`/notes/T${n}.md`, { waitUntil: 'networkidle' });
			await expect(page.getByTestId('note-title')).toHaveText(shown);
			await expect(page.getByTestId('note-content').getByText('Texto da nota')).toBeVisible();
			const { 'Texto da nota': read } = await places(page);
			await page.getByTestId('note-edit').click();
			await expect(page.locator('.cm-content')).toBeFocused();
			await expect(page.locator('.cm-note-title')).toHaveText(shown);
			await expect(async () => {
				const { 'Texto da nota': edited } = await places(page);
				expect(movedIn({ text: read }, { text: edited })).toEqual([]);
			}).toPass({ timeout: 8_000 });
		});
	}
	await client.close();
});

test('an editor that does not load leaves the note as it was, and says so', async ({
	page,
	baseURL
}) => {
	await signIn(page, `edit-load-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Editor');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	await client.callTool({
		name: 'write_note',
		arguments: { path: PLAN, content: '# Plano\n\nTexto.\n' }
	});
	await client.close();
	await page.goto(`/notes/${PLAN}`, { waitUntil: 'networkidle' });

	let release = () => {};
	const held = new Promise<void>((done) => (release = done));
	const editor = /\/(?:editor\/preview|chunks\/)/;
	await page.route(editor, async (route) => {
		await held;
		await route.abort();
	});
	await page.getByTestId('note-edit').click();
	await expect(page.getByTestId('note-edit')).toHaveAttribute('aria-busy', 'true');
	await expect(page.getByTestId('note-content')).toBeVisible();
	release();
	await expect(page.getByTestId('editor-failed')).toBeVisible();
	await expect(page.getByTestId('note-content')).toBeVisible();

	await page.unroute(editor);
	await page.getByTestId('editor-failed').getByRole('button').click();
	await page.waitForLoadState('networkidle');
	await page.getByTestId('note-edit').click();
	await expect(page.locator('.cm-content')).toBeFocused();

	await test.step('a text that is all deleted keeps the rest of the page', async () => {
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.press('Delete');
		await expect(page.locator('.cm-content').getByText(/Version 1/)).toBeVisible();
	});
});
