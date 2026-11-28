import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
const script = resolve('scripts/implement-spec-snapshot.mjs');

test('snapshot includes tracked diffs only and refuses a failed secret scan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'snapshot-'));
  try {
    const repo = join(dir, 'repo'); const bin = join(dir, 'bin'); mkdirSync(repo); mkdirSync(bin);
    const run = (cmd, args, env = {}) => spawnSync(cmd, args, { cwd: repo, encoding: 'utf8', env: { ...process.env, ...env } });
    for (const args of [['init', '-b', 'main'], ['config', 'user.name', 'Test'], ['config', 'user.email', 'test@example.test']]) assert.equal(run('git', args).status, 0);
    writeFileSync(join(repo, 'a.txt'), 'before\n');
    writeFileSync(join(repo, 'page[1].ts'), 'before\n');
    for (const args of [['add', 'a.txt', 'page[1].ts'], ['commit', '-m', 'base']]) assert.equal(run('git', args).status, 0);
    writeFileSync(join(repo, 'a.txt'), 'after\n');
    writeFileSync(join(repo, 'page[1].ts'), 'literal filename change\n');
    mkdirSync(join(repo, 'node_modules')); writeFileSync(join(repo, 'node_modules', 'secret'), 'ignored\n');
    writeFileSync(join(bin, 'betterleaks'), '#!/bin/sh\nexit "${TEST_SCAN_STATUS:-0}"\n', { mode: 0o755 });
    const output = join(dir, 'output'); writeFileSync(output, '');
    const env = { GITHUB_WORKSPACE: repo, RUNNER_TEMP: dir, GITHUB_OUTPUT: output, PATH: `${bin}${delimiter}${process.env.PATH}` };
    const first = run('node', [script], env);
    assert.equal(first.status, 0, first.stderr);
    const path = readFileSync(output, 'utf8').trim().slice(5);
    const patch = readFileSync(join(path, 'worktree-1-unstaged.patch'), 'utf8');
    assert.match(patch, /\+after/); assert.match(patch, /\+literal filename change/); assert.doesNotMatch(patch, /node_modules|ignored/);
    rmSync(path, { recursive: true }); writeFileSync(output, '');
    assert.notEqual(run('node', [script], { ...env, TEST_SCAN_STATUS: '1' }).status, 0);
    assert.equal(readFileSync(output, 'utf8'), '');
    assert.equal(readdirSync(dir).filter((name) => name.startsWith('implement-spec-diff-')).length, 0);
    writeFileSync(join(repo, 'a.txt'), 'staged\n');
    assert.equal(run('git', ['add', 'a.txt']).status, 0);
    writeFileSync(join(repo, 'a.txt'), 'before\n');
    assert.equal(run('node', [script], env).status, 0);
    const resumed = readFileSync(output, 'utf8').trim().slice(5);
    assert.match(readFileSync(join(resumed, 'worktree-1-staged.patch'), 'utf8'), /\+staged/);
    assert.match(readFileSync(join(resumed, 'worktree-1-unstaged.patch'), 'utf8'), /\+before/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('refuses to upload a misleading patch for an unresolved merge', () => {
  const dir = mkdtempSync(join(tmpdir(), 'conflict-'));
  try {
    const repo = join(dir, 'repo'); const bin = join(dir, 'bin'); mkdirSync(repo); mkdirSync(bin);
    const run = (cmd, args, env = {}) => spawnSync(cmd, args, { cwd: repo, encoding: 'utf8', env: { ...process.env, ...env } });
    for (const args of [['init', '-b', 'main'], ['config', 'user.name', 'Test'], ['config', 'user.email', 'test@example.test']]) assert.equal(run('git', args).status, 0);
    writeFileSync(join(repo, 'a.txt'), 'base\n');
    for (const args of [['add', 'a.txt'], ['commit', '-m', 'base'], ['checkout', '-b', 'other']]) assert.equal(run('git', args).status, 0);
    writeFileSync(join(repo, 'a.txt'), 'other\n');
    for (const args of [['add', 'a.txt'], ['commit', '-m', 'other'], ['checkout', 'main']]) assert.equal(run('git', args).status, 0);
    writeFileSync(join(repo, 'a.txt'), 'main\n');
    for (const args of [['add', 'a.txt'], ['commit', '-m', 'main']]) assert.equal(run('git', args).status, 0);
    assert.notEqual(run('git', ['merge', 'other']).status, 0);
    writeFileSync(join(bin, 'betterleaks'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const output = join(dir, 'output'); writeFileSync(output, '');
    const result = run('node', [script], { GITHUB_WORKSPACE: repo, RUNNER_TEMP: dir, GITHUB_OUTPUT: output, PATH: `${bin}${delimiter}${process.env.PATH}` });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unresolved merge/);
    assert.equal(readFileSync(output, 'utf8'), '');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
