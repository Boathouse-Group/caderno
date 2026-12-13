import { describe, expect, it } from 'vitest';
import { buildTree, folderOf, type TreeFolder } from './tree';

const names = (folder: TreeFolder) => folder.folders.map((f) => f.name);

describe('the folder of a note', () => {
	it('is the path above it, a shared folder by its name with the @, the top level empty', () => {
		// Home's cards say "In {folder}" with it, for favourites and recent notes alike.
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
		expect(root.folders[0].notes).toEqual([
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
		const skills = root.folders[1];
		expect(skills.isPrivate).toBe(true);
		expect(skills.notes.map((n) => [n.name, n.builtIn ?? false])).toEqual([
			['note-conventions', false],
			['tom', false],
			['using-the-notebook', true]
		]);
	});

	it('leaves folder skills where they are', () => {
		const root = buildTree([], [{ path: 'Projetos/Skills/regras.md' }]);
		expect(names(root)).toEqual(['Projetos', 'Skills']);
		expect(root.folders[0].folders[0].notes).toEqual([
			{ path: 'Projetos/Skills/regras.md', name: 'regras' }
		]);
		expect(root.folders[1].notes).toEqual([]);
	});
});

const folders = (...paths: string[]) => paths.map((path) => ({ path, isPrivate: false }));
const noteNames = (folder: TreeFolder) => folder.notes.map((n) => n.name);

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
			{ path: 'B.md', changed: 2 },
			{ path: 'A.md', changed: 1 }
		];
		expect(buildTree([], notes).notes).toEqual([
			{ path: 'A.md', name: 'A' },
			{ path: 'B.md', name: 'B' }
		]);
	});
});

describe('the tree by last change', () => {
	const build = (
		folderPaths: string[],
		notes: Record<string, number>,
		builtIn: string[] = []
	): TreeFolder =>
		buildTree(
			folders(...folderPaths),
			Object.entries(notes).map(([path, changed]) => ({ path, changed })),
			builtIn,
			'changed'
		);

	it('puts the newest first at every level, folders above notes', () => {
		const root = build(['Antiga', 'Nova'], {
			'Solta recente.md': 900,
			'Solta antiga.md': 10,
			'Antiga/a.md': 20,
			'Antiga/b.md': 30,
			'Nova/c.md': 40
		});
		expect(names(root)).toEqual(['Nova', 'Antiga', 'Skills']);
		expect(noteNames(root.folders[1])).toEqual(['b', 'a']);
		expect(noteNames(root)).toEqual(['Solta recente', 'Solta antiga']);
	});

	it('takes the time of a folder from the newest note inside it, at any depth', () => {
		const root = build(['A', 'B', 'C'], {
			'A/nota.md': 50,
			'B/nota.md': 1,
			'B/Um/Dois/Três/funda.md': 60,
			'C/nota.md': 55
		});
		expect(names(root)).toEqual(['B', 'C', 'A', 'Skills']);
		expect(root.folders.map((f) => f.changed)).toEqual([60, 55, 50, undefined]);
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
		expect(noteNames(root.folders[1])).toEqual(['zelo', 'a-primeira', 'note-conventions']);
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
		expect(names(root)).toEqual(['@Viagem', 'Casa', '@Equipa', 'Skills']);
	});
});
