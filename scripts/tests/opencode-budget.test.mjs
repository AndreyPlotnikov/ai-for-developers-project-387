import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const workflow = await readFile('.github/workflows/opencode.yml', 'utf8');
const match = workflow.match(/name: Enforce PR budget before every agent attempt[\s\S]*?script: \|\n((?: {12}.+\n|\n)+)/);
assert.ok(match, 'budget script is present in workflow');
const source = match[1].replace(/^ {12}/gm, '');
const execute = new Function('context', 'github', 'core', `return (async () => { ${source} })()`);

async function evaluate(runs, jobs = {}) {
  const outputs = {};
  const context = { payload: { pull_request: { number: 42 } }, repo: {}, runId: 99 };
  const listRuns = {}; const listJobs = {};
  const github = { rest: { actions: { listWorkflowRuns: listRuns, listJobsForWorkflowRun: listJobs } }, paginate: async (method, args) => method === listRuns ? runs : (jobs[args.run_id] || []) };
  await execute(context, github, { setOutput: (key, value) => { outputs[key] = value; }, info: () => {} });
  return outputs.reason;
}

const run = (id, run_attempt, title = 'pr-budget-42') => ({ id, run_attempt, display_title: title, status: 'completed' });
test('allows three attempts including cancelled and repeated runs', async () => {
  assert.equal(await evaluate([run(1, 2), run(99, 1)]), 'ok');
});
test('blocks a fourth attempt including reruns', async () => {
  assert.equal(await evaluate([run(1, 2), run(2, 1), run(99, 1)]), 'limit_exhausted');
});
test('does not charge another PR', async () => {
  assert.equal(await evaluate([run(1, 5, 'pr-budget-43'), run(99, 1)]), 'ok');
});
test('does not charge later jobs waiting behind the current job', async () => {
  const queued = (id) => ({ ...run(id, 1), status: 'in_progress' });
  assert.equal(await evaluate([queued(99), queued(100), queued(101), queued(102)]), 'ok');
  assert.equal(await evaluate([queued(99), queued(100), queued(101), queued(102)], {
    100: [{ name: 'opencode', status: 'completed' }],
    101: [{ name: 'opencode', status: 'completed' }],
    102: [{ name: 'opencode', status: 'completed' }],
  }), 'limit_exhausted');
});
test('fails closed if current run is missing', async () => {
  await assert.rejects(evaluate([run(1, 1)]), /missing from budget ledger/);
});

test('authorizes commands only for trusted users and non-fork PRs', async () => {
  const authorization = workflow.match(/name: Check command and repository permission[\s\S]*?script: \|\n((?: {12}.+\n|\n)+)/);
  assert.ok(authorization, 'authorization script is present in workflow');
  const script = authorization[1].replace(/^ {12}/gm, '');
  const runAuthorization = new Function('context', 'github', 'core', `return (async () => { ${script} })()`);
  async function authorize({ body = '/oc explain', permission = 'write', head, event = 'issue' } = {}) {
    const outputs = {};
    const payload = { comment: { body } };
    if (head !== undefined) {
      if (event === 'review') payload.pull_request = { number: 42 };
      else payload.issue = { number: 42, pull_request: {} };
    } else payload.issue = { number: 42 };
    const context = { payload, repo: { owner: 'owner', repo: 'repo' } };
    const github = { rest: {
      pulls: { get: async () => ({ data: { head: { repo: head === null ? null : { full_name: head } } } }) },
      repos: { getCollaboratorPermissionLevel: async () => ({ data: { permission } }) },
    } };
    context.payload.comment.user = { login: 'user' };
    await runAuthorization(context, github, { setOutput: (key, value) => { outputs[key] = value; } });
    return outputs.allowed;
  }
  assert.equal(await authorize(), true);
  assert.equal(await authorize({ permission: 'read' }), false);
  assert.equal(await authorize({ body: 'text /oc explain' }), 'false');
  assert.equal(await authorize({ head: 'owner/repo' }), true);
  assert.equal(await authorize({ head: 'fork/repo' }), 'false');
  assert.equal(await authorize({ head: null, event: 'review' }), 'false');
});

const reportMatch = workflow.match(/name: Report outcome without a model[\s\S]*?script: \|\n((?: {12}.+\n|\n)+)/);
assert.ok(reportMatch, 'report script is present in workflow');
const executeReport = new Function('context', 'github', 'process', `return (async () => { ${reportMatch[1].replace(/^ {12}/gm, '')} })()`);
// Mirrors the actions/github-script context: it has runId but no runAttempt.
async function report(payload, env) {
  let comment;
  const context = { payload, repo: { owner: 'owner', repo: 'repo' }, serverUrl: 'https://example.test', runId: 4 };
  const github = { rest: {
    pulls: { get: async () => { if (!payload.issue?.pull_request && !payload.pull_request) throw new Error('not a PR'); return { data: { head: { sha: 'abc123' } } }; } },
    issues: { createComment: async (value) => { comment = value; } },
  } };
  await executeReport(context, github, { env: { GITHUB_RUN_ATTEMPT: '2', ...env } });
  return comment;
}

test('reports a timed-out issue without trying to read it as a PR', async () => {
  const comment = await report({ issue: { number: 21 } }, { AGENT_REASON: 'timeout_or_killed' });
  assert.equal(comment.issue_number, 21);
  assert.match(comment.body, /timeout_or_killed/);
  assert.match(comment.body, /\(https:\/\/example\.test\/owner\/repo\/actions\/runs\/4\/attempts\/2\)/);
  assert.doesNotMatch(comment.body, /undefined/);
});

test('report job may comment on pull requests', () => {
  const job = workflow.match(/\n  report:\n[\s\S]*?\n    steps:/)?.[0];
  assert.ok(job);
  assert.match(job, /\n      issues: write\n/);
  assert.match(job, /\n      pull-requests: write\n/);
});

test('reports an exhausted PR budget with the head SHA', async () => {
  const comment = await report({ issue: { number: 21, pull_request: {} } }, { BUDGET: 'limit_exhausted' });
  assert.match(comment.body, /\*\*limit_exhausted\*\*/);
  assert.match(comment.body, /abc123/);
  assert.match(comment.body, /attempts\/2\)/);
});

test('reports a cancelled run as cancelled, not infra', async () => {
  assert.match(workflow, /name: Report outcome without a model[\s\S]*?\n {10}RESULT: \$\{\{ needs\.opencode\.result \}\}\n/);
  const comment = await report({ issue: { number: 21 } }, { RESULT: 'cancelled', SETUP: 'success', AGENT: 'cancelled' });
  assert.match(comment.body, /\*\*cancelled\*\*/);
});
