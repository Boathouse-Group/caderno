<script module lang="ts">
	import { expect, within } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { buildTree, type TreeFolder } from '#lib/notes/tree.ts';
	import NoteTree from './NoteTree.svelte';

	const team = { kind: 'team', ownerName: 'Equipa', root: '@Equipa' } as const;
	const share = (root: string) => ({ kind: 'share', ownerName: 'Ana Reis', root }) as const;

	/** A folder of the person's with the name of one shared with them, and a share in a folder. */
	const shared = buildTree(
		[
			{ path: 'Obra', isPrivate: false },
			{ path: '@Obra', isPrivate: false, shared: share('@Obra') },
			{ path: '@Equipa', isPrivate: false, shared: team },
			{ path: '@Equipa/Skills', isPrivate: false, shared: team },
			{ path: 'Projetos', isPrivate: false },
			{ path: 'Projetos/Horta', isPrivate: false, shared: share('Projetos/Horta') },
			{ path: 'Projetos/Horta/Rega', isPrivate: false, shared: share('Projetos/Horta') }
		],
		[
			{ path: 'Obra/Plano.md' },
			{ path: '@Obra/Plano da Ana.md' },
			{ path: 'Projetos/Horta/Rega/Verão.md' }
		]
	);

	const notebook = buildTree(
		[
			{ path: 'Projetos', isPrivate: false },
			{ path: 'Projetos/Restaurante', isPrivate: false },
			{ path: 'Projetos/Restaurante/Fornecedores', isPrivate: false },
			{ path: 'Projetos/Restaurante/Skills', isPrivate: false },
			{ path: 'Pessoal', isPrivate: true },
			{ path: 'Receitas', isPrivate: false },
			{ path: '@Equipa', isPrivate: false, shared: team },
			{ path: '@Equipa/Skills', isPrivate: false, shared: team }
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

	const mixed = buildTree(
		[{ path: 'Pessoal', isPrivate: true }],
		[
			{ path: 'Agenda.md' },
			{ path: 'Projetos/Ideias.md' },
			{ path: 'Projetos/Restaurante/Ementa.md' },
			{ path: 'Projetos/Restaurante/Fornecedores/Peixe.md' },
			{ path: 'Projetos/Restaurante/Localização.md' },
			{ path: 'Projetos/Tarefas.md' },
			{ path: 'Plano da semana.md' },
			{ path: 'Zona.md' }
		],
		['note-conventions'],
		{ folderPosition: 'mixed' }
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

	const DEEP = Array.from(
		{ length: 7 },
		(_, i) => `Nível ${i + 1} de uma árvore de pastas com nomes muito compridos`
	);
	const DEEP_NOTE = `${DEEP.join('/')}/Ata da reunião com os fornecedores de equipamento de cozinha.md`;
	const deep = buildTree(
		[],
		[
			{ path: DEEP_NOTE },
			{ path: `${DEEP.join('/')}/Skills/Uma skill com um nome também comprido.md` },
			{ path: 'Curta.md' }
		]
	);

	/** The element that cuts a name, found by the name. */
	const nameOf = (canvasElement: HTMLElement, name: string) =>
		[...canvasElement.querySelectorAll<HTMLElement>('.truncate')].find((el) =>
			el.textContent?.trim().startsWith(name)
		)!;

	const isCut = (el: HTMLElement) => el.scrollWidth > el.clientWidth;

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
<!-- A shared folder and the team space have the joined nodes, at the top or inside a folder. -->
<Story
	name="Shared folders"
	args={{ root: shared, folder: 'Projetos/Horta/Rega' }}
	template={sidebar}
	play={async ({ canvas, canvasElement }) => {
		await expect(canvasElement).not.toHaveTextContent('@');
		const marks = [...canvasElement.querySelectorAll('[data-testid="shared-folder-icon"]')];
		await expect(
			marks.map((mark) => [
				mark.getAttribute('aria-label'),
				mark.closest('summary')!.querySelector('.truncate')!.textContent
			])
		).toEqual([
			[m.team_space_icon(), 'Equipa'],
			[m.notes_shared_note(), 'Obra'],
			[m.notes_shared_note(), 'Horta']
		]);
		for (const mark of marks) {
			await expect(mark).toHaveAttribute('role', 'img');
			await expect(mark).toHaveClass('size-4', 'text-navy');
		}
		// The two folders with one name open different pages, and each link says which.
		const own = canvas.getByRole('link', { name: m.notes_open_folder({ name: 'Obra' }) });
		const other = canvas.getByRole('link', {
			name: m.notes_open_folder({
				name: m.folder_label_share({ folder: 'Obra', owner: 'Ana Reis' })
			})
		});
		await expect(own).toHaveAttribute('href', expect.stringMatching(/\/folder\/Obra$/));
		await expect(other).toHaveAttribute('href', expect.stringMatching(/\/folder\/(@|%40)Obra$/));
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
<!-- Folders among the notes, at every level. The page has the order of the screen. -->
<Story
	name="Folders mixed with notes"
	args={{ root: mixed, current: 'Projetos/Restaurante/Localização.md' }}
	template={sidebar}
	play={async ({ canvasElement }) => {
		const rows = [...canvasElement.querySelectorAll<HTMLElement>('summary, li > a:not([title])')];
		const shown = rows.filter((row) => row.checkVisibility());
		await expect(shown.map((row) => row.querySelector('.truncate')!.textContent)).toEqual([
			'Agenda',
			'Pessoal',
			'Plano da semana',
			'Projetos',
			'Ideias',
			'Restaurante',
			'Ementa',
			'Fornecedores',
			'Localização',
			'Tarefas',
			'Skills',
			'Zona'
		]);
		const tops = shown.map((row) => row.getBoundingClientRect().top);
		await expect(tops).toEqual(tops.toSorted((a, b) => a - b));
	}}
/>
<!-- A built-in skill is not a note: it opens its own page, and the tree marks it as built in. -->
<Story name="Current built-in skill" args={{ skill: 'note-conventions' }} template={sidebar} />
<Story name="Empty" args={{ root: buildTree([], []) }} template={sidebar} />
<Story name="Long text" args={{ root: long, current: LONG_NOTE }} template={sidebar} />
<!-- The indent stops after four levels, and a cut name shows in full on hover. -->
<Story
	name="Deep tree with long names"
	args={{ root: deep, current: DEEP_NOTE }}
	template={sidebar}
	play={async ({ canvas, canvasElement, userEvent }) => {
		const left = (name: string) =>
			nameOf(canvasElement, name).closest('summary, a')!.getBoundingClientRect().left;
		const steps = DEEP.slice(1).map((name, i) => left(name) - left(DEEP[i]));
		// Four equal small steps, then none.
		await expect(steps[0]).toBeGreaterThan(8);
		await expect(steps[0]).toBeLessThan(20);
		await expect(steps).toEqual([steps[0], steps[0], steps[0], steps[0], 0, 0]);

		// The nested lists still give screen readers every level.
		const noteLink = canvas.getByRole('link', { current: 'page' });
		let lists = 0;
		for (let ul = noteLink.closest('ul'); ul; ul = ul.parentElement!.closest('ul')) lists++;
		await expect(lists).toBe(DEEP.length + 1);

		// Nothing in the HTML until the pointer reaches a name that is cut.
		await expect(canvasElement.querySelectorAll('.truncate[title]')).toHaveLength(0);
		for (const full of [
			DEEP[0],
			DEEP[6],
			'Ata da reunião com os fornecedores de equipamento de cozinha'
		]) {
			const name = nameOf(canvasElement, full);
			await expect(isCut(name)).toBe(true);
			await userEvent.hover(name);
			await expect(name).toHaveAttribute('title', full);
		}
		const short = nameOf(canvasElement, 'Curta');
		await expect(isCut(short)).toBe(false);
		await userEvent.hover(short);
		await expect(short).not.toHaveAttribute('title');

		// What a screen reader reads of a name that is cut: all of it.
		await expect(noteLink).toHaveAccessibleName(
			'Ata da reunião com os fornecedores de equipamento de cozinha'
		);
	}}
/>
<!-- A skill's full name on hover, without what only screen readers read. -->
<Story
	name="Long skill names"
	args={{
		root: buildTree(
			[],
			[{ path: 'Skills/A minha skill com um nome bastante comprido.md' }],
			['a-built-in-skill-with-a-very-long-name']
		),
		skill: 'a-built-in-skill-with-a-very-long-name'
	}}
	template={sidebar}
	play={async ({ canvas, canvasElement, userEvent }) => {
		for (const full of [
			'A minha skill com um nome bastante comprido',
			'a-built-in-skill-with-a-very-long-name'
		]) {
			const name = nameOf(canvasElement, full);
			await expect(isCut(name)).toBe(true);
			await userEvent.hover(name);
			await expect(name).toHaveAttribute('title', full);
		}
		const builtIn = canvas.getByRole('link', { current: 'page' });
		await expect(builtIn).toHaveAccessibleName(
			expect.stringContaining('Skill a-built-in-skill-with-a-very-long-name')
		);
		await expect(builtIn).toHaveAccessibleName(expect.stringContaining(m.skills_built_in()));
	}}
/>
<Story name="English" template={sidebar} globals={{ locale: 'en' }} />
