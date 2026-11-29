import { noteNameFromPath } from '#lib/markdown/extract.ts';

/** A note is a skill when it sits directly inside a folder with this name. */
export const SKILLS_FOLDER = 'Skills';

/**
 * Whether a normalised note path lies inside a skills folder at any depth. Wider than the
 * skill kinds themselves: a folder authorization check should never miss a skill.
 */
export function isInSkillsFolder(path: string): boolean {
	return path.split('/').slice(0, -1).includes(SKILLS_FOLDER);
}

/** Lowercase without accents, for matching what people type against names. */
export function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.trim();
}

const PLAYBOOK_NAME = 'playbook';

/** Whether a note is named like a folder's playbook: "Playbook", case and accents ignored. */
export function isPlaybookPath(path: string): boolean {
	return fold(noteNameFromPath(path)) === PLAYBOOK_NAME;
}

/**
 * Notes that steer the assistants of everyone who uses the folder: skills, and playbooks,
 * which say what to read first. In a mounted folder only the owner or a team admin changes them.
 */
export function isLockedPath(path: string): boolean {
	return isInSkillsFolder(path) || isPlaybookPath(path);
}
