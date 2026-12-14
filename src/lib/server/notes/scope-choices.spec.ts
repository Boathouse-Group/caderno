import { describe, expect, it } from 'vitest';
import { parentFolder } from './scope.ts';
import { hiddenShareChoices, scopeChoices, type WorkspaceFolder } from './workspace.ts';

const folder = (path: string, extra: Partial<WorkspaceFolder> = {}): WorkspaceFolder => ({
	id: path,
	path,
	notes: 1,
	isPrivate: false,
	isProtected: false,
	ownPrivate: false,
	ownProtected: false,
	...extra
});

describe('scopeChoices', () => {
	it('says when a note in each folder or its sub-folders last changed', () => {
		const choices = scopeChoices(
			[folder('Casa'), folder('Casa/Obras'), folder('Escola'), folder('Vazia')],
			[
				{ path: 'Casa/Obras/Cozinha.md', updatedAt: new Date('2026-11-20') },
				{ path: 'Casa/Lista.md', updatedAt: new Date('2026-11-10') },
				{ path: 'Escola/Aulas.md', updatedAt: new Date('2026-11-25') },
				{ path: 'Vazia.md', updatedAt: new Date('2026-11-26') }
			]
		);
		const used = Object.fromEntries(choices.map((c) => [c.path, c.lastUsed?.toISOString()]));
		expect(used).toEqual({
			Casa: '2026-11-20T00:00:00.000Z',
			'Casa/Obras': '2026-11-20T00:00:00.000Z',
			Escola: '2026-11-25T00:00:00.000Z',
			Vazia: undefined
		});
	});

	it('leaves out private folders and sub-folders of shared ones, and gives the shares hidden in them apart', () => {
		const shared = (root: string) =>
			({
				ownerName: 'Ana',
				access: 'read',
				shareId: root,
				kind: 'share',
				root,
				place: root.startsWith('@') ? null : parentFolder(root),
				skillsLocked: false
			}) as const;
		const all = [
			folder('Diário', { isPrivate: true }),
			folder('@Ana', { shared: shared('@Ana') }),
			folder('@Ana/Dentro', { shared: shared('@Ana') }),
			folder('Casa'),
			folder('Casa/Obra', { shared: shared('Casa/Obra') }),
			folder('Casa/Obra/Dentro', { shared: shared('Casa/Obra') }),
			folder('Diário/Obra', { shared: shared('Diário/Obra') }),
			folder('Diário/Obra/Dentro', { shared: shared('Diário/Obra') })
		];
		const choices = scopeChoices(all);
		expect(choices.map((c) => c.path)).toEqual(['@Ana', 'Casa', 'Casa/Obra']);
		expect(hiddenShareChoices(all).map((c) => c.path)).toEqual(['Diário/Obra']);
		expect(choices[0].lastUsed).toBeNull();
	});
});
