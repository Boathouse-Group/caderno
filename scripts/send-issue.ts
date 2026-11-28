/**
 * Queues an issue of an opt-in list (flow H) written by a person, in both languages:
 *
 *   node --env-file-if-exists=.env scripts/send-issue.ts --list news --pt issue.pt.md --en issue.en.md
 *
 * Without --send it only checks the files and prints who would get it. With --send it puts
 * the issue in `email_issue`; the app's email scheduler sends it within a minute, in each
 * person's language, once per person, with an unsubscribe link for that list. Needs only
 * DATABASE_URL. See wiki/features/emails.md.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { ISSUE_LISTS, parseIssueFile, type IssueList } from './issue-file.ts';

const usage =
	'Usage: node --env-file-if-exists=.env scripts/send-issue.ts --list news|releases --pt <file.md> --en <file.md> [--send]';

const { values } = parseArgs({
	options: {
		list: { type: 'string' },
		pt: { type: 'string' },
		en: { type: 'string' },
		send: { type: 'boolean', default: false },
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
const list = values.list as IssueList;
if (!ISSUE_LISTS.includes(list)) fail(`--list must be news or releases.\n${usage}`);
if (!values.pt || !values.en) fail(`Both languages are needed: --pt and --en.\n${usage}`);
const url = process.env.DATABASE_URL;
if (!url) fail('DATABASE_URL is not set.');

let content;
try {
	content = {
		'pt-pt': parseIssueFile(readFileSync(values.pt, 'utf8'), values.pt, process.env.ORIGIN),
		en: parseIssueFile(readFileSync(values.en, 'utf8'), values.en, process.env.ORIGIN)
	};
} catch (err) {
	fail(err instanceof Error ? err.message : String(err));
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
	const audience = list === 'releases' ? sql`p.releases` : sql`p.marketing`;
	const counts = await sql<{ locale: string; n: number }[]>`
		select p.locale, count(*)::int as n
		from email_preference p join "user" u on u.id = p.user_id
		where ${audience} and u.id not like 'team\\_%'
		group by p.locale`;
	const total = counts.reduce((sum, c) => sum + c.n, 0);
	console.log(`List: ${list}`);
	for (const [locale, text] of Object.entries(content)) {
		const n = counts.find((c) => c.locale === locale)?.n ?? 0;
		console.log(`  ${locale}: "${text.subject}", ${n} people`);
	}
	if (!values.send) {
		console.log(`Checked, nothing queued. ${total} people would get it. Add --send to queue it.`);
	} else {
		const [row] = await sql<{ id: string }[]>`
			insert into email_issue (list, content) values (${list}, ${sql.json(content)})
			returning id`;
		console.log(`Queued issue ${row.id} for ${total} people. The app sends it on its next tick.`);
	}
} finally {
	await sql.end();
}
