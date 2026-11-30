<script module lang="ts">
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
/>
<!-- A built-in skill is not a note: it opens its own page, and the tree marks it as built in. -->
<Story name="Current built-in skill" args={{ skill: 'note-conventions' }} template={sidebar} />
<Story name="Empty" args={{ root: buildTree([], []) }} template={sidebar} />
<Story name="Long text" args={{ root: long, current: LONG_NOTE }} template={sidebar} />
<Story name="English" template={sidebar} globals={{ locale: 'en' }} />
