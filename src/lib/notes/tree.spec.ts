import { describe, expect, it } from 'vitest';
import { buildTree, type TreeFolder } from './tree';

const names = (folder: TreeFolder) => folder.folders.map((f) => f.name);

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
