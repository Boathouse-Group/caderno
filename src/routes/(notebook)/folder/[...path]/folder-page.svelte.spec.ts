import { expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { invalidateAll } from '$app/navigation';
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

/** What each post of a form gets back, and the warnings that each one confirmed. */
const server = vi.hoisted((): { answer: unknown; posted: unknown[] } => ({
	answer: null,
	posted: []
}));
vi.mock('$app/forms', async (original) => ({
	...(await original<typeof import('$app/forms')>()),
	enhance: (form: HTMLFormElement, submit?: () => (event: { result: unknown }) => unknown) => {
		form.addEventListener('submit', (event) => {
			event.preventDefault();
			server.posted.push(new FormData(form).get('confirm'));
			void submit?.()({ result: server.answer });
		});
	}
}));

/** The data of a folder's page with these notes, for someone who may only read it. */
const pageData = (
	path: string,
	notes: string[],
	builtIn: string[] = [],
	more: Partial<PageData> = {}
) =>
	({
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
		noPlace: null,
		heldShares: [],
		hasNotes: notes.length > 0,
		targets: [],
		moveParents: [],
		moveWarnings: {},
		moveConfirm: {},
		deleteConfirm: '',
		moveInPage: false,
		deleteInPage: false,
		subfolders: [],
		notes: notes.map((note) => ({ path: note, updatedAt: new Date('2026-12-01T10:00:00Z') })),
		...more
	}) as unknown as PageData;

/** Shows that page and gives its rows, each with the name of its icon. */
async function show(
	path: string,
	notes: string[],
	builtIn: string[] = [],
	form: PageProps['form'] = null,
	more: Partial<PageData> = {}
) {
	const data = pageData(path, notes, builtIn, more);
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
			'Only its place in your notebook changes. Links to it in your notes keep working.'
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

it('shows the warnings of now in the open dialog when they changed since the page loaded', async () => {
	const data = (moveWarnings: unknown, moveConfirm = {}) =>
		pageData('@Obra', [], [], {
			moveConfirm,
			shared: { ...share('@Obra'), access: 'write' },
			canPlace: true,
			moveParents: ['', 'Projetos'],
			moveWarnings
		} as unknown as Partial<PageData>);
	const params = { path: '@Obra' };
	const { rerender } = await render(Page, { data: data({}), form: null, params });
	// `Projetos` became protected and a connection got it, so the server asks for the confirmation.
	const now = { entersProtected: true, seenBy: ['Claude'] };
	const confirm = 'the-warnings-of-now';
	vi.mocked(invalidateAll).mockImplementationOnce(async () => {
		await rerender({ data: data({ Projetos: now }, { Projetos: confirm }), form: null, params });
	});
	server.posted = [];
	server.answer = {
		type: 'failure',
		status: 409,
		data: { confirm, move: { name: 'Obra', parent: 'Projetos' } }
	};
	await page.getByRole('link', { name: 'Move', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Move this shared folder' });
	await dialog.getByRole('combobox').click();
	await page.getByRole('option', { name: 'Projetos', exact: true }).click();
	const warnings = () =>
		[...dialog.element().querySelectorAll('[data-testid^="move-warning"]')].map((alert) =>
			alert.textContent?.trim()
		);
	expect(warnings()).toEqual([]);
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect
		.poll(warnings)
		.toEqual([
			'This folder goes into a protected folder: your assistants will only be able to read it.',
			'This folder goes into a folder that the connection "Claude" sees: the connection will see it too.'
		]);
	// The choice stays, and the next save confirms what the dialog shows.
	await expect.element(dialog.getByRole('combobox')).toHaveTextContent('Projetos');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect.poll(() => server.posted).toEqual(['', confirm]);
});

it.each([
	['no_folder', /Create a folder of your own first, then choose "Move" again\.$/],
	['named_skills', /so this shared folder cannot go into another folder\./]
])('opens a dialog that says why the folder cannot move: %s', async (noPlace, text) => {
	await show('@Obra', [], [], null, {
		shared: { ...share('@Obra'), access: 'write' },
		noPlace
	} as unknown as Partial<PageData>);
	await page.getByRole('link', { name: 'Move', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Move this shared folder' });
	await expect.element(dialog).toHaveAccessibleDescription(text);
	expect(dialog.element().querySelector('form')).toBeNull();
	await dialog.getByRole('button', { name: 'Close' }).click();
	await expect.element(dialog).not.toBeInTheDocument();
});

const placed = (path: string) => ({ path, shared: share(path) });

it('says in the delete dialog what each shared folder in it gets', async () => {
	await show('Casa', [], [], null, {
		canCreate: true,
		canChange: true,
		subfolders: [placed('Casa/Horta'), placed('Casa/Jogos'), placed('Casa/Obra')],
		heldShares: [
			{ name: 'Horta', warnings: { leavesPrivate: true, leavesProtected: true } },
			{ name: 'Jogos', warnings: { seenBy: [], lostBy: [] } },
			{ name: 'Obra', warnings: { leavesPrivate: false, lostBy: ['Agenda', 'Claude'] } }
		]
	} as unknown as Partial<PageData>);
	await page.getByTestId('folder-delete').click();
	const dialog = page.getByRole('alertdialog');
	await expect.element(dialog).toBeVisible();
	const said = [...dialog.element().querySelectorAll('[data-testid="delete-warning"]')].map(
		(alert) => [...alert.querySelectorAll('p')].map((line) => line.textContent?.trim())
	);
	expect(said).toEqual([
		[
			'Horta',
			'This folder leaves a private folder: your assistants will see it.',
			'This folder leaves a protected folder: your assistants will be able to change it.'
		],
		[
			'Obra',
			'This folder leaves a folder that the connections "Agenda" and "Claude" see: they will no longer see it.'
		]
	]);
	// They are in the description, so a screen reader says them as the dialog opens.
	await expect
		.element(dialog)
		.toHaveAccessibleDescription(/notes of yours\. .*Horta.*will see it\..*no longer see it\.$/);
});

it('shows in the open delete dialog a share that came after the page, and the next delete confirms it', async () => {
	const data = (held: unknown[], deleteConfirm = '') =>
		pageData('Casa', [], [], {
			deleteConfirm,
			canCreate: true,
			canChange: true,
			subfolders: held.length ? [placed('Casa/Obra')] : [],
			heldShares: held
		} as unknown as Partial<PageData>);
	const params = { path: 'Casa' };
	const { rerender } = await render(Page, { data: data([]), form: null, params });
	const held = [{ name: 'Obra', warnings: { leavesPrivate: true } }];
	const confirm = 'the-warnings-of-now';
	vi.mocked(invalidateAll).mockImplementationOnce(async () => {
		await rerender({ data: data(held, confirm), form: null, params });
	});
	server.posted = [];
	server.answer = { type: 'failure', status: 409, data: { confirm, deleting: true } };
	await page.getByTestId('folder-delete').click();
	const dialog = page.getByRole('alertdialog');
	await expect.element(dialog).toHaveAccessibleDescription('The folder "Casa" is empty.');
	const submit = dialog.getByRole('button', { name: 'Delete folder' });
	await submit.click();
	await expect
		.element(dialog)
		.toHaveAccessibleDescription(
			/"Obra", shared with you, is kept.*Obra.*leaves a private folder: your assistants will see it\.$/
		);
	await expect.element(dialog.getByRole('alert')).not.toBeInTheDocument();
	await submit.click();
	await expect.poll(() => server.posted).toEqual(['', confirm]);
});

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
		/^The folder "Casa" has no notes of yours\. The folder "Obra", shared with you, is kept/
	],
	[
		'a share and notes further down',
		[],
		[{ path: 'Casa/Sala' }],
		['Obra'],
		/^Every note in "Casa", .* from there\. The folder "Obra", shared with you, is kept/,
		true
	],
	['nothing', [], [], [], /^The folder "Casa" is empty\.$/],
	['no share', ['Casa/a.md'], [], [], /^Every note in "Casa", .* from there\.$/]
])(
	'says what a delete does to a folder with %s',
	async (_, notes, subfolders, heldShares, text, hasNotes = notes.length > 0) => {
		await show('Casa', notes, [], null, {
			canCreate: true,
			canChange: true,
			subfolders,
			hasNotes,
			heldShares: heldShares.map((name) => ({ name, warnings: {} }))
		} as unknown as Partial<PageData>);
		await page.getByTestId('folder-delete').click();
		const dialog = page.getByRole('alertdialog');
		await expect.element(dialog).toBeVisible();
		await expect.element(dialog).toHaveAccessibleDescription(text);
	}
);
