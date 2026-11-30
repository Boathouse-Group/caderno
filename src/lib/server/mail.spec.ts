import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendMail } from './mail';

const sent = vi.hoisted(() => [] as Record<string, unknown>[]);
const env = vi.hoisted((): { support?: string } => ({ support: 'support@example.test' }));

// The real sendMail, with a transport that keeps what it is given.
vi.unmock('#lib/server/mail.ts');
vi.mock('nodemailer', () => ({
	default: {
		createTransport: () => ({
			sendMail: (options: Record<string, unknown>) => {
				sent.push(options);
				return Promise.resolve({ messageId: 'test' });
			}
		})
	}
}));
vi.mock('$app/env/private', async (importOriginal) => {
	const actual = await importOriginal<Record<string, unknown>>();
	return {
		...actual,
		SMTP_HOST: actual.SMTP_HOST || 'smtp.example.test',
		get SUPPORT_EMAIL() {
			return env.support;
		}
	};
});

const mail = { kind: 'A3', to: 'person@example.test', subject: 'S', text: 'T', html: '<p>T</p>' };

beforeEach(() => {
	sent.length = 0;
	env.support = 'support@example.test';
});

describe('Reply-To', () => {
	it('is SUPPORT_EMAIL, so a reply reaches people', async () => {
		await sendMail(mail);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ to: 'person@example.test', replyTo: 'support@example.test' });
	});

	it("is the email's own when it has one, as the companies form's sender", async () => {
		await sendMail({ ...mail, kind: 'contact', replyTo: 'visitor@example.test' });
		expect(sent[0].replyTo).toBe('visitor@example.test');
	});

	it('is not set without SUPPORT_EMAIL', async () => {
		env.support = undefined;
		await sendMail(mail);
		expect(sent[0].replyTo).toBeUndefined();
	});
});
