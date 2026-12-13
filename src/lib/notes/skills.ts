/** A note is a skill when it sits directly inside a folder with this name. */
export const SKILLS_FOLDER = 'Skills';

/** The id of the new skill form of a skills folder's page, apart from the page's other forms. */
export const NEW_SKILL_FORM = 'new-skill';

/** The built-in skill with the advice on splitting a note, and the id its heading has on the page. */
export const SPLIT_ADVICE = {
	skill: 'note-conventions',
	heading: 'user-content-h-small-notes-and-mocs'
};

/** Whether a folder path is a skills folder: the root one, or `<folder>/Skills`. */
export function isSkillsFolder(path: string): boolean {
	return path.split('/').at(-1) === SKILLS_FOLDER;
}

/**
 * The folder a skill note applies to: '' for `Skills/x.md`, 'Work' for `Work/Skills/x.md`. Null
 * for a note that is not a skill.
 */
export function skillFolderOf(path: string): string | null {
	const parts = path.split('/');
	if (parts.length < 2 || parts[parts.length - 2] !== SKILLS_FOLDER) return null;
	return parts.slice(0, -2).join('/');
}
