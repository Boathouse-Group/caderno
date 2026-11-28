import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { sentMails, stalledMail } from '../../../tests/setup/mail';
import { db } from '#lib/server/db/index.ts';
import { instance, user } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { enforce } from '#lib/server/rate-limit/limiter.ts';
import {
	completeSetup,
	resetSetupCacheForTests,
	setPendingAdmin
} from '#lib/server/instance/setup.ts';
import { eq } from 'drizzle-orm';
import { actions } from './+page.server';

// Better Auth sets its cookies, and our sign-up hook reads its own, on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

/** A self-hosted install whose setup is done: sign-ups by invitation. */
beforeEach(async () => {
	await db.delete(instance);
	resetSetupCacheForTests();
	setPlansConfigForTests(null);
	await setPendingAdmin('admin@example.test');
	const adminId = await createUser('Admin');
	await completeSetup({ id: adminId, email: 'admin@example.test' });
	sentMails.length = 0;
});

/** What a form post to /login does, as the action sees it. */
async function post(fields: Record<string, string>) {
	const data = new URLSearchParams(fields);
	const event = {
		request: new Request('http://localhost/login', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: data
		}),
		url: new URL('http://localhost/login'),
		cookies: { set: () => undefined, get: () => undefined, delete: () => undefined },
		locals: { clientIp: randomUUID() }
	};
	const answer = await actions.default(event as unknown as Parameters<typeof actions.default>[0]);
	return answer as unknown as Answer;
}

/** An action's answer: a failure carries its forms in `data`, a success returns them. */
interface Answer {
	status?: number;
	data?: Forms;
	form?: Forms['form'];
	codeForm?: Forms['codeForm'];
}
interface Forms {
	form: { message?: { kind: string } };
	codeForm?: { data: { email: string } };
}

/** The parts of an answer the page shows, whichever shape the action returned. */
function shown(answer: Awaited<ReturnType<typeof post>>) {
	const body = answer.data ?? answer;
	return {
		status: answer.status ?? 200,
		kind: body.form?.message?.kind,
		codeStepFor: body.codeForm?.data.email
	};
}

async function knownAddress(): Promise<string> {
	const id = await createUser();
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
	return row.email;
}

describe('asking for the sign-in email on /login', () => {
	it('shows the code step the same for an address that may sign in, one that may not and one whose email stalls', async () => {
		const known = await knownAddress();
		const silent = await knownAddress();
		stalledMail.add(silent);
		try {
			const stranger = `${randomUUID()}@example.test`;
			const answers = [];
			for (const email of [known, silent, stranger]) answers.push(shown(await post({ email })));
			for (const [i, email] of [known, silent, stranger].entries()) {
				expect(answers[i], email).toEqual({ status: 200, kind: 'sent', codeStepFor: email });
			}
			expect(sentMails.map((m) => m.to)).toEqual([known]);
		} finally {
			stalledMail.delete(silent);
		}
	});

	describe('"Send me a new code"', () => {
		it('keeps the code field when the limit is reached, for the code sent before still works', async () => {
			const email = await knownAddress();
			expect(shown(await post({ email })).kind).toBe('sent');
			// The address has used its places in the window.
			for (let i = 0; i < 4; i++) await enforce([['signin_email', email]]);

			const refused = shown(await post({ email, resend: 'true' }));
			expect(refused).toEqual({ status: 429, kind: 'limited', codeStepFor: email });
		});

		it('keeps the code field when the email request fails', async () => {
			const email = await knownAddress();
			const { auth } = await import('#lib/server/auth.ts');
			const fails = vi
				.spyOn(auth.api, 'signInMagicLink')
				.mockRejectedValue(new Error('database down'));
			try {
				const failed = shown(await post({ email, resend: 'true' }));
				expect(failed).toEqual({ status: 500, kind: 'error', codeStepFor: email });
			} finally {
				fails.mockRestore();
			}
		});

		it('leaves the first request on the email step when it is refused', async () => {
			const email = await knownAddress();
			for (let i = 0; i < 5; i++) await enforce([['signin_email', email]]);
			const refused = shown(await post({ email }));
			expect(refused).toEqual({ status: 429, kind: 'limited', codeStepFor: undefined });
		});
	});
});
