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
 *
 * Running Stripe subscriptions that go with an account (its own, and its team of one's) are
 * listed in the dry run, which calls nothing, and cancelled in Stripe after a deletion with
 * --delete, which then needs STRIPE_SECRET_KEY (test mode only): without it nothing is deleted.
 */
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import {
	AccountDeletionError,
	deleteAccount,
	formatPlan,
	planAccountDeletion,
	planRedeletion,
	redeleteFromHashes,
	type AccountDeletionPlan
} from './account-deletion.ts';
import { databaseUrlFromParts } from './settings-file.ts';
import { cancelAfterDeletion, testModeStripe } from './stripe-cancel.ts';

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

/**
 * The Stripe client a deletion with --delete needs when these plans hold running Stripe
 * subscriptions. Without a usable key the script stops before it deletes anything.
 */
function stripeFor(plans: AccountDeletionPlan[]) {
	if (!plans.some((plan) => plan.stripeSubscriptions.length > 0)) return null;
	const stripe = testModeStripe(process.env.STRIPE_SECRET_KEY);
	if (typeof stripe === 'string') {
		fail(`Nothing deleted. The Stripe subscriptions above must be cancelled: ${stripe}`);
	}
	return stripe;
}

/** After the deletion: cancels the subscriptions in Stripe and says which it could not. */
async function cancelInStripe(
	stripe: ReturnType<typeof stripeFor>,
	plans: AccountDeletionPlan[]
): Promise<void> {
	const ids = plans.flatMap((plan) => plan.stripeSubscriptions);
	if (ids.length === 0) return;
	const failed = stripe ? await cancelAfterDeletion(stripe, ids) : ids;
	console.log(`Cancelled ${ids.length - failed.length} Stripe subscription(s).`);
	if (failed.length) {
		console.error(`Cancel these in the Stripe dashboard: ${failed.join(', ')}`);
		code = 1;
	}
}

const dryRunStripe = (plans: AccountDeletionPlan[]) =>
	plans.some((plan) => plan.stripeSubscriptions.length > 0)
		? ' The Stripe subscriptions above would be cancelled; Stripe was not called.'
		: '';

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
					`Dry run, nothing deleted. ${plans.length} account(s) to delete again; add --delete.${dryRunStripe(plans)}`
				);
			}
		} else {
			const stripe = stripeFor(await planRedeletion(sql));
			const plans = await redeleteFromHashes(sql);
			for (const plan of plans) console.log(formatPlan(plan));
			console.log(`Deleted ${plans.length} account(s) again.`);
			await cancelInStripe(stripe, plans);
		}
	} else if (!values.delete) {
		const plan = await planAccountDeletion(sql, values.email!);
		console.log(formatPlan(plan));
		if (plan.refusals.length > 0) {
			console.log('Nothing deleted. Resolve the cases above first.');
			code = 1;
		} else {
			console.log(
				`Dry run, nothing deleted. Add --delete to delete the account.${dryRunStripe([plan])}`
			);
		}
	} else {
		const stripe = stripeFor([await planAccountDeletion(sql, values.email!)]);
		const plan = await deleteAccount(sql, values.email!);
		console.log(formatPlan(plan));
		console.log(`Deleted the account ${plan.account.id}.`);
		await cancelInStripe(stripe, [plan]);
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
