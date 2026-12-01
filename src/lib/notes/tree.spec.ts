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
