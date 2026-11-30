import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { baseCopyContent, baseCopyPath, getSkill } from '#lib/server/skills/skills.ts';
import { actions, load } from './+page.server';

const NAME = 'note-conventions';
const PATH = baseCopyPath(NAME);

let owner: string;
let site: Scope;

/** Where the call redirected to, or what it returned. */
async function outcome<T>(call: () => Promise<T>): Promise<{ to: string } | { result: T }> {
	try {
		return { result: await call() };
	} catch (err) {
		if (isRedirect(err)) return { to: err.location };
		throw err;
	}
}

function open() {
	const event = { params: { name: NAME }, locals: { user: { id: owner } } };
	return outcome(() => load(event as never) as Promise<{ form: { data: { content: string } } }>);
}

function save(content: string) {
	const request = new Request(`http://localhost/settings/skills/${NAME}?/save`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ content })
	});
	const event = { request, params: { name: NAME }, locals: { user: { id: owner } } };
	return outcome(
		() =>
			actions.save(event as never) as Promise<{
				status?: number;
				data?: { form?: { data: { content: string }; message?: unknown } };
			}>
	);
}

async function copyExists(): Promise<boolean> {
	return service
		.readNote(site, PATH)
		.then(() => true)
		.catch(() => false);
}

beforeEach(async () => {
	owner = await createUser('Ana');
	site = siteScope(owner);
});
afterEach(() => setPlansConfigForTests(undefined));

describe('editing a built-in skill', () => {
	it('opens the shipped text and writes nothing when the person leaves', async () => {
		const opened = await open();
		expect(opened).toMatchObject({
			result: { form: { data: { content: baseCopyContent(NAME) } } }
		});
		expect(await copyExists()).toBe(false);
		expect((await getSkill(site, NAME)).source).toBe('base');
	});

	it('writes nothing when the text is saved with no change', async () => {
		const content = baseCopyContent(NAME)!;
		expect(await save(content)).toEqual({ to: '/settings/skills' });
		expect(await save(content.replace(/\n/g, '\r\n') + '\n')).toEqual({ to: '/settings/skills' });
		expect(await copyExists()).toBe(false);
		expect((await getSkill(site, NAME)).source).toBe('base');
	});

	it('writes one copy with default-version at the first save that changes the text', async () => {
		const changed = `${baseCopyContent(NAME)!}\nWrite dates in full.\n`;
		expect(await save(changed)).toEqual({ to: `/notes/${PATH}` });
		const copy = await service.readNote(site, PATH);
		expect(copy.content).toBe(changed);
		expect(copy.content).toMatch(/\ndefault-version: "[0-9a-f]{12}"\n/);
		const skill = await getSkill(site, NAME);
		expect([skill.source, skill.path, skill.replacesBase]).toEqual(['own', PATH, true]);

		// From then on "Edit" opens the copy.
		expect(await open()).toEqual({ to: `/notes/${PATH}` });
	});

	it('keeps the text in the editor when the notebook is full', async () => {
		setPlansConfigForTests({
			defaultPlan: 'free',
			plans: {
				free: {
					notes: 1,
					notesPerAcceptedInvite: 0,
					notesMax: 1,
					assistants: 1,
					historyDays: 10,
					sharedFolders: 1,
					warnAtNotes: [],
					checkout: false
				}
			}
		});
		await service.writeNote(site, 'Plan.md', 'the plan');
		const changed = `${baseCopyContent(NAME)!}\nWrite dates in full.\n`;
		const refused = await save(changed);
		expect(refused).toMatchObject({
			result: {
				status: 403,
				data: { form: { data: { content: changed }, message: { kind: 'limit', max: 1 } } }
			}
		});
		expect(await copyExists()).toBe(false);
	});
});
