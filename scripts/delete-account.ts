/**
 * Deletes one account and everything in it, to answer a deletion request:
 *
 *   node --env-file-if-exists=.env scripts/delete-account.ts --email person@example.com
 *
 * Without --delete it only shows what would be deleted, what stays and what needs a decision
 * first. With --delete it deletes, in one transaction, unless a case needs a decision (a team
 * space's own account, an admin of the installation, the last admin of a team, folders others
 * accepted): then nothing changes and it exits with code 1. Needs DATABASE_URL, or the
 * DB_HOST variables of the Compose install. See wiki/operations/hosted-service.md.
 */
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import {
	AccountDeletionError,
	deleteAccount,
	formatPlan,
	planAccountDeletion
} from './account-deletion.ts';
import { databaseUrlFromParts } from './settings-file.ts';

const usage =
	'Usage: node --env-file-if-exists=.env scripts/delete-account.ts --email <address> [--delete]';

const { values } = parseArgs({
	options: {
		email: { type: 'string' },
		delete: { type: 'boolean', default: false },
		help: { type: 'boolean', default: false }
	}
});

function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

if (values.help) {
	console.log(usage);
	process.exit(0);
}
if (!values.email?.trim()) fail(`--email is needed.\n${usage}`);
const url = process.env.DATABASE_URL || databaseUrlFromParts(process.env);
if (!url) fail('DATABASE_URL is not set.');

const sql = postgres(url, { max: 1, onnotice: () => {} });
let code = 0;
try {
	if (!values.delete) {
		const plan = await planAccountDeletion(sql, values.email);
		console.log(formatPlan(plan));
		if (plan.refusals.length > 0) {
			console.log('Nothing deleted. Resolve the cases above first.');
			code = 1;
		} else {
			console.log('Dry run, nothing deleted. Add --delete to delete the account.');
		}
	} else {
		const plan = await deleteAccount(sql, values.email);
		console.log(formatPlan(plan));
		console.log(`Deleted the account ${plan.account.id}.`);
	}
} catch (err) {
	if (!(err instanceof AccountDeletionError)) throw err;
	if (err.plan) console.log(formatPlan(err.plan));
	console.error(err.plan ? 'Nothing deleted. Resolve the cases above first.' : err.message);
	code = 1;
} finally {
	await sql.end();
}
process.exit(code);
