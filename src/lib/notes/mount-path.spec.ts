import { describe, expect, it } from 'vitest';
import {
	canBeMounted,
	fixedMountPath,
	fixedMountRoot,
	folderName,
	isFixedMountPath,
	isFreeOldPath,
	mountAt,
	mountsWithin,
	readablePath,
	shownMountPath
} from './mount-path';

const team = { mount: 'Equipa', place: null };
const obra = { mount: 'Obra', place: 'Projetos/Casa' };
const mounts = [team, obra];

describe('the path of a mount', () => {
	it('is under `@` at the default place, and under the folder that holds it once placed', () => {
		expect(shownMountPath(team)).toBe('@Equipa');
		expect(shownMountPath(team, 'Atas/Maio.md')).toBe('@Equipa/Atas/Maio.md');
		expect(shownMountPath(obra)).toBe('Projetos/Casa/Obra');
		expect(shownMountPath(obra, 'Plano.md')).toBe('Projetos/Casa/Obra/Plano.md');
		expect(fixedMountPath(obra.mount, 'Plano.md')).toBe('@Obra/Plano.md');
	});

	it.each([
		['@Equipa', team, ''],
		[' /@equipa/Atas/ ', team, 'Atas'],
		['@Obra/Plano.md', obra, 'Plano.md'],
		['Projetos/Casa/Obra', obra, ''],
		['Projetos/Casa/obra/A/B.md', obra, 'A/B.md'],
		['Projetos\\Casa\\Obra\\A.md', obra, 'A.md'],
		['/ Projetos / Casa/ Obra/../x', obra, '../x']
	])('reads %j', (path, mount, inside) => {
		expect(mountAt(mounts, path)).toEqual({ mount, inside });
	});

	it.each([
		'Projetos',
		'Projetos/Casa',
		'Projetos/Casa/Obra.md',
		'Projetos/Casa/Obras/x.md',
		'projetos/casa/Obra/x.md',
		'Projetos/Obra/x.md',
		'Obra/x.md',
		'@Outra/x.md',
		''
	])('takes %j for no mount', (path) => {
		expect(mountAt(mounts, path)).toBeNull();
	});

	it('ignores the case of the whole path only for a link', () => {
		const path = 'projetos/CASA/obra/x';
		expect(mountAt(mounts, path)).toBeNull();
		expect(mountAt(mounts, path, { anyCase: true })).toEqual({ mount: obra, inside: 'x' });
	});

	it('takes an earlier name in both forms, after the names the mounts have now', () => {
		const old = [
			{ name: 'Equipa', place: null },
			{ name: 'Casa', place: null },
			{ name: 'Casa', place: 'Projetos' }
		];
		const all = [{ mount: 'Quinta', place: 'Projetos', old }, team];
		expect(mountAt(all, '@Equipa/x')).toEqual({ mount: team, inside: 'x' });
		expect(mountAt(all, '@casa/x')).toEqual({ mount: all[0], inside: 'x', old: true });
		expect(mountAt(all, 'Projetos/Casa')).toEqual({ mount: all[0], inside: '', old: true });
		expect(mountAt(all, 'projetos/casa/x')).toBeNull();
		expect(mountAt(all, 'projetos/casa/x', { anyCase: true })?.inside).toBe('x');
		const free = (path: string) => isFreeOldPath(mountAt(all, path), path);
		expect(['Projetos/Casa', 'Projetos/Casa/x', '@Casa', 'Projetos/Quinta'].map(free)).toEqual([
			true,
			false,
			false,
			false
		]);
	});

	it('says which paths need the mounts', () => {
		expect(['Nota', 'Nota.md', '', '/Nota/'].some(canBeMounted)).toBe(false);
		expect(['@Equipa', 'Projetos/Nota'].every(canBeMounted)).toBe(true);
		expect(isFixedMountPath(' @Equipa/x')).toBe(true);
		expect(isFixedMountPath('Projetos/@x')).toBe(false);
		expect(fixedMountRoot('@Nada/x.md')).toBe('@Nada');
	});

	it('finds the mounts placed in a folder, at any depth', () => {
		expect(mountsWithin(mounts, 'Projetos')).toEqual([obra]);
		expect(mountsWithin(mounts, 'Projetos/Casa')).toEqual([obra]);
		expect(mountsWithin(mounts, 'Projetos/Cas')).toEqual([]);
		expect(mountsWithin(mounts, 'Projetos/Casa/Obra')).toEqual([]);
	});

	it('shows a person a path without the mark of the default place, and only that mark', () => {
		expect(
			['@Equipa', '@Equipa/Atas/Maio.md', 'Projetos/Casa/Obra', 'A/@B', 'Nota.md', ''].map(
				readablePath
			)
		).toEqual(['Equipa', 'Equipa/Atas/Maio.md', 'Projetos/Casa/Obra', 'A/@B', 'Nota.md', '']);
	});

	it('names a folder without the mark of the default place', () => {
		expect(['@Equipa', '@Equipa/Atas', 'Projetos/Casa/Obra', 'A/@B'].map(folderName)).toEqual([
			'Equipa',
			'Atas',
			'Obra',
			'@B'
		]);
	});
});
