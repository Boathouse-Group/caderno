import { describe, expect, it } from 'vitest';
import { FOLDER_POSITIONS, NOTE_ORDERS, type TreeOrder } from './order';
import { buildTree, folderOf, isFolder, type TreeFolder, type TreeNote } from './tree';

const foldersIn = (folder: TreeFolder) => folder.items.filter(isFolder);
const notesIn = (folder: TreeFolder) =>
	folder.items.filter((item): item is TreeNote => !isFolder(item));
const names = (folder: TreeFolder) => foldersIn(folder).map((f) => f.name);
const noteNames = (folder: TreeFolder) => notesIn(folder).map((n) => n.name);

describe('the folder of a note', () => {
	it('is the path above it, as it opens, the top level empty', () => {
		expect(folderOf('Casa/Obras.md')).toBe('Casa');
		expect(folderOf('@Viagem/Mala.md')).toBe('@Viagem');
		expect(folderOf('@Viagem/Dias/Lisboa.md')).toBe('@Viagem/Dias');
		expect(folderOf('Ideias.md')).toBe('');
	});
});

describe('the notes tree', () => {
	it('always has the root Skills folder, with the built-in skills among its notes', () => {
		const root = buildTree([], [], ['note-conventions', 'using-the-notebook']);
		expect(names(root)).toEqual(['Skills']);
		expect(foldersIn(root)[0].items).toEqual([
			{ path: 'Skills/note-conventions.md', name: 'note-conventions', builtIn: true },
			{ path: 'Skills/using-the-notebook.md', name: 'using-the-notebook', builtIn: true }
		]);
	});

	it("puts the person's skills and the built-in ones in one list, by name", () => {
		const root = buildTree(
			[
				{ path: 'Projetos', isPrivate: false },
				{ path: 'Skills', isPrivate: true }
			],
			[{ path: 'Skills/tom.md' }, { path: 'Skills/note-conventions.md' }, { path: 'Plano.md' }],
			['using-the-notebook']
		);
		expect(names(root)).toEqual(['Projetos', 'Skills']);
		const skills = foldersIn(root)[1];
		expect(skills.isPrivate).toBe(true);
		expect(notesIn(skills).map((n) => [n.name, n.builtIn ?? false])).toEqual([
			['note-conventions', false],
			['tom', false],
			['using-the-notebook', true]
		]);
	});

	it('leaves folder skills where they are', () => {
		const root = buildTree([], [{ path: 'Projetos/Skills/regras.md' }]);
		expect(names(root)).toEqual(['Projetos', 'Skills']);
		const [projects, skills] = foldersIn(root);
		expect(foldersIn(projects)[0].items).toEqual([
			{ path: 'Projetos/Skills/regras.md', name: 'regras' }
		]);
		expect(skills.items).toEqual([]);
	});
});

const folders = (...paths: string[]) => paths.map((path) => ({ path, isPrivate: false }));

describe('the tree by name', () => {
	const inOrder = (...sorted: string[]) => {
		// Whatever order the paths arrive in.
		for (const given of [sorted, [...sorted].reverse()]) {
			const root = buildTree(
				folders(...given),
				given.map((name) => ({ path: `${name}.md` }))
			);
			expect(names(root).filter((name) => name !== 'Skills')).toEqual(sorted);
			expect(noteNames(root)).toEqual(sorted);
		}
	};

	it('puts a letter with an accent beside its base letter', () => {
		inOrder('Agenda', 'Água', 'Azul', 'Ébano', 'Escola', 'Zeta');
	});

	it('sorts numbers by their value, in the middle of a name too', () => {
		inOrder('2 - Casa', '10 - Obras', 'Semana 9', 'Semana 10', 'Semana 100');
	});

	it('is the same for names that compare equal, whatever order they arrive in', () => {
		inOrder('02', '2');
	});

	it('is the default, and ignores the times', () => {
		const notes = [
			{ path: 'B.md', time: 2 },
			{ path: 'A.md', time: 1 }
		];
		expect(notesIn(buildTree([], notes))).toEqual([
			{ path: 'A.md', name: 'A' },
			{ path: 'B.md', name: 'B' }
		]);
	});
});

describe('the shared folders in the tree', () => {
	const at = (root: string, kind: 'share' | 'team' = 'share') => ({
		kind,
		ownerName: 'Ana',
		root
	});
	const row = (path: string, shared?: ReturnType<typeof at>) => ({
		path,
		isPrivate: false,
		shared
	});

	it('have their name without "@", in the order of the names', () => {
		const root = buildTree(
			[row('Zeta'), row('@Obra', at('@Obra')), row('@Equipa', at('@Equipa', 'team')), row('Casa')],
			[]
		);
		expect(names(root)).toEqual(['Casa', 'Equipa', 'Obra', 'Skills', 'Zeta']);
		expect(foldersIn(root).map((f) => f.path)).toContain('@Obra');
	});

	it('have a mark, and the folders inside them have none', () => {
		const root = buildTree(
			[
				row('Projetos'),
				row('Projetos/Obra', at('Projetos/Obra')),
				row('Projetos/Obra/Atas', at('Projetos/Obra'))
			],
			[{ path: 'Projetos/Obra/Atas/Maio.md' }]
		);
		const [projects] = foldersIn(root);
		const [obra] = foldersIn(projects);
		expect(projects.shared).toBeUndefined();
		expect(obra).toMatchObject({ name: 'Obra', shared: { kind: 'share', ownerName: 'Ana' } });
		expect(foldersIn(obra)[0].shared).toBeUndefined();
	});

	it('stay apart from a folder of the person with the same name', () => {
		for (const given of [
			[0, 1],
			[1, 0]
		]) {
			const both = [row('Obra'), row('@Obra', at('@Obra'))];
			const root = buildTree(
				given.map((i) => both[i]),
				[{ path: '@Obra/a.md' }, { path: 'Obra/b.md' }]
			);
			expect(foldersIn(root).map((f) => [f.name, f.path, f.shared?.kind])).toEqual([
				['Obra', '@Obra', 'share'],
				['Obra', 'Obra', undefined],
				['Skills', 'Skills', undefined]
			]);
		}
	});
});

const BY_TIME = NOTE_ORDERS.filter((order) => order !== 'name');

/* The data holds the time the order uses, so both orders follow the same rules. */
describe.each(BY_TIME)('the tree by a time: %s', (order) => {
	const build = (
		folderPaths: string[],
		notes: Record<string, number>,
		builtIn: string[] = []
	): TreeFolder =>
		buildTree(
			folders(...folderPaths),
			Object.entries(notes).map(([path, time]) => ({ path, time })),
			builtIn,
			{ order }
		);

	it('puts the newest first at every level, folders above notes', () => {
		const root = build(['Antiga', 'Nova'], {
			'Solta recente.md': 900,
			'Solta antiga.md': 10,
			'Antiga/a.md': 20,
			'Antiga/b.md': 30,
			'Nova/c.md': 40
		});
		expect(root.items.map((item) => item.name)).toEqual([
			'Nova',
			'Antiga',
			'Skills',
			'Solta recente',
			'Solta antiga'
		]);
		expect(noteNames(foldersIn(root)[1])).toEqual(['b', 'a']);
	});

	it('takes the time of a folder from the newest note inside it, at any depth', () => {
		const root = build(['A', 'B', 'C'], {
			'A/nota.md': 50,
			'B/nota.md': 1,
			'B/Um/Dois/Três/funda.md': 60,
			'C/nota.md': 55
		});
		expect(names(root)).toEqual(['B', 'C', 'A', 'Skills']);
		expect(root.items.map((f) => f.time)).toEqual([60, 55, 50, undefined]);
	});

	it('puts folders without notes and built-in skills last, by name', () => {
		const root = build(
			['Água vazia', 'Zero vazia', 'Agenda vazia', 'Vazia/Dentro', 'Com nota'],
			{ 'Com nota/a.md': 1, 'Skills/zelo.md': 1 },
			['note-conventions', 'a-primeira']
		);
		expect(names(root)).toEqual([
			'Com nota',
			'Skills',
			'Agenda vazia',
			'Água vazia',
			'Vazia',
			'Zero vazia'
		]);
		expect(noteNames(foldersIn(root)[1])).toEqual(['zelo', 'a-primeira', 'note-conventions']);
	});

	it('sorts equal times by name, whatever order they arrive in', () => {
		const paths = ['Nota 10.md', 'Nota 2.md', 'Água.md', 'Azul.md', 'Agenda.md'];
		for (const given of [paths, [...paths].reverse()]) {
			const root = build([], Object.fromEntries(given.map((path) => [path, 7])));
			expect(noteNames(root)).toEqual(['Agenda', 'Água', 'Azul', 'Nota 2', 'Nota 10']);
		}
	});

	it('mixes the folders shared with the person by the same rule', () => {
		const root = build([], { '@Viagem/Mala.md': 5, 'Casa/Obras.md': 4, '@Equipa/Ata.md': 3 });
		expect(names(root)).toEqual(['Viagem', 'Casa', 'Equipa', 'Skills']);
	});
});

/** Every row of the tree from top to bottom, all folders open: a folder ends in "/". */
const rows = (folder: TreeFolder): string[] =>
	folder.items.flatMap((item) => (isFolder(item) ? [`${item.path}/`, ...rows(item)] : [item.path]));

describe('where the folders go', () => {
	const folderPaths = ['Mapas', 'Vazia', 'Mapas/Baixa', 'Mapas/Aldeia vazia', '@Viagem'];
	const noteTimes: Record<string, number> = {
		'Agenda.md': 40,
		'Zelo.md': 90,
		'Mapas/Aveiro.md': 20,
		'Mapas/Coimbra.md': 80,
		'Mapas/Baixa/Rua.md': 30,
		'@Viagem/Mala.md': 60,
		'Skills/tom.md': 10
	};
	const draw = (order: Partial<TreeOrder>, backwards = false) => {
		const turn = <T>(list: T[]) => (backwards ? [...list].reverse() : list);
		return rows(
			buildTree(
				folders(...turn(folderPaths)),
				turn(Object.entries(noteTimes)).map(([path, time]) => ({ path, time })),
				turn(['note-conventions', 'using-the-notebook']),
				order
			)
		);
	};

	const viagem = ['@Viagem/', '@Viagem/Mala.md'];
	const baixa = ['Mapas/Baixa/', 'Mapas/Baixa/Rua.md'];
	const builtIn = ['Skills/note-conventions.md', 'Skills/using-the-notebook.md'];

	const expected: Record<string, string[]> = {
		'name, first': [
			'Mapas/',
			'Mapas/Aldeia vazia/',
			...baixa,
			'Mapas/Aveiro.md',
			'Mapas/Coimbra.md',
			'Skills/',
			'Skills/note-conventions.md',
			'Skills/tom.md',
			'Skills/using-the-notebook.md',
			'Vazia/',
			...viagem,
			'Agenda.md',
			'Zelo.md'
		],
		'name, last': [
			'Agenda.md',
			'Zelo.md',
			'Mapas/',
			'Mapas/Aveiro.md',
			'Mapas/Coimbra.md',
			'Mapas/Aldeia vazia/',
			...baixa,
			'Skills/',
			'Skills/note-conventions.md',
			'Skills/tom.md',
			'Skills/using-the-notebook.md',
			'Vazia/',
			...viagem
		],
		'name, mixed': [
			'Agenda.md',
			'Mapas/',
			'Mapas/Aldeia vazia/',
			'Mapas/Aveiro.md',
			...baixa,
			'Mapas/Coimbra.md',
			'Skills/',
			'Skills/note-conventions.md',
			'Skills/tom.md',
			'Skills/using-the-notebook.md',
			'Vazia/',
			...viagem,
			'Zelo.md'
		],
		'time, first': [
			'Mapas/',
			...baixa,
			'Mapas/Aldeia vazia/',
			'Mapas/Coimbra.md',
			'Mapas/Aveiro.md',
			...viagem,
			'Skills/',
			'Skills/tom.md',
			...builtIn,
			'Vazia/',
			'Zelo.md',
			'Agenda.md'
		],
		'time, last': [
			'Zelo.md',
			'Agenda.md',
			'Mapas/',
			'Mapas/Coimbra.md',
			'Mapas/Aveiro.md',
			...baixa,
			'Mapas/Aldeia vazia/',
			...viagem,
			'Skills/',
			'Skills/tom.md',
			...builtIn,
			'Vazia/'
		],
		'time, mixed': [
			'Zelo.md',
			'Mapas/',
			'Mapas/Coimbra.md',
			...baixa,
			'Mapas/Aveiro.md',
			'Mapas/Aldeia vazia/',
			...viagem,
			'Agenda.md',
			'Skills/',
			'Skills/tom.md',
			...builtIn,
			'Vazia/'
		]
	};

	it.each(
		NOTE_ORDERS.flatMap((order) =>
			FOLDER_POSITIONS.map((folderPosition) => ({ order, folderPosition }))
		)
	)('is the same at every level: $order, $folderPosition', (order) => {
		const key = order.order === 'name' ? 'name' : 'time';
		const drawn = expected[`${key}, ${order.folderPosition}`];
		expect(draw(order)).toEqual(drawn);
		expect(draw(order, true)).toEqual(drawn);
	});

	it('is first without a choice', () => {
		for (const order of NOTE_ORDERS)
			expect(draw({ order })).toEqual(draw({ order, folderPosition: 'first' }));
	});

	it.each(NOTE_ORDERS)(
		'puts a folder before a note of the same name when mixed, by %s',
		(order) => {
			// "02" and "2" compare equal: the kind decides before the path does.
			const paths = ['02.md', '2/Dentro.md', 'Plano.md', 'Plano/Dentro.md'];
			for (const given of [paths, [...paths].reverse()]) {
				const root = buildTree(
					[],
					given.map((path) => ({ path, time: 5 })),
					[],
					{ order, folderPosition: 'mixed' }
				);
				expect(root.items.map((item) => item.path).filter((path) => path !== 'Skills')).toEqual([
					'2',
					'02.md',
					'Plano',
					'Plano.md'
				]);
			}
		}
	);

	it.each(BY_TIME)('puts an empty folder among the built-in skills by name, mixed: %s', (order) => {
		const root = buildTree(
			folders('Skills/b-vazia'),
			[{ path: 'Skills/zelo.md', time: 1 }],
			['a-primeira', 'c-terceira'],
			{ order, folderPosition: 'mixed' }
		);
		expect(rows(root)).toEqual([
			'Skills/',
			'Skills/zelo.md',
			'Skills/a-primeira.md',
			'Skills/b-vazia/',
			'Skills/c-terceira.md'
		]);
	});
});
