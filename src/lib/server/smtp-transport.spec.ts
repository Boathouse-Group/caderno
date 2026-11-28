import { describe, expect, it } from 'vitest';
import { smtpTransportOptions } from './smtp-transport';

const base = { host: 'smtp.example.test', port: 587 };

describe('SMTP transport options', () => {
	it('requires STARTTLS when it logs in without implicit TLS', () => {
		const options = smtpTransportOptions({ ...base, secure: false, user: 'me', pass: 'secret' });
		expect(options).toMatchObject({
			host: 'smtp.example.test',
			port: 587,
			secure: false,
			requireTLS: true,
			auth: { user: 'me', pass: 'secret' }
		});
	});

	it('uses implicit TLS without requireTLS when secure is on', () => {
		const options = smtpTransportOptions({
			host: base.host,
			port: 465,
			secure: true,
			user: 'me',
			pass: 'secret'
		});
		expect(options.secure).toBe(true);
		expect(options.auth).toEqual({ user: 'me', pass: 'secret' });
		expect(options).not.toHaveProperty('requireTLS');
	});

	it('leaves a server without authentication as it was', () => {
		for (const user of [undefined, '']) {
			const options = smtpTransportOptions({ host: 'localhost', port: 1025, secure: false, user });
			expect(options).toEqual({ host: 'localhost', port: 1025, secure: false });
			expect(options).not.toHaveProperty('requireTLS');
			expect(options).not.toHaveProperty('auth');
		}
	});

	it('sends an empty password when the user has none', () => {
		const options = smtpTransportOptions({ ...base, secure: false, user: 'me' });
		expect(options.auth).toEqual({ user: 'me', pass: '' });
	});
});
