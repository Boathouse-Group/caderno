import { describe, expect, it } from 'vitest';
import { isSkillsFolder } from './skills';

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
