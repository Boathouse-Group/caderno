import { expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../../layout.css';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

// The page runs outside the app: no navigation, no page state, and a fixed brand.
vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidateAll: vi.fn(),
	replaceState: vi.fn()
}));
vi.mock('$app/state', () => ({
	page: { state: {}, status: 200, form: null, url: new URL('http://localhost/') },
	navigating: { to: null },
	updated: { current: false }
}));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));

/** A folder's page with these notes, as its load sends it to someone who may only read it. */
async function show(
	path: string,
	notes: string[],
	builtIn: string[] = [],
	form: PageProps['form'] = null,
	more: Partial<PageData> = {}
) {
	const data = {
		path,
		shared: null,
		own: null,
		canShare: false,
		share: {
			form: {
				id: 'share',
				valid: false,
				posted: false,
				errors: {},
				data: { folderId: '', email: '', access: 'read' }
			}
		},
		newSkill: null,
		skills: builtIn.length
			? { builtIn: builtIn.map((name) => ({ name, description: 'When.' })), copies: {} }
			: null,
		shareInPage: false,
		canCreate: false,
		canChange: false,
		canPlace: false,
		heldShares: [],
		targets: [],
		moveParents: [],
		moveWarnings: {},
		moveInPage: false,
		subfolders: [],
		notes: notes.map((note) => ({ path: note, updatedAt: new Date('2026-12-01T10:00:00Z') })),
		...more
	} as unknown as PageData;
	await render(Page, { data, form, params: { path } });
	return [...document.querySelectorAll('[data-testid="folder-contents"] a')].map((link) => {
		const icon = link.querySelector('svg')!;
		expect([...icon.classList]).toEqual(expect.arrayContaining(['size-6', 'text-navy']));
		return [link.getAttribute('data-testid'), icon.getAttribute('aria-label') ?? 'note'];
	});
}

it('shows the skill icon for the notes and the built-in skills of a Skills folder', async () => {
	expect(await show('Skills', ['Skills/tom.md'], ['note-conventions'])).toEqual([
		['note-link', 'Skill'],
		['built-in-skill-link', 'Skill']
	]);
});

it('shows the skill icon in the Skills folder of another folder', async () => {
	expect(await show('Projetos/Skills', ['Projetos/Skills/Regras.md'])).toEqual([
		['note-link', 'Skill']
	]);
});

it.each(['Projetos', 'Skills/Antigas'])('keeps the note icon in %s', async (folder) => {
	expect(await show(folder, [`${folder}/Cartas.md`])).toEqual([['note-link', 'note']]);
});

it('says why a folder that holds a shared folder does not become private', async () => {
	await show('Obra', [], [], { markError: { code: 'private_share' } });
	expect(document.querySelector('[data-testid="mark-refused"]')?.textContent?.trim()).toBe(
		'A shared folder cannot go inside a private folder. Stop sharing it first.'
	);
});

const share = (path: string) => ({ kind: 'share' as const, ownerName: 'Ana', root: path });

/** The page of a folder other people shared, that the person can put in their own folders. */
const showPlaceable = (form: PageProps['form'] = null, moveInPage = false) =>
	show('@Obra', [], [], form, {
		shared: { ...share('@Obra'), access: 'write' },
		canPlace: true,
		moveInPage,
		moveParents: ['', 'Diário', 'Fixa', 'Projetos'],
		moveWarnings: {
			'': {},
			Diário: { entersPrivate: true },
			Fixa: { leavesPrivate: true, entersProtected: true },
			Projetos: { leavesProtected: true }
		}
	} as unknown as Partial<PageData>);

it('opens a dialog that only changes the place of a folder shared with the person', async () => {
	await showPlaceable();
	expect(document.querySelector('[data-testid="folder-delete"]')).toBeNull();
	await page.getByRole('link', { name: 'Move', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Move this shared folder' });
	await expect.element(dialog).toBeVisible();
	await expect
		.element(dialog)
		.toHaveAccessibleDescription(
			'Only its place in your notebook changes. Links to it in your notes change too.'
		);
	expect(dialog.element().querySelector('input[name="name"]')).toBeNull();
	const place = dialog.getByRole('combobox');
	await expect.element(place).toHaveFocus();
	await expect.element(place).toHaveTextContent('Top of the notebook');

	const warnings = () =>
		[...dialog.element().querySelectorAll('[data-testid^="move-warning"]')].map((alert) =>
			alert.textContent?.trim()
		);
	expect(warnings()).toEqual([]);
	for (const [choice, texts] of [
		['Diário', ['This folder goes into a private folder: your assistants will no longer see it.']],
		[
			'Fixa',
			[
				'This folder leaves a private folder: your assistants will see it.',
				'This folder goes into a protected folder: your assistants will only be able to read it.'
			]
		],
		[
			'Projetos',
			['This folder leaves a protected folder: your assistants will be able to change it.']
		]
	] as const) {
		await place.click();
		await page.getByRole('option', { name: choice, exact: true }).click();
		await expect.poll(warnings).toEqual(texts);
	}
});

it('says a refused place in the words of a shared folder', async () => {
	const refused = { error: { code: 'exists' }, move: { name: 'Obra', parent: 'Projetos' } };
	await showPlaceable(refused as never, true);
	await expect
		.element(page.getByText('That folder already has something with this name.', { exact: false }))
		.toBeVisible();
});

const placed = (path: string) => ({ path, shared: share(path) });

it.each([
	[
		'only a share',
		[],
		[placed('Casa/Obra')],
		['Obra'],
		/^The folder "Casa" has no notes of yours\. The folder "Obra", shared with you, is kept and goes back to the top of your notebook\.$/
	],
	[
		'two shares',
		[],
		[placed('Casa/Horta'), placed('Casa/Obra')],
		['Horta', 'Obra'],
		/no notes of yours\. The folders "Horta" and "Obra", shared with you, are kept and go back/
	],
	[
		'notes too',
		['Casa/a.md'],
		[placed('Casa/Obra')],
		['Obra'],
		/^Every note in "Casa", .* from there\. The folder "Obra", shared with you, is kept/
	],
	[
		'a share further down',
		[],
		[{ path: 'Casa/Sala' }],
		['Obra'],
		/^Every note in "Casa", .* from there\. The folder "Obra", shared with you, is kept/
	],
	['nothing', [], [], [], /^The folder "Casa" is empty\.$/],
	['no share', ['Casa/a.md'], [], [], /^Every note in "Casa", .* from there\.$/]
])(
	'says what a delete does to a folder with %s',
	async (_, notes, subfolders, heldShares, text) => {
		await show('Casa', notes, [], null, {
			canCreate: true,
			canChange: true,
			subfolders,
			heldShares
		} as unknown as Partial<PageData>);
		await page.getByTestId('folder-delete').click();
		const dialog = page.getByRole('alertdialog');
		await expect.element(dialog).toBeVisible();
		await expect.element(dialog).toHaveAccessibleDescription(text);
	}
);
