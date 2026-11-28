#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

function run(command, args, { allowFailure = false, env = process.env } = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    // Git and GitHub errors can include credentials. Do not print their output.
    throw new Error(`${command} failed (exit ${result.status})`);
  }
  return result;
}
const git = (...args) => run('git', args).stdout.trim();
const [action, issue, base = process.env.IMPLEMENT_SPEC_BASE] = process.argv.slice(2);
if (!['start', 'checkpoint'].includes(action) || !/^[1-9][0-9]*$/.test(issue || '') || !base || !/^[A-Za-z0-9._/-]+$/.test(base)) {
  throw new Error('Usage: node scripts/implement-spec-checkpoint.mjs start|checkpoint SPEC_ISSUE [BASE]');
}
// OpenCode V1 configures Git with its GitHub App token. Use the same token for gh
// so the PR author is the agent App, which the independent review accepts.
// Without that header (e.g. the smoke workflow), keep the environment GH_TOKEN.
function ghEnv() {
  const headers = run('git', ['config', '--get-all', 'http.https://github.com/.extraheader'], { allowFailure: true }).stdout.split('\n');
  const tokens = headers.map((header) => header.match(/^AUTHORIZATION: basic ([A-Za-z0-9+/=]+)$/i)?.[1])
    .map((encoded) => encoded && Buffer.from(encoded, 'base64').toString('utf8').match(/^x-access-token:(\S+)$/)?.[1])
    .filter(Boolean);
  // Git sends every extra header; more than one token is ambiguous.
  if (new Set(tokens).size > 1) throw new Error('Several GitHub tokens are configured in http.extraheader');
  return tokens.length ? { ...process.env, GH_TOKEN: tokens[0] } : process.env;
}
const gh = (args) => run('gh', args, { env: ghEnv() });
const branch = `implement-spec/${issue}`;
const ref = `refs/heads/${branch}`;
const remoteRef = `refs/remotes/origin/${branch}`;
function fetchRemote() {
  const result = run('git', ['ls-remote', '--exit-code', '--heads', 'origin', ref], { allowFailure: true });
  if (result.status === 2) return false;
  if (result.status !== 0) throw new Error('Cannot inspect remote branch');
  git('fetch', '--no-tags', 'origin', `+${ref}:${remoteRef}`);
  return true;
}
function prs() {
  return JSON.parse(gh(['pr', 'list', '--head', branch, '--state', 'all', '--limit', '100', '--json', 'number,state,baseRefName,url,isDraft,body']).stdout);
}
function validatePrs(items) {
  if (items.some((pr) => pr.state !== 'OPEN' || pr.baseRefName !== base || !pr.isDraft) || items.length > 1) {
    throw new Error('Existing PR is closed, is not a draft, has another base, or is ambiguous; resolve it manually');
  }
}
git('fetch', '--no-tags', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`);
const exists = fetchRemote();
const existing = prs();
validatePrs(existing);
if (action === 'start') {
  if (run('git', ['diff', '--quiet'], { allowFailure: true }).status !== 0 || run('git', ['diff', '--cached', '--quiet'], { allowFailure: true }).status !== 0) {
    throw new Error('Commit or preserve tracked changes before starting');
  }
  if (existing.length && !exists) throw new Error('PR exists but its branch is missing');
  const localExists = run('git', ['show-ref', '--verify', '--quiet', ref], { allowFailure: true }).status === 0;
  if (localExists) {
    if (!exists || git('branch', '--show-current') !== branch || git('rev-parse', 'HEAD') !== git('rev-parse', remoteRef)) {
      throw new Error('Local integration branch differs from the remote; inspect it before continuing');
    }
  } else {
    git('checkout', '-b', branch, exists ? remoteRef : `refs/remotes/origin/${base}`);
  }
  console.log(`Using ${branch}${exists ? ' (resumed)' : ' (new)'}`);
} else {
  if (git('symbolic-ref', '--quiet', '--short', 'HEAD') !== branch) throw new Error(`Checkout ${branch} first`);
  if (git('rev-list', '--count', `refs/remotes/origin/${base}..HEAD`) === '0') throw new Error('No completed commits to publish');
  if (exists && run('git', ['merge-base', '--is-ancestor', remoteRef, 'HEAD'], { allowFailure: true }).status !== 0) {
    throw new Error('Remote branch advanced or diverged; reconcile before publishing');
  }
  run('betterleaks', ['git', '--no-banner', '--redact', '--log-opts', `refs/remotes/origin/${base}..HEAD`]);
  git('push', 'origin', `HEAD:${ref}`);
  const tickets = new Set(git('log', '--format=%s', `refs/remotes/origin/${base}..HEAD`).split('\n').map((subject) => subject.match(/\(#([1-9][0-9]*)\)\s*$/)?.[1]).filter((number) => number && number !== issue));
  const markerStart = '<!-- implement-spec-tickets:start -->';
  const markerEnd = '<!-- implement-spec-tickets:end -->';
  const managed = `${markerStart}\nCloses #${issue}${[...tickets].map((number) => `\nCloses #${number}`).join('')}\n${markerEnd}`;
  if (!existing.length) {
    gh(['pr', 'create', '--draft', '--base', base, '--head', branch, '--title', `Implement spec #${issue}`, '--body', `Work in progress. Ticket commits are published as checkpoints.\n\n${managed}`]);
  } else {
    const body = existing[0].body || '';
    const start = body.indexOf(markerStart);
    const end = body.indexOf(markerEnd);
    if ((start === -1) !== (end === -1) || (start !== -1 && (end < start || body.indexOf(markerStart, start + 1) !== -1 || body.indexOf(markerEnd, end + 1) !== -1))) {
      throw new Error('PR checkpoint markers are malformed; resolve them manually');
    }
    const updated = start === -1 ? `${body}\n\n${managed}` : `${body.slice(0, start)}${managed}${body.slice(end + markerEnd.length)}`;
    gh(['pr', 'edit', String(existing[0].number), '--body', updated]);
  }
  const confirmed = prs();
  validatePrs(confirmed);
  if (confirmed.length !== 1) throw new Error('Branch was pushed but draft PR was not confirmed; rerun checkpoint');
  console.log(`Checkpoint published: ${confirmed[0].url}`);
}
