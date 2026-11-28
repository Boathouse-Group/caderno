import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/auth.schema.ts';
import { inviterByCode } from '#lib/server/plans/plans.ts';

/**
 * Who sent an invite link: `null` for an unknown code. The name is the one the person
 * chose; when it is empty or just their email, nothing is shown, so an address never leaks.
 */
export async function inviteLanding(code: string): Promise<{ inviterName: string | null } | null> {
	const inviterId = await inviterByCode(code);
	if (!inviterId) return null;
	const [row] = await db
		.select({ name: user.name, email: user.email })
		.from(user)
		.where(eq(user.id, inviterId));
	const name = row?.name.trim() ?? '';
	const shown = name && name !== row?.email && !name.includes('@') ? name : null;
	return { inviterName: shown };
}
