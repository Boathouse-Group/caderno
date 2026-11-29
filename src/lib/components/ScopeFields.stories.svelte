<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ScopeFields from './ScopeFields.svelte';

	const day = (n: number) => new Date(Date.UTC(2026, 10, n));

	const FOLDERS = [
		{ id: 'f1', path: 'Projetos', notes: 12, lastUsed: day(20) },
		{ id: 'f2', path: 'Projetos/Restaurante', notes: 8, lastUsed: day(28) },
		{ id: 'f3', path: 'Projetos/Restaurante/Fornecedores', notes: 3, lastUsed: day(27) },
		{ id: 'f4', path: 'Receitas', notes: 40, lastUsed: day(25) },
		{ id: 'f5', path: 'Pessoal', notes: 5, lastUsed: null },
		{ id: 'f6', path: 'Viagens', notes: 2, lastUsed: day(2) },
		{ id: 'f7', path: 'Leituras', notes: 9, lastUsed: day(10) }
	];

	type Args = {
		access: 'read' | 'write';
		folders: 'all' | 'some';
		folderIds: string[];
		folderList: typeof FOLDERS;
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
				lastUsed: day(28)
			}
		]
	}}
	template={inForm}
/>
<Story name="English" args={{ folders: 'some' }} template={inForm} globals={{ locale: 'en' }} />
