<script module lang="ts">
	import { expect, waitFor } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { renderNote } from '#lib/markdown/render.ts';
	import { rendererWords } from '#lib/markdown/words.ts';
	import NoteHtml from './NoteHtml.svelte';

	/** The HTML as the server sends it: the same renderer, in the browser. */
	const html = (markdown: string) =>
		renderNote(markdown, {
			resolveLink: (target) => (target === 'Orçamento' ? '#orcamento' : null),
			words: rendererWords()
		});

	const NOTE = `## Decisões

A cozinha fica no rés-do-chão. Ver também [[Orçamento]] e [[Fornecedores]].

- Renda até ao fim do mês
- Licença pedida à câmara

1. Pedir três orçamentos
2. Escolher o fornecedor

- [x] Visitar o espaço
- [ ] Assinar o contrato

> O espaço da Graça tem mais luz, mas menos lugares.

| Local | Lugares | Renda |
| ----- | ------- | ----- |
| Graça | 40 | alta |
| Arroios | 55 | média |

\`\`\`sh
pnpm dev
\`\`\`
`;

	const DIAGRAM = `## Escolha do local

\`\`\`mermaid
flowchart LR
  A[Graça] --> C{Decisão}
  B[Arroios] --> C
  C --> D[Contrato]
\`\`\`
`;

	/** Obsidian's syntax as the reader shows it (decision 0131). */
	const OBSIDIAN = `## Notas do Obsidian

> [!tip] Uma dica com **negrito**
> O corpo da dica, com [[Orçamento]].

> [!warning]- Dobrável, fechada
> Só aparece ao abrir.

> [!question]+ Dobrável, aberta
> > [!todo]
> > Uma dentro da outra.

> Uma citação simples.

Texto ==realçado== e uma #etiqueta, com uma nota^[Uma nota em linha.].
Uma linha nova sem linha em branco.

- [-] Cancelada
- [x] Feita

A área é $x^2$ e a razão $$\\frac{a}{b}$$. Custa $5 a $10.

\`\`\`ts
const total: number = 3; // três
\`\`\`

<details>
<summary>Mais</summary>
Texto escondido, com <kbd>Ctrl</kbd> e <u>sublinhado</u>.
</details>
`;

	const TABLE = `| Local | Lugares | Renda |
| ----- | ------- | ----- |
| Graça | 40 | alta |
`;

	const WIDE_TABLE = `| ${Array.from({ length: 14 }, (_, i) => `Coluna ${i + 1}`).join(' | ')} |
| ${Array.from({ length: 14 }, () => '---').join(' | ')} |
| ${Array.from({ length: 14 }, (_, i) => `valor ${i + 1}`).join(' | ')} |
`;

	const { Story } = preview.meta({
		component: NoteHtml,
		args: { html: html(NOTE) }
	});
</script>

<Story name="Note" />
<Story
	name="Mermaid diagram"
	args={{ html: html(DIAGRAM) }}
	play={async ({ canvasElement }) => {
		// Mermaid draws the diagram in the browser after the HTML is on the page.
		await waitFor(() => expect(canvasElement.querySelector('.mermaid-diagram svg')).toBeTruthy(), {
			timeout: 10_000
		});
	}}
/>
<Story
	name="Wide table"
	args={{ html: html(WIDE_TABLE), class: 'max-w-sm' }}
	play={async ({ canvasElement }) => {
		const box = canvasElement.querySelector('.table-scroll');
		await expect(box).toHaveAttribute('tabindex', '0');
	}}
/>
<Story
	name="Wide table in English"
	args={{ html: html(WIDE_TABLE), class: 'max-w-sm' }}
	globals={{ locale: 'en' }}
	play={async ({ canvas }) => {
		await expect(await canvas.findByText(m.notes_table_wide())).toBeVisible();
	}}
/>
<Story
	name="Table in a column that changes width"
	args={{ html: html(TABLE) }}
	play={async ({ canvasElement }) => {
		// A layout change inside a ResizeObserver callback makes the browser report a loop error.
		const view = canvasElement.ownerDocument.defaultView!;
		const errors: string[] = [];
		const listen = (event: ErrorEvent) => errors.push(event.message);
		const frame = () => new Promise((resolve) => view.requestAnimationFrame(resolve));
		const note = canvasElement.querySelector<HTMLElement>('.prose-note')!;
		const box = canvasElement.querySelector<HTMLElement>('.table-scroll')!;
		view.addEventListener('error', listen);
		try {
			for (const wide of [true, false, true, false]) {
				note.style.width = wide ? '6rem' : '30rem';
				await waitFor(() =>
					wide
						? expect(box).toHaveAttribute('tabindex', '0')
						: expect(box).not.toHaveAttribute('tabindex')
				);
				await expect(box.nextElementSibling).toHaveTextContent(m.notes_table_wide());
				if (wide) await expect(box.nextElementSibling).toBeVisible();
				else await expect(box.nextElementSibling).not.toBeVisible();
				await frame();
				await frame();
			}
		} finally {
			view.removeEventListener('error', listen);
		}
		await expect(errors).toEqual([]);
	}}
/>
<Story name="Obsidian syntax" args={{ html: html(OBSIDIAN) }} />
<Story name="Page" args={{ kind: 'page', html: html(NOTE) }} />
<Story name="Empty" args={{ html: '' }} />
