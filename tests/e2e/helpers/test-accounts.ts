import postgres from 'postgres';

/**
 * The accounts the end-to-end tests create: their addresses start with `e2e-` (on
 * `example.test` or the test provider's domain), and the pricing page's team trial uses
 * `pricing-team-…@example.test`. Team spaces whose members are all such accounts go with them.
 */
const TEST_ACCOUNT = `(email like 'e2e-%' or email like 'pricing-team-%@example.test')`;

export interface Cleanup {
	/** Accounts deleted, team spaces' own accounts included. */
	deleted: number;
	/** Accounts left in the database. */
	kept: number;
}

/**
 * Deletes the test accounts and everything that hangs off them, in one transaction: the rows
 * that reference them go by their foreign keys, and the rows that only hold their address
 * (shares and invitations addressed to them, remembered declines, sign-in links and codes)
 * go here, as `scripts/account-deletion.ts` does for one account. Other people's
 * connections through a test account's OAuth client are revoked, as deleting the client does.
 */
export function deleteTestAccounts(url: string): Promise<Cleanup> {
	return deleteAccountsWhere(url, TEST_ACCOUNT);
}

/**
 * The same cleanup for the accounts a SQL condition on `"user"` selects. The condition is
 * written by the caller, never taken from input.
 */
export async function deleteAccountsWhere(url: string, condition: string): Promise<Cleanup> {
	const client = postgres(url, { max: 1, onnotice: () => {} });
	try {
		return await client.begin(async (tx) => {
			if (!(await tx`select to_regclass('"user"') as t`)[0].t) return { deleted: 0, kept: 0 };
			await tx`create temporary table doomed (id text primary key, em text) on commit drop`;
			await tx.unsafe(`insert into doomed select id, lower(email) from "user" where ${condition}`);
			// Team spaces with no member outside the test accounts.
			await tx`
				insert into doomed
				select t.owner_user_id, lower(u.email) from team t join "user" u on u.id = t.owner_user_id
				where not exists (
					select 1 from team_member m
					where m.team_id = t.id and m.user_id not in (select id from doomed)
				)
				on conflict do nothing`;
			await tx`
				update connection set status = 'revoked', revoked_at = now(), pending_session_id = null,
					updated_at = now()
				where client_id in (select client_id from oauth_client where user_id in (select id from doomed))
					and user_id not in (select id from doomed) and kind = 'oauth' and status <> 'revoked'`;
			await tx`delete from share where lower(grantee_email) in (select em from doomed)`;
			await tx`delete from share_decline where lower(grantee_email) in (select em from doomed)`;
			await tx`delete from team_invitation where lower(email) in (select em from doomed)`;
			await tx`
				delete from verification v using doomed d
				where position('"' || d.em || '"' in lower(v.value)) > 0
					or v.identifier = 'sign-in-otp-' || d.em`;
			await tx`
				delete from admin_action
				where target_user_id in (select id from doomed) or actor_id in (select id from doomed)`;
			const deleted = await tx`delete from "user" where id in (select id from doomed) returning 1`;
			const [kept] = await tx<{ n: number }[]>`select count(*)::int as n from "user"`;
			return { deleted: deleted.length, kept: kept.n };
		});
	} finally {
		await client.end();
	}
}
