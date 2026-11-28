import { describe, expect, it } from 'vitest';
import {
	parseDevTools,
	parseOnOff,
	parseRateLimits,
	parseTrustedProxies,
	supportEmail,
	variables
} from './env';

describe('PUBLIC_SENTRY_DSN', () => {
	it('is a public variable read at run time, never inlined into the build', () => {
		const config = variables.PUBLIC_SENTRY_DSN;
		expect(config.public).toBe(true);
		// `static: true` would bake the value into the image, which holds none of our keys.
		expect(config).not.toHaveProperty('static');
	});
});

describe('NO_LIMITS', () => {
	it('is on only with `on`, off when unset or `off`, and stops the start otherwise', () => {
		expect(parseOnOff('NO_LIMITS', 'on')).toBe(true);
		expect(parseOnOff('NO_LIMITS', ' on ')).toBe(true);
		expect(parseOnOff('NO_LIMITS', 'off')).toBe(false);
		expect(parseOnOff('NO_LIMITS', '')).toBe(false);
		expect(parseOnOff('NO_LIMITS', undefined)).toBe(false);
		expect(() => parseOnOff('NO_LIMITS', 'true')).toThrow('NO_LIMITS must be `on` or `off`');
	});
});

describe('ADMIN_EMAIL', () => {
	it('is an optional email address', () => {
		const schema = variables.ADMIN_EMAIL.schema as { parse: (v: unknown) => unknown };
		expect(schema.parse(undefined)).toBeUndefined();
		expect(schema.parse('  ')).toBeUndefined();
		expect(schema.parse(' admin@example.test ')).toBe('admin@example.test');
		expect(() => schema.parse('not an email')).toThrow();
	});
});

describe('RATE_LIMITS and TRUSTED_PROXIES', () => {
	it('takes the defaults, off, or rules by name', () => {
		expect(parseRateLimits(undefined)).toBeUndefined();
		expect(parseRateLimits('off')).toBe('off');
		expect(parseRateLimits('{"signin_email":{"max":2,"window":60}}')).toEqual({
			signin_email: { max: 2, window: 60 }
		});
		expect(() => parseRateLimits('{"signin_email":{"max":0,"window":60}}')).toThrow();
		expect(() => parseRateLimits('on')).toThrow('RATE_LIMITS must be');
	});

	it('takes addresses and ranges, and refuses anything else', () => {
		expect(parseTrustedProxies(undefined)).toEqual([]);
		expect(parseTrustedProxies('10.42.0.0/16, 192.0.2.10,::1')).toEqual([
			'10.42.0.0/16',
			'192.0.2.10',
			'::1'
		]);
		expect(() => parseTrustedProxies('caddy')).toThrow('TRUSTED_PROXIES');
	});
});

describe('SUPPORT_EMAIL', () => {
	it('is an email address, or nothing when unset or empty', () => {
		expect(supportEmail.parse('help@example.test')).toBe('help@example.test');
		expect(supportEmail.parse(undefined)).toBeUndefined();
		expect(supportEmail.parse('')).toBeUndefined();
	});

	it('refuses what is not an email address', () => {
		for (const value of ['help', 'help@', 'https://example.test', 'a b@example.test']) {
			expect(supportEmail.safeParse(value).success, value).toBe(false);
		}
	});
});

describe('DEV_TOOLS', () => {
	it('is on, off, or left to the mode when unset', () => {
		expect(parseDevTools('on')).toBe(true);
		expect(parseDevTools('off')).toBe(false);
		expect(parseDevTools(undefined)).toBeUndefined();
		expect(parseDevTools('')).toBeUndefined();
	});

	it('stops the start on any other value, so `false` never turns the tools on', () => {
		for (const value of ['false', 'true', '0', '1', 'ON', 'yes', ' on']) {
			expect(() => parseDevTools(value), value).toThrow('DEV_TOOLS must be `on` or `off`');
		}
	});
});
