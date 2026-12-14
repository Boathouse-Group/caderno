<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ScopeChoice } from '#lib/notes/shared-folder.ts';
	import ScopeFields from './ScopeFields.svelte';

	const day = (n: number) => new Date(Date.UTC(2026, 10, n));

	const FOLDERS: ScopeChoice[] = [
		{ id: 'f1', path: 'Projetos', notes: 12, lastUsed: day(20), kind: null },
		{ id: 'f2', path: 'Projetos/Restaurante', notes: 8, lastUsed: day(28), kind: null },
		{
			id: 'f3',
			path: 'Projetos/Restaurante/Fornecedores',
			notes: 3,
			lastUsed: day(27),
			kind: null
		},
		{ id: 'f4', path: 'Receitas', notes: 40, lastUsed: day(25), kind: null },
		{ id: 'f5', path: 'Pessoal', notes: 5, lastUsed: null, kind: null },
		{ id: 'f6', path: 'Viagens', notes: 2, lastUsed: day(2), kind: null },
		{ id: 'f7', path: 'Leituras', notes: 9, lastUsed: day(10), kind: null }
	];

	type Args = {
		access: 'read' | 'write';
		folders: 'all' | 'some';
		folderIds: string[];
		folderList: ScopeChoice[];
		folderError?: boolean;
	};

	const { Story } = preview.meta({
		component: ScopeFields,
		args: { access: 'read', folders: 'all', folderIds: [], folderList: FOLDERS }
	});
</script>

<!-- In a form, as on the consent page: the folder list shows once "Only some folders" is chosen. -->
{#snippet inForm(args: Args)}
	<form class="flex max-w-4xl flex-col gap-8" onsubmit={(event) => event.preventDefault()}>
		<ScopeFields {...args} />
	</form>
{/snippet}

<Story name="Read, every folder" template={inForm} />
<Story
	name="Write, some folders"
	args={{ access: 'write', folders: 'some', folderIds: ['f2'] }}
	template={inForm}
	play={async ({ canvas, userEvent }) => {
		// Without a search, the five folders changed last, and the chosen ones.
		await expect(canvas.getByTestId('folder-search-status')).toHaveTextContent(
			m.connect_folders_recent()
		);
		await userEvent.type(canvas.getByTestId('folder-search'), 'forn');
		await expect(
			canvas.getByRole('checkbox', { name: 'Projetos/Restaurante/Fornecedores' })
		).toBeVisible();
		await expect(canvas.queryByRole('checkbox', { name: 'Receitas' })).toBeNull();
	}}
/>
<Story
	name="No match"
	args={{ folders: 'some' }}
	template={inForm}
	play={async ({ canvas, userEvent }) => {
		await userEvent.type(canvas.getByTestId('folder-search'), 'xyz');
		await expect(canvas.getByTestId('folder-search-status')).toHaveTextContent(
			m.connect_folders_no_match({ q: 'xyz' })
		);
	}}
/>
<Story name="No folder chosen" args={{ folders: 'some', folderError: true }} template={inForm} />
<Story name="Empty notebook" args={{ folderList: [] }} template={inForm} />
<Story
	name="Long folder names"
	args={{
		folders: 'some',
		folderList: [
			{
				id: 'l1',
				path: 'Projetos/Restaurante/Fornecedores e contactos de quem nos entrega o peixe às terças',
				notes: 128,
				lastUsed: day(28),
				kind: null
			}
		]
	}}
	template={inForm}
/>
<!-- A folder of the person's and one shared with them can have the same name: the icon tells. -->
<Story
	name="Shared folders"
	args={{
		folders: 'some',
		folderList: [
			{ id: 'o', path: 'Obra', notes: 3, lastUsed: day(20), kind: null },
			{ id: 's', path: '@Obra', notes: 8, lastUsed: day(21), kind: 'share' },
			{ id: 'p', path: 'Projetos/Horta', notes: 2, lastUsed: day(22), kind: 'share' },
			{ id: 't', path: '@Equipa', notes: 40, lastUsed: day(23), kind: 'team' }
		]
	}}
	template={inForm}
	play={async ({ canvas, canvasElement, userEvent }) => {
		for (const name of [
			'Obra',
			`${m.notes_shared_note()} Obra`,
			`${m.notes_shared_note()} Projetos/Horta`,
			`${m.team_space_icon()} Equipa`
		]) {
			await expect(canvas.getByRole('checkbox', { name })).toBeVisible();
		}
		await expect(canvasElement).not.toHaveTextContent('@');
		// The name as the assistant writes it finds the folder too.
		await userEvent.type(canvas.getByTestId('folder-search'), '@obra');
		await expect(
			canvas.getByRole('checkbox', { name: `${m.notes_shared_note()} Obra` })
		).toBeVisible();
		await expect(canvas.queryByRole('checkbox', { name: 'Obra' })).toBeNull();
	}}
/>
<Story name="English" args={{ folders: 'some' }} template={inForm} globals={{ locale: 'en' }} />
