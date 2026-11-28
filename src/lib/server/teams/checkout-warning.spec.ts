import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { folder, team, user } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { warnTeamsWithoutCheckout } from './checkout-warning.ts';
import { TEAM_OWNER_EMAIL_DOMAIN, TEAM_OWNER_ID_PREFIX } from './state.ts';

async function addTeam(status: 'trial' | 'active' | 'lapsed') {
	const ownerId = `${TEAM_OWNER_ID_PREFIX}${randomUUID()}`;
	await db.insert(user).values({
		id: ownerId,
		name: 'Team',
		email: `${ownerId.replace('_', '-')}@${TEAM_OWNER_EMAIL_DOMAIN}`
	});
	const [space] = await db.insert(folder).values({ ownerId, path: 'Team' }).returning();
	await db.insert(team).values({
		name: 'Equipa',
		ownerUserId: ownerId,
		folderId: space.id,
		status,
		seats: 5
	});
}

afterEach(() => vi.restoreAllMocks());

describe('the start-time warning about teams without a checkout', () => {
	it('warns once, with the count, when teams in trial or ended exist and the checkout is off', async () => {
		await addTeam('trial');
		await addTeam('lapsed');
		await addTeam('active');
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

		const teams = await warnTeamsWithoutCheckout(true, false);

		// Teams of other tests may exist; the active one never counts.
		expect(teams).toBeGreaterThanOrEqual(2);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0][0]).toEqual({ teams });
		expect(String(warn.mock.calls[0][1])).toContain('cannot buy or change seats');
	});

	it('stays silent with the checkout on, or without plans', async () => {
		await addTeam('trial');
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

		expect(await warnTeamsWithoutCheckout(true, true)).toBe(0);
		expect(await warnTeamsWithoutCheckout(false, false)).toBe(0);
		expect(warn).not.toHaveBeenCalled();
	});
});
