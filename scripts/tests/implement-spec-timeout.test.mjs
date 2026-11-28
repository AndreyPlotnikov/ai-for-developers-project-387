import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('timeout and forced kill both enable the snapshot', () => {
  const workflow = readFileSync('.github/workflows/opencode.yml', 'utf8');
  const match = workflow.match(/if \[\[ \$status -eq 124[\s\S]*?\n          fi/);
  assert.ok(match);
  assert.match(workflow, /steps\.agent\.outputs\.reason == 'timeout_or_killed'/);
  const dir = mkdtempSync(join(tmpdir(), 'status-'));
  try {
    for (const [status, expected] of [[124, 'timeout_or_killed'], [137, 'timeout_or_killed'], [1, 'agent_failed'], [0, 'ok']]) {
      const output = join(dir, String(status));
      const result = spawnSync('bash', ['-c', `status=$1\n${match[0]}`, 'bash', String(status)], { env: { ...process.env, GITHUB_OUTPUT: output } });
      assert.equal(result.status, 0);
      assert.equal(readFileSync(output, 'utf8').trim(), `reason=${expected}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
