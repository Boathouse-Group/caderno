import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailPreference } from '#lib/server/db/schema.ts';
import { setEmailLocale } from './send';

/** The stored language and the row's version (`xmin` changes with every write of the row). */
async function stored(userId: string) {
	const [row] = await db
		.select({ locale: emailPreference.locale, xmin: sql<string>`xmin::text` })
		.from(emailPreference)
		.where(eq(emailPreference.userId, userId));
	return row;
}

it('stores a language change after another process changed the language', async () => {
	const userId = await createUser();
	await setEmailLocale(userId, 'en');
	expect((await stored(userId)).locale).toBe('en');

	// Another app process stores the other language.
	await db
		.update(emailPreference)
		.set({ locale: 'pt-pt' })
		.where(eq(emailPreference.userId, userId));

	await setEmailLocale(userId, 'en');
	expect((await stored(userId)).locale).toBe('en');
});

it('writes the row only when the language changes', async () => {
	const userId = await createUser();
	await setEmailLocale(userId, 'pt-pt');
	const before = await stored(userId);
	expect(before.locale).toBe('pt-pt');

	await setEmailLocale(userId, 'pt-pt');
	expect(await stored(userId)).toEqual(before);

	await setEmailLocale(userId, 'en');
	expect((await stored(userId)).xmin).not.toBe(before.xmin);
});
