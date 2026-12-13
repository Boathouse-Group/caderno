import { describe, expect, it } from 'vitest';
import { isSkillsFolder, skillFolderOf } from './skills';

describe('isSkillsFolder', () => {
	it('is true for the root Skills folder, one inside a folder and the team space one', () => {
		expect(isSkillsFolder('Skills')).toBe(true);
		expect(isSkillsFolder('Projetos/Restaurante/Skills')).toBe(true);
		expect(isSkillsFolder('@Equipa/Skills')).toBe(true);
	});

	it('is false for other folders, a folder inside Skills and other spellings', () => {
		expect(isSkillsFolder('Projetos')).toBe(false);
		expect(isSkillsFolder('Skills/Antigas')).toBe(false);
		expect(isSkillsFolder('Projetos/Skills de cozinha')).toBe(false);
		expect(isSkillsFolder('skills')).toBe(false);
		expect(isSkillsFolder('')).toBe(false);
	});
});

describe('skillFolderOf', () => {
	it('gives the folder a note directly inside a Skills folder applies to', () => {
		expect(skillFolderOf('Skills/tom.md')).toBe('');
		expect(skillFolderOf('Projetos/Restaurante/Skills/Regras.md')).toBe('Projetos/Restaurante');
		expect(skillFolderOf('@Equipa/Skills/Revisão.md')).toBe('@Equipa');
	});

	it('is null for other notes, one in a subfolder of Skills and other spellings', () => {
		expect(skillFolderOf('Ideias.md')).toBeNull();
		expect(skillFolderOf('Skills.md')).toBeNull();
		expect(skillFolderOf('Projetos/Ideias.md')).toBeNull();
		expect(skillFolderOf('Skills/Antigas/tom.md')).toBeNull();
		expect(skillFolderOf('skills/tom.md')).toBeNull();
	});
});
