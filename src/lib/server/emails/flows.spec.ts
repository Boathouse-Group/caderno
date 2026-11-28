import { describe, expect, it } from 'vitest';
import { parseFlowSettings } from './flows';

describe('flow settings', () => {
	it('uses the defaults, and a config can change the category of other emails', () => {
		const defaults = parseFlowSettings({});
		expect(defaults.category('H1')).toBe('marketing');
		expect(defaults.category('H2')).toBe('releases');
		expect(defaults.category('A5')).toBe('marketing');
		const custom = parseFlowSettings({ categories: { A5: 'transactional' }, disabled: ['E1'] });
		expect(custom.category('A5')).toBe('transactional');
		expect(custom.enabled('E1')).toBe(false);
	});

	it('follows decisions 0033 and 0034: service emails of flow F, the pause notice and team billing', () => {
		const s = parseFlowSettings({});
		for (const id of ['F0', 'F1', 'F23', 'F28', 'F30', 'F37'] as const) {
			expect(s.category(id), id).toBe('transactional');
		}
		for (const id of ['F3', 'F7', 'F14'] as const) {
			expect(s.category(id), id).toBe('marketing');
		}
		for (const id of ['D10', 'D1T', 'D2T', 'D3T', 'D4T', 'D5T', 'D6T'] as const) {
			expect(s.category(id), id).toBe('transactional');
		}
		expect(s.delayHours('D10')).toBe(168);
	});

	it('follows decision 0049: the pending-share email and the lapsed-team reminder are service emails', () => {
		const s = parseFlowSettings({});
		expect(s.category('S1')).toBe('transactional');
		expect(s.category('D8T')).toBe('transactional');
		expect(s.delayHours('D8T')).toBe(720);
		expect(s.category('H2')).toBe('releases');
	});

	it('refuses to change the category of the issue lists when the config is loaded', () => {
		for (const id of ['H1', 'H2']) {
			for (const category of ['transactional', 'marketing', 'releases']) {
				expect(() => parseFlowSettings({ categories: { [id]: category } }), id).toThrow(id);
			}
		}
	});
});
