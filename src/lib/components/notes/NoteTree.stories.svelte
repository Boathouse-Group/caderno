<script module lang="ts">
	import { expect, within } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { buildTree, type TreeFolder } from '#lib/notes/tree.ts';
	import NoteTree from './NoteTree.svelte';

	const notebook = buildTree(
		[
			{ path: 'Projetos', isPrivate: false },
			{ path: 'Projetos/Restaurante', isPrivate: false },
			{ path: 'Projetos/Restaurante/Fornecedores', isPrivate: false },
			{ path: 'Projetos/Restaurante/Skills', isPrivate: false },
			{ path: 'Pessoal', isPrivate: true },
			{ path: 'Receitas', isPrivate: false },
			{ path: '@Equipa', isPrivate: false },
			{ path: '@Equipa/Skills', isPrivate: false }
		],
		[
			{ path: 'Plano da semana.md' },
			{ path: 'Projetos/Ideias.md' },
			{ path: 'Projetos/Restaurante/Localização.md' },
			{ path: 'Projetos/Restaurante/Orçamento.md' },
			{ path: 'Projetos/Restaurante/Fornecedores/Peixe.md' },
			{ path: 'Pessoal/Saúde.md' },
			{ path: 'Receitas/Arroz de pato.md' },
			{ path: 'Projetos/Restaurante/Skills/Orçamentos.md' },
			{ path: '@Equipa/Skills/Revisão.md' },
			{ path: 'Skills/tom.md' }
		],
		['note-conventions', 'using-the-notebook']
	);

	const LONG_FOLDER = 'Uma pasta com um nome muito comprido que não cabe na barra lateral';
	const LONG_NOTE = `${LONG_FOLDER}/Notas de uma reunião muito longa sobre o orçamento do próximo ano.md`;
	const long = buildTree([{ path: LONG_FOLDER, isPrivate: true }], [{ path: LONG_NOTE }]);

	const skills = buildTree(
		[],
		[
			{ path: 'Projetos/Ideias.md' },
			{ path: 'Projetos/Skills/Orçamentos.md' },
			{ path: 'Skills/Antigas/Cartas.md' },
			{ path: 'Skills/tom.md' }
		],
		['note-conventions']
	);

	/** The icon of a row, and what a screen reader hears of it. */
	async function expectIcon(link: HTMLElement, skill: boolean) {
		const icon = link.querySelector('svg');
		await expect(icon).toHaveClass('size-4', 'text-ink-muted');
		await expect(within(link).queryAllByRole('img', { name: 'Skill' })).toHaveLength(skill ? 1 : 0);
		if (!skill) await expect(icon).toHaveAttribute('aria-hidden', 'true');
	}

	const { Story } = preview.meta({ component: NoteTree, args: { root: notebook } });
</script>

<!-- In the sidebar's width and type, as the notebook view shows it. -->
{#snippet sidebar(args: { root: TreeFolder; current?: string; skill?: string; folder?: string })}
	<nav aria-label={m.notes_sidebar_label()} class="w-72 text-note">
		<NoteTree {...args} />
	</nav>
{/snippet}

<Story name="Closed" template={sidebar} />
<Story
	name="Current note"
	args={{ current: 'Projetos/Restaurante/Orçamento.md' }}
	template={sidebar}
/>
<Story name="Current folder" args={{ folder: 'Projetos/Restaurante' }} template={sidebar} />
<!-- Every skills folder, at the top, inside a folder and in the team space, has the puzzle piece. -->
<Story
	name="Skills folders"
	args={{ current: 'Projetos/Restaurante/Skills/Orçamentos.md', folder: '@Equipa/Skills' }}
	template={sidebar}
	play={async ({ canvas }) => {
		await expectIcon(canvas.getByRole('link', { name: 'Skill Orçamentos' }), true);
		await expectIcon(canvas.getByRole('link', { name: 'Skill Revisão' }), true);
	}}
/>
<!-- Every skill has the puzzle piece, built in or not. A note deeper in a Skills folder is no skill. -->
<Story
	name="Skills"
	args={{
		root: skills,
		current: 'Projetos/Skills/Orçamentos.md',
		folder: 'Skills/Antigas'
	}}
	template={sidebar}
	play={async ({ canvas }) => {
		await expectIcon(canvas.getByRole('link', { name: 'Skill tom' }), true);
		await expectIcon(canvas.getByRole('link', { name: 'Skill Orçamentos' }), true);
		const builtIn = canvas.getByRole('link', { name: /^Skill note-conventions/ });
		await expectIcon(builtIn, true);
		await expect(builtIn).toHaveTextContent(`note-conventions, ${m.skills_built_in()}`);
		await expectIcon(canvas.getByRole('link', { name: 'Ideias' }), false);
		await expectIcon(canvas.getByRole('link', { name: 'Cartas' }), false);
	}}
/>
<!-- A built-in skill is not a note: it opens its own page, and the tree marks it as built in. -->
<Story name="Current built-in skill" args={{ skill: 'note-conventions' }} template={sidebar} />
<Story name="Empty" args={{ root: buildTree([], []) }} template={sidebar} />
<Story name="Long text" args={{ root: long, current: LONG_NOTE }} template={sidebar} />
<Story name="English" template={sidebar} globals={{ locale: 'en' }} />
