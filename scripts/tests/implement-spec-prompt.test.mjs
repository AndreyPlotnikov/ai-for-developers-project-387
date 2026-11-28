import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const script = resolve('scripts/implement-spec-prompt.mjs');

function prompt(body) {
  const dir = mkdtempSync(join(tmpdir(), 'prompt-'));
  try {
    const event = join(dir, 'event.json');
    writeFileSync(event, JSON.stringify({ comment: { body } }));
    const result = spawnSync('node', [script], { encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: event } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('adds checkpoint instructions to implement-spec requests', () => {
  for (const body of [
    '/oc /implement-spec #3',
    '/oc Выполни скилл implement-spec для спецификации #3',
    '/opencode run `implement-spec` for #3',
    '/oc Implement-Spec, spec #3',
  ]) {
    const output = prompt(body);
    assert.ok(output.startsWith(`${body}\n`), body);
    assert.match(output, /docs\/agents\/implement-spec-actions\.md/, body);
  }
});

test('leaves other comments to OpenCode defaults', () => {
  for (const body of [
    '/oc fix the typo',
    '/oc see docs/agents/implement-spec-actions.md',
    '/oc check branch implement-spec/3',
    '/oc look at scripts/implement-spec-checkpoint.mjs',
  ]) assert.equal(prompt(body), '', body);
});
