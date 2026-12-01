/**
 * Decides in CI's `gate` job whether a commit already passed every check in an earlier run, so
 * that a push to `main` or a release tag skips the tests
 * ([decision 0140](../wiki/decisions/0140-ci-trusts-only-a-current-green-run-of-the-same-workflow.md)).
 * Run as `node scripts/ci-gate.ts` with `GH_TOKEN` (`actions: read`), `WORKFLOW_BLOB` (the git
 * blob of `ci.yml` in this run) and GitHub's own variables. Writes `tested=true` or
 * `tested=false` to `GITHUB_OUTPUT`. Any failure gives `tested=false`: every check runs.
 */
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A workflow run, as `GET /repos/{owner}/{repo}/actions/workflows/{id}/runs` gives it. */
export interface WorkflowRun {
	id: number;
	event: string;
	status: string | null;
	conclusion: string | null;
	run_attempt: number;
	html_url: string;
	head_repository: { full_name: string } | null;
}

/** A GET on the REST API: the path after the API's base URL, and the parsed JSON. */
export type Api = (path: string) => Promise<unknown>;

export interface GateContext {
	/** `owner/repo`. */
	repository: string;
	/** The commit of this run. */
	sha: string;
	/** This run, which never counts for itself. */
	runId: number;
	/** The git blob of `ci.yml` in this run; empty when unknown. */
	workflowBlob: string;
}

export interface Verdict {
	tested: boolean;
	message: string;
}

/** The artifact each run uploads to record the blob of the `ci.yml` it ran. */
export function workflowRecord(blob: string): string {
	return `ci-workflow-${blob}`;
}

/** Conclusions that say nothing about the code: a run stopped or not started. */
const NO_VERDICT = new Set(['cancelled', 'skipped']);

/** The events whose runs test the commit itself (a pull request's jobs check out its head). */
const EVENTS = new Set(['push', 'pull_request']);

/**
 * Whether the commit passed every check in an earlier run. The finished runs of `ci.yml` on the
 * commit, from this repository, on a push or a pull request, cancelled ones aside, must all have
 * succeeded; the newest of them must have run the same `ci.yml` as this run. A run that is
 * running again was finished before, possibly as a failure, so it refuses. A first attempt still
 * running is left out: a release pushes `main` and its tag together.
 */
export async function gate(context: GateContext, api: Api): Promise<Verdict> {
	const { repository, sha, runId, workflowBlob } = context;
	const page = (await api(
		`repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`
	)) as { total_count: number; workflow_runs: WorkflowRun[] };
	if (page.total_count > page.workflow_runs.length) {
		return {
			tested: false,
			message: `${sha} has more runs than one page lists: every check runs.`
		};
	}
	const ours = page.workflow_runs.filter(
		(run) =>
			run.id !== runId && run.head_repository?.full_name === repository && EVENTS.has(run.event)
	);
	const rerun = ours.find((run) => run.status !== 'completed' && run.run_attempt > 1);
	if (rerun) {
		return {
			tested: false,
			message: `${rerun.html_url} on ${sha} is running again: every check runs.`
		};
	}
	const runs = ours.filter(
		(run) => run.status === 'completed' && !NO_VERDICT.has(run.conclusion ?? '')
	);
	if (runs.length === 0) {
		return { tested: false, message: `No finished run of ${sha}: every check runs.` };
	}
	const failed = runs.find((run) => run.conclusion !== 'success');
	if (failed) {
		return {
			tested: false,
			message: `${failed.html_url} on ${sha} concluded ${failed.conclusion}: every check runs.`
		};
	}
	const newest = runs.reduce((a, b) => (b.id > a.id ? b : a));
	if (!workflowBlob) {
		return {
			tested: false,
			message: 'The blob of ci.yml in this run is unknown: every check runs.'
		};
	}
	const record = workflowRecord(workflowBlob);
	const artifacts = (await api(
		`repos/${repository}/actions/runs/${newest.id}/artifacts?name=${record}`
	)) as { total_count: number };
	if (artifacts.total_count === 0) {
		return {
			tested: false,
			message: `${newest.html_url} ran another ci.yml than this run (no ${record}): every check runs.`
		};
	}
	return {
		tested: true,
		message: `${sha} passed every check in ${newest.html_url}: the tests do not run again.`
	};
}

/** The REST API with the workflow's token. */
function githubApi(token: string, base: string): Api {
	return async (apiPath) => {
		const response = await fetch(`${base}/${apiPath}`, {
			headers: {
				accept: 'application/vnd.github+json',
				authorization: `Bearer ${token}`,
				'x-github-api-version': '2022-11-28'
			}
		});
		if (!response.ok) throw new Error(`GET ${apiPath}: HTTP ${response.status}`);
		return (await response.json()) as unknown;
	};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const environment = process.env;
	let verdict: Verdict;
	try {
		verdict = await gate(
			{
				repository: environment.GITHUB_REPOSITORY ?? '',
				sha: environment.GITHUB_SHA ?? '',
				runId: Number(environment.GITHUB_RUN_ID),
				workflowBlob: environment.WORKFLOW_BLOB ?? ''
			},
			githubApi(environment.GH_TOKEN ?? '', environment.GITHUB_API_URL ?? 'https://api.github.com')
		);
		console.log(`::notice::${verdict.message}`);
	} catch (error) {
		verdict = { tested: false, message: '' };
		console.log(
			`::warning::The lookup of an earlier green run failed: every check runs. ${String(error)}`
		);
	}
	if (environment.GITHUB_OUTPUT) {
		appendFileSync(environment.GITHUB_OUTPUT, `tested=${verdict.tested}\n`);
	}
}
