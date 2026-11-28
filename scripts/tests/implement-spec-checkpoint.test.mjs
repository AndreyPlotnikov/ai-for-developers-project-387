import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';

const checkpoint = resolve('scripts/implement-spec-checkpoint.mjs');
function command(cwd, executable, args, env = {}) {
  return spawnSync(executable, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
}
function ok(result) { assert.equal(result.status, 0, result.stderr); return result.stdout.trim(); }

test('checkpoint survives an interrupted run and resumes the same branch and PR', () => {
  const dir = mkdtempSync(join(tmpdir(), 'checkpoint-'));
  try {
    const bin = join(dir, 'bin'); mkdirSync(bin);
    const state = join(dir, 'prs.json'); writeFileSync(state, '[]');
    const tokens = join(dir, 'tokens.log'); writeFileSync(tokens, '');
    writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node\nconst fs=require('fs'); const f=process.env.TEST_PR_STATE; if(['create','edit'].includes(process.argv[3])) fs.appendFileSync(process.env.TEST_TOKEN_LOG, process.argv[3]+' '+process.env.GH_TOKEN+'\\n'); const p=JSON.parse(fs.readFileSync(f)); if(process.argv[3]==='list') console.log(JSON.stringify(p)); else if(process.argv[3]==='create'){p.push({number:1,state:'OPEN',isDraft:true,baseRefName:'main',url:'https://example.test/pr/1',body:process.argv[process.argv.indexOf('--body')+1]}); fs.writeFileSync(f,JSON.stringify(p));} else if(process.argv[3]==='edit'){p[0].body=process.argv[process.argv.indexOf('--body')+1];fs.writeFileSync(f,JSON.stringify(p));} else process.exit(1);\n`, { mode: 0o755 });
    writeFileSync(join(bin, 'betterleaks'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const env = { PATH: `${bin}${delimiter}${process.env.PATH}`, TEST_PR_STATE: state, TEST_TOKEN_LOG: tokens, GH_TOKEN: 'actions-token' };
    const origin = join(dir, 'origin.git'); const first = join(dir, 'first'); const second = join(dir, 'second'); const prClone = join(dir, 'pr-clone');
    ok(command(dir, 'git', ['init', '--bare', origin]));
    ok(command(dir, 'git', ['init', '-b', 'main', first]));
    for (const args of [['config', 'user.email', 'test@example.test'], ['config', 'user.name', 'Test'], ['remote', 'add', 'origin', origin]]) ok(command(first, 'git', args));
    writeFileSync(join(first, 'file.txt'), 'base\n');
    for (const args of [['add', '.'], ['commit', '-m', 'base'], ['push', 'origin', 'main']]) ok(command(first, 'git', args));
    const runtime = join(first, '.implement-spec-runtime'); mkdirSync(runtime);
    copyFileSync(checkpoint, join(runtime, 'checkpoint.mjs'));
    writeFileSync(join(first, '.git', 'info', 'exclude'), '/.implement-spec-runtime/\n');
    // OpenCode V1 stores its App token as a Git extra header; gh must use it too.
    const header = `AUTHORIZATION: basic ${Buffer.from('x-access-token:app-token').toString('base64')}`;
    ok(command(first, 'git', ['config', '--local', 'http.https://github.com/.extraheader', header]));
    // An unrelated header after the token must not hide it.
    ok(command(first, 'git', ['config', '--local', '--add', 'http.https://github.com/.extraheader', 'X-Trace: 1']));
    ok(command(first, 'node', [join(runtime, 'checkpoint.mjs'), 'start', '42', 'main'], env));
    writeFileSync(join(first, 'file.txt'), 'first ticket\n');
    for (const args of [['add', 'file.txt'], ['commit', '-m', 'feat: first (#43)']]) ok(command(first, 'git', args));
    ok(command(first, 'node', [join(runtime, 'checkpoint.mjs'), 'checkpoint', '42', 'main'], env));
    // A short timeout terminates a process after the first checkpoint.
    writeFileSync(join(first, 'file.txt'), 'unfinished\n');
    const stopped = spawnSync(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeout: 50 });
    assert.equal(stopped.error?.code, 'ETIMEDOUT');
    ok(command(dir, 'git', ['clone', '-b', 'main', origin, second]));
    for (const args of [['config', 'user.email', 'test@example.test'], ['config', 'user.name', 'Test']]) ok(command(second, 'git', args));
    writeFileSync(join(second, 'unrelated.txt'), 'base advanced\n');
    for (const args of [['add', 'unrelated.txt'], ['commit', '-m', 'chore: advance base'], ['push', 'origin', 'main']]) ok(command(second, 'git', args));
    ok(command(second, 'node', [checkpoint, 'start', '42', 'main'], env));
    assert.equal(readFileSync(join(second, 'file.txt'), 'utf8'), 'first ticket\n');
    writeFileSync(join(second, 'file.txt'), 'second ticket\n');
    for (const args of [['add', 'file.txt'], ['commit', '-m', 'feat: second (#44)']]) ok(command(second, 'git', args));
    ok(command(second, 'node', [checkpoint, 'checkpoint', '42', 'main'], env));
    // The second clone has no App header and falls back to the environment token.
    assert.equal(readFileSync(tokens, 'utf8'), 'create app-token\nedit actions-token\n');
    const prs = JSON.parse(readFileSync(state));
    assert.equal(prs.length, 1);
    assert.match(prs[0].body, /Closes #42/);
    assert.match(prs[0].body, /Closes #43/);
    assert.match(prs[0].body, /Closes #44/);
    assert.match(ok(command(dir, 'git', ['--git-dir', origin, 'show', 'refs/heads/implement-spec/42:file.txt'])), /second ticket/);
    ok(command(dir, 'git', ['clone', '-b', 'implement-spec/42', origin, prClone]));
    ok(command(prClone, 'node', [checkpoint, 'start', '42', 'main'], env));
    assert.notEqual(command(first, 'node', [checkpoint, 'checkpoint', '42', 'main'], env).status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
