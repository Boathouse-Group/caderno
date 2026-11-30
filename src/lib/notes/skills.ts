/** A note is a skill when it sits directly inside a folder with this name. */
export const SKILLS_FOLDER = 'Skills';

/** The id of the new skill form of a skills folder's page, apart from the page's other forms. */
export const NEW_SKILL_FORM = 'new-skill';

/** Whether a folder path is a skills folder: the root one, or `<folder>/Skills`. */
export function isSkillsFolder(path: string): boolean {
	return path.split('/').at(-1) === SKILLS_FOLDER;
}
