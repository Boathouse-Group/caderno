import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePlansConfig } from './config';

const plan = { notes: null, assistants: null, historyDays: null, sharedFolders: null };

/** A plans file with one plan and the given team keys, as written (before parsing). */
function withTeams(teams: Record<string, unknown>) {
	return { defaultPlan: 'free', plans: { free: plan }, teams: { memberPlan: 'free', ...teams } };
}

function file(path: string): unknown {
	return JSON.parse(readFileSync(path, 'utf8'));
}

describe('the teams section of PLANS_CONFIG', () => {
	it('reads the minimum of seats and the trial', () => {
		const teams = parsePlansConfig(
			withTeams({ minSeats: 3, maxSeats: 9, trial: { days: 21, seats: 4 }, checkout: true })
		).teams;
		expect(teams).toEqual({
			memberPlan: 'free',
			minSeats: 3,
			maxSeats: 9,
			trial: { days: 21, seats: 4 },
			checkout: true
		});
	});

	it('without the new keys: one seat at least, no trial, no checkout', () => {
		const teams = parsePlansConfig(withTeams({})).teams;
		expect(teams).toEqual({ memberPlan: 'free', minSeats: 1, maxSeats: null, checkout: false });
		expect(teams?.trial).toBeUndefined();
	});

	it('refuses a minimum above the maximum, and a trial without days or seats', () => {
		expect(() => parsePlansConfig(withTeams({ minSeats: 10, maxSeats: 5 }))).toThrow(/minSeats/);
		expect(() => parsePlansConfig(withTeams({ minSeats: 0 }))).toThrow();
		expect(() => parsePlansConfig(withTeams({ trial: { days: 0, seats: 3 } }))).toThrow();
		expect(() => parsePlansConfig(withTeams({ trial: { days: 14 } }))).toThrow();
		expect(() => parsePlansConfig(withTeams({ trial: { days: 14, seats: 1.5 } }))).toThrow();
	});

	it('refuses a member plan or a default plan that is not defined', () => {
		expect(() => parsePlansConfig({ ...withTeams({}), defaultPlan: 'none' })).toThrow(
			/default plan/
		);
		expect(() => parsePlansConfig({ ...withTeams({}), teams: { memberPlan: 'personal' } })).toThrow(
			/member plan/
		);
	});

	it("reads the repository's example and end-to-end files", () => {
		for (const path of ['config/plans.example.json', 'config/plans.e2e.json']) {
			const teams = parsePlansConfig(file(path)).teams;
			expect(teams?.minSeats).toBeGreaterThan(1);
			expect(teams?.trial?.days).toBeGreaterThan(0);
			expect(teams?.trial?.seats).toBeGreaterThan(0);
		}
	});
});
