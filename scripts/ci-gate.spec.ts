import { describe, expect, it } from 'vitest';
import { gate, workflowRecord, type Api, type GateContext, type WorkflowRun } from './ci-gate';
// Responses of the REST API for this repository, trimmed to the fields the gate reads and a few
// more. `runs-green`: a pull request run and the push to main of the same commit, both green.
// `runs-failed`: the failed push to main of another commit. `artifacts-unit-report`: a run's
// artifact found by name; `artifacts-none`: a name with no artifact.
import artifactsNone from './fixtures/ci-gate/artifacts-none.json' with { type: 'json' };
import artifactsFound from './fixtures/ci-gate/artifacts-unit-report.json' with { type: 'json' };
import runsFailed from './fixtures/ci-gate/runs-failed.json' with { type: 'json' };
import runsGreen from './fixtures/ci-gate/runs-green.json' with { type: 'json' };

const REPOSITORY = 'Boathouse-Group/caderno';
const SHA = runsGreen.workflow_runs[0].head_sha;
const BLOB = 'aa0d72cc7df249541de7f323e858f48c7990979c';
const PUSH_RUN = 46566697849;
const PULL_REQUEST_RUN = 46565903353;
/** A run after both recorded ones: the run of the release tag that asks. */
const THIS_RUN = 46570000000;

const context: GateContext = {
	repository: REPOSITORY,
	sha: SHA,
	runId: THIS_RUN,
	workflowBlob: BLOB
};

/** The recorded artifact, renamed to the record of `blob`. */
function recordOf(blob: string) {
	return {
		total_count: 1,
		artifacts: artifactsFound.artifacts.map((artifact) => ({
			...artifact,
			name: workflowRecord(blob)
		}))
	};
}

/** An API that answers the runs of the commit with `runs` and records `blob` on the runs in `recorded`. */
function api(
	runs: { total_count?: number; workflow_runs: WorkflowRun[] },
	recorded: number[] = [],
	blob = BLOB
) {
	const paths: string[] = [];
	const call: Api = (path) => {
		paths.push(path);
		if (path.startsWith(`repos/${REPOSITORY}/actions/workflows/ci.yml/runs?`)) {
			return Promise.resolve(runs);
		}
		const match = /^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/artifacts\?name=(.+)$/.exec(path);
		if (match) {
			const found = recorded.includes(Number(match[1])) && match[2] === workflowRecord(blob);
			return Promise.resolve(found ? recordOf(blob) : artifactsNone);
		}
		return Promise.reject(new Error(`unexpected path ${path}`));
	};
	return { call, paths };
}

/** The recorded runs, each changed by `change`. */
function changed(change: (run: WorkflowRun) => Partial<WorkflowRun>) {
	return { workflow_runs: runsGreen.workflow_runs.map((run) => ({ ...run, ...change(run) })) };
}

describe('the CI gate', () => {
	it('accepts the newest green run when it ran the same ci.yml', async () => {
		const { call, paths } = api(runsGreen, [PUSH_RUN]);
		const verdict = await gate(context, call);
		expect(verdict.tested).toBe(true);
		expect(verdict.message).toContain(`runs/${PUSH_RUN}`);
		expect(paths).toEqual([
			`repos/${REPOSITORY}/actions/workflows/ci.yml/runs?head_sha=${SHA}&per_page=100`,
			`repos/${REPOSITORY}/actions/runs/${PUSH_RUN}/artifacts?name=ci-workflow-${BLOB}`
		]);
	});

	it('refuses when only an older run ran the same ci.yml', async () => {
		const verdict = await gate(context, api(runsGreen, [PULL_REQUEST_RUN]).call);
		expect(verdict.tested).toBe(false);
		expect(verdict.message).toContain('ran another ci.yml');
	});

	it('refuses a green run of another ci.yml', async () => {
		const verdict = await gate(context, api(runsGreen, [PUSH_RUN], 'b'.repeat(40)).call);
		expect(verdict.tested).toBe(false);
	});

	it('refuses when any finished run of the commit failed, even an older one', async () => {
		const runs = changed((run) => (run.id === PULL_REQUEST_RUN ? { conclusion: 'failure' } : {}));
		const verdict = await gate(context, api(runs, [PUSH_RUN, PULL_REQUEST_RUN]).call);
		expect(verdict).toEqual({
			tested: false,
			message: `https://github.com/${REPOSITORY}/actions/runs/${PULL_REQUEST_RUN} on ${SHA} concluded failure: every check runs.`
		});
	});

	it('refuses a commit whose only run failed', async () => {
		const sha = runsFailed.workflow_runs[0].head_sha;
		const verdict = await gate({ ...context, sha }, api(runsFailed).call);
		expect(verdict.tested).toBe(false);
		expect(verdict.message).toContain('concluded failure');
	});

	it('counts a timed out run as failed', async () => {
		const runs = changed((run) => (run.id === PULL_REQUEST_RUN ? { conclusion: 'timed_out' } : {}));
		expect((await gate(context, api(runs, [PUSH_RUN]).call)).tested).toBe(false);
	});

	it('leaves out a cancelled run', async () => {
		const runs = changed((run) => (run.id === PUSH_RUN ? { conclusion: 'cancelled' } : {}));
		const verdict = await gate(context, api(runs, [PULL_REQUEST_RUN]).call);
		expect(verdict.tested).toBe(true);
		expect(verdict.message).toContain(`runs/${PULL_REQUEST_RUN}`);
	});

	it('leaves out this run, runs not finished and runs from a fork', async () => {
		const runs = changed((run) =>
			run.id === PUSH_RUN
				? { id: THIS_RUN, html_url: 'this run' }
				: { head_repository: { full_name: 'someone/caderno' } }
		);
		const notFinished = changed(() => ({ status: 'in_progress', conclusion: null }));
		for (const page of [runs, notFinished]) {
			const verdict = await gate(context, api(page, [PUSH_RUN, PULL_REQUEST_RUN, THIS_RUN]).call);
			expect(verdict.tested).toBe(false);
			expect(verdict.message).toContain('No finished run');
		}
	});

	it('refuses while a run of the commit is running again', async () => {
		const runs = changed((run) =>
			run.id === PULL_REQUEST_RUN ? { status: 'in_progress', conclusion: null, run_attempt: 2 } : {}
		);
		const verdict = await gate(context, api(runs, [PUSH_RUN]).call);
		expect(verdict.tested).toBe(false);
		expect(verdict.message).toContain('is running again');
	});

	it('leaves out a first attempt that is still running', async () => {
		const runs = changed((run) =>
			run.id === PULL_REQUEST_RUN ? { status: 'in_progress', conclusion: null } : {}
		);
		expect((await gate(context, api(runs, [PUSH_RUN]).call)).tested).toBe(true);
	});

	it('refuses when the runs of the commit fill more than one page', async () => {
		const verdict = await gate(context, api({ ...runsGreen, total_count: 101 }, [PUSH_RUN]).call);
		expect(verdict.tested).toBe(false);
		expect(verdict.message).toContain('more runs than one page');
	});

	it('leaves out runs of other events', async () => {
		const runs = changed(() => ({ event: 'workflow_dispatch' }));
		expect((await gate(context, api(runs, [PUSH_RUN]).call)).tested).toBe(false);
	});

	it('refuses when the blob of this run is unknown', async () => {
		const verdict = await gate({ ...context, workflowBlob: '' }, api(runsGreen, [PUSH_RUN]).call);
		expect(verdict.tested).toBe(false);
	});

	it('lets a failed lookup fail', async () => {
		const failing: Api = () => Promise.reject(new Error('GET: HTTP 502'));
		await expect(gate(context, failing)).rejects.toThrow('HTTP 502');
	});
});
