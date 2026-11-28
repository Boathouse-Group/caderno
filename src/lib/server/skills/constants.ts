/** A note is a skill when it sits directly inside a folder with this name. */
export const SKILLS_FOLDER = 'Skills';

/**
 * Whether a normalised note path lies inside a skills folder at any depth. Wider than the
 * skill kinds themselves: a folder authorization check should never miss a skill.
 */
export function isInSkillsFolder(path: string): boolean {
	return path.split('/').slice(0, -1).includes(SKILLS_FOLDER);
}
