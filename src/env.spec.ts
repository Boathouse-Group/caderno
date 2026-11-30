import { describe, expect, it } from 'vitest';
import {
	parseDevTools,
	parseOnOff,
	parsePostHogHost,
	parsePostHogKey,
	POSTHOG_EU_HOST,
	parseRateLimits,
	parseStripeKey,
	parseStripeWebhookSecret,
	parseTrustedProxies,
	supportEmail,
	variables
} from './env';

describe('STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET', () => {
	it('accept test-mode keys only, and refuse live keys at start', () => {
		expect(parseStripeKey(undefined)).toBeUndefined();
		expect(parseStripeKey('')).toBeUndefined();
		expect(parseStripeKey('sk_test_abc123')).toBe('sk_test_abc123');
		expect(parseStripeKey('rk_test_abc123')).toBe('rk_test_abc123');
		expect(() => parseStripeKey('sk_live_abc123')).toThrow('live keys are refused');
		expect(() => parseStripeKey('rk_live_abc123')).toThrow('live keys are refused');
		expect(() => parseStripeKey('pk_test_abc123')).toThrow('test-mode key');
	});

	it('takes a webhook signing secret', () => {
		expect(parseStripeWebhookSecret(undefined)).toBeUndefined();
		expect(parseStripeWebhookSecret('whsec_abc123')).toBe('whsec_abc123');
		expect(() => parseStripeWebhookSecret('abc')).toThrow('whsec_');
	});
});

describe('PUBLIC_SENTRY_DSN', () => {
	it('is a public variable read at run time, never inlined into the build', () => {
		const config = variables.PUBLIC_SENTRY_DSN;
		expect(config.public).toBe(true);
		// `static: true` would bake the value into the image, which holds none of our keys.
		expect(config).not.toHaveProperty('static');
	});
});

describe('PUBLIC_POSTHOG_KEY and PUBLIC_POSTHOG_HOST', () => {
	it('are public variables read at run time, never inlined into the build', () => {
		for (const config of [variables.PUBLIC_POSTHOG_KEY, variables.PUBLIC_POSTHOG_HOST]) {
			expect(config.public).toBe(true);
			// `static: true` would bake the key into the image, which holds none of our keys.
			expect(config).not.toHaveProperty('static');
		}
	});

	it('take a project key, off when unset or empty, and stop the start otherwise', () => {
		expect(parsePostHogKey(undefined)).toBeUndefined();
		expect(parsePostHogKey('  ')).toBeUndefined();
		expect(parsePostHogKey(' phc_abc123XYZ ')).toBe('phc_abc123XYZ');
		expect(() => parsePostHogKey('phx_abc')).toThrow('PUBLIC_POSTHOG_KEY');
		expect(() => parsePostHogKey('phc_a b')).toThrow('PUBLIC_POSTHOG_KEY');
	});

	it('take an origin, the EU cloud when unset, plain http only for this machine', () => {
		expect(parsePostHogHost(undefined)).toBe(POSTHOG_EU_HOST);
		expect(parsePostHogHost('')).toBe('https://eu.i.posthog.com');
		expect(parsePostHogHost('https://posthog.example.org/')).toBe('https://posthog.example.org');
		expect(parsePostHogHost('http://127.0.0.1:5198')).toBe('http://127.0.0.1:5198');
		for (const bad of [
			'http://posthog.example.org',
			'https://eu.i.posthog.com/ingest',
			'https://user:pass@eu.i.posthog.com',
			'eu.i.posthog.com'
		]) {
			expect(() => parsePostHogHost(bad), bad).toThrow('PUBLIC_POSTHOG_HOST');
		}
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
		// The Kelvin sign lower-cases to an ASCII k, so a non-ASCII address is refused at start.
		expect(() => schema.parse('adminK@example.test')).toThrow();
		expect(() => schema.parse('admín@example.test')).toThrow();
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
