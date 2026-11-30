/**
 * Deletes one account and everything in it, to answer a deletion request:
 *
 *   node --env-file-if-exists=.env scripts/delete-account.ts --email person@example.com
 *
 * Without --delete it only shows what would be deleted, what stays and what needs a decision
 * first. With --delete it deletes, in one transaction, unless a case needs a decision (a team
 * space's own account, an admin of the installation, the only admin of a team with other
 * members): then nothing changes and it exits with code 1. Folders other people accepted go
 * with the account, and so does a team where it is the only member. Needs DATABASE_URL, or the
 * DB_HOST variables of the Compose install. See wiki/operations/hosted-service.md.
 *
 * After a backup restore, with the table of deleted accounts loaded back from before it:
 *
 *   node --env-file-if-exists=.env scripts/delete-account.ts --redelete-from-hashes [--delete]
 *
 * deletes again every account whose id hash is in that table, the same way, in one
 * transaction.
 */
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import {
	AccountDeletionError,
	deleteAccount,
	formatPlan,
	planAccountDeletion,
	planRedeletion,
	redeleteFromHashes
} from './account-deletion.ts';
import { databaseUrlFromParts } from './settings-file.ts';

const usage = [
	'Usage: node --env-file-if-exists=.env scripts/delete-account.ts --email <address> [--delete]',
	'       node --env-file-if-exists=.env scripts/delete-account.ts --redelete-from-hashes [--delete]'
].join('\n');

const { values } = parseArgs({
	options: {
		email: { type: 'string' },
		'redelete-from-hashes': { type: 'boolean', default: false },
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
const redelete = values['redelete-from-hashes'];
if (redelete && values.email)
	fail(`--email and --redelete-from-hashes do not go together.\n${usage}`);
if (!redelete && !values.email?.trim()) fail(`--email is needed.\n${usage}`);
const url = process.env.DATABASE_URL || databaseUrlFromParts(process.env);
if (!url) fail('DATABASE_URL is not set.');

const sql = postgres(url, { max: 1, onnotice: () => {} });
let code = 0;
try {
	if (redelete) {
		if (!values.delete) {
			const plans = await planRedeletion(sql);
			for (const plan of plans) console.log(formatPlan(plan));
			if (plans.some((plan) => plan.refusals.length > 0)) {
				console.log('Nothing deleted. Resolve the cases above first.');
				code = 1;
			} else {
				console.log(
					`Dry run, nothing deleted. ${plans.length} account(s) to delete again; add --delete.`
				);
			}
		} else {
			const plans = await redeleteFromHashes(sql);
			for (const plan of plans) console.log(formatPlan(plan));
			console.log(`Deleted ${plans.length} account(s) again.`);
		}
	} else if (!values.delete) {
		const plan = await planAccountDeletion(sql, values.email!);
		console.log(formatPlan(plan));
		if (plan.refusals.length > 0) {
			console.log('Nothing deleted. Resolve the cases above first.');
			code = 1;
		} else {
			console.log('Dry run, nothing deleted. Add --delete to delete the account.');
		}
	} else {
		const plan = await deleteAccount(sql, values.email!);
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
