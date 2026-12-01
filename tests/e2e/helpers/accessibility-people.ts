import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { BrowserContext } from '@playwright/test';

/** The redirect address of the assistants the accessibility audit connects (port of its own). */
export const ACCESSIBILITY_CALLBACK_PORT = 31690;

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

/**
 * The people the signed-in pages are audited as, made once per run by the setup project
 * (`accessibility.setup.ts`) and read by every test of `accessibility-signed-in.e2e.ts`.
 */
export interface People {
	/** Notes, folders, history, the recycle bin, a connection, a token, a team, a share. */
	owner: StorageState;
	/** A paid plan (for the cancel page), a folder shared with the owner, one waiting for an answer. */
	friend: StorageState;
	/** Nothing at all: every empty state. */
	fresh: StorageState;
	/** Made an admin only while the Admin tab is audited. */
	admin: StorageState;
	freshEmail: string;
	ownerId: string;
	adminId: string;
}

/** Under Playwright's output folder, which the repository ignores. */
const FILE = 'test-results/accessibility-people.json';

/** Removes the people of an earlier run, whose sessions an emptied database no longer knows. */
export function forgetPeople(): void {
	rmSync(FILE, { force: true });
}

export function savePeople(people: People): void {
	mkdirSync(dirname(FILE), { recursive: true });
	writeFileSync(FILE, JSON.stringify(people));
}

export function loadPeople(): People {
	return JSON.parse(readFileSync(FILE, 'utf8')) as People;
}
