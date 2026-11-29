import { beforeEach, describe, expect, it } from 'vitest';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { ADMIN_ACTIONS, type AdminActionKind } from '#lib/server/admin/log.ts';
import { actions } from './+page.server';
import { adminActionText, adminDetailsText } from './texts';

beforeEach(() => overwriteGetLocale(() => 'en'));

/** The row each action of the tab writes in its transaction. */
const LOGGED: Record<string, AdminActionKind> = {
	setPlan: 'plan_changed',
	suspend: 'account_suspended',
	reactivate: 'account_reactivated',
	endSessions: 'sessions_ended',
	revokeConnections: 'connections_revoked',
	deleteAccount: 'account_deleted',
	signups: 'signups_changed',
	addAdmin: 'admin_added',
	removeAdmin: 'admin_removed',
	settings: 'instance_settings_saved'
};

/** Actions that change nothing of the installation: the recent sign-in and a test email. */
const NOT_CHANGES = ['sendCode', 'confirmCode', 'testEmail'];

describe('the admin log', () => {
	it('has a kind for every action of the tab that changes something', () => {
		expect(Object.keys(actions).sort()).toEqual([...Object.keys(LOGGED), ...NOT_CHANGES].sort());
		expect([...new Set(Object.values(LOGGED))].sort()).toEqual([...ADMIN_ACTIONS].sort());
		for (const kind of ADMIN_ACTIONS) expect(adminActionText(kind)).not.toBe(kind);
	});

	it('says what a save of the sign-ups changed, in counts', () => {
		const text = (details: Parameters<typeof adminDetailsText>[1]) =>
			adminDetailsText('signups_changed', details);
		expect(text({ mode: 'invite-only', modeChanged: false, added: 1, removed: 0, total: 3 })).toBe(
			'By invitation · Addresses added: 1, removed: 0, in the list: 3'
		);
		expect(text({ mode: 'open', modeChanged: true, added: 0, removed: 2, total: 0 })).toBe(
			'Changed to: Open to anyone · Addresses added: 0, removed: 2, in the list: 0'
		);
		expect(text({ mode: 'open', modeChanged: true, added: 0, removed: 0, total: 1 })).toBe(
			'Changed to: Open to anyone'
		);
		expect(text({ mode: 'open', modeChanged: false, added: 0, removed: 0, total: 1 })).toBe(
			'Open to anyone · Nothing changed'
		);
		// A row written before the counts existed.
		expect(text({ mode: 'invite-only', allowEntries: 2 })).toBe('By invitation');
	});

	it('says what a deletion took, in counts, and nothing for rows written before the counts', () => {
		expect(adminDetailsText('account_deleted', { notes: 3, connections: 1, by: 'owner' })).toBe(
			'Notes: 3, connections: 1'
		);
		expect(adminDetailsText('account_deleted', {})).toBeNull();
	});

	it('says when a save of the installation settings changed nothing', () => {
		expect(adminDetailsText('instance_settings_saved', { groups: 'smtp,name' })).toBe(
			'email server, name'
		);
		expect(adminDetailsText('instance_settings_saved', { groups: '' })).toBe('Nothing changed');
	});
});
