import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, appendFileSync, realpathSync } from 'node:fs';
import { join, relative, isAbsolute } from 'node:path';

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`${cmd} failed`);
  return result.stdout;
}
const root = realpathSync(process.env.GITHUB_WORKSPACE);
const destination = mkdtempSync(join(process.env.RUNNER_TEMP, 'implement-spec-diff-'));
try {
  const listing = run('git', ['worktree', 'list', '--porcelain'], root);
  const paths = listing.split('\n').filter((field) => field.startsWith('worktree ')).map((field) => field.slice(9));
  let count = 0;
  for (const path of paths) {
    const actual = realpathSync(path);
    const rel = relative(root, actual);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Worktree outside workspace; snapshot refused');
    if (run('git', ['diff', '--name-only', '--diff-filter=U', '-z'], actual)) throw new Error('unresolved merge; snapshot refused');
    const stages = [
      { name: 'staged', args: ['--cached'] },
      { name: 'unstaged', args: [] },
    ];
    const patches = [];
    for (const stage of stages) {
      const files = run('git', ['diff', '--no-renames', '--name-only', '-z', ...stage.args, '--'], actual).split('\0').filter(Boolean);
      const safe = files.filter((file) => !/(^|\/)(node_modules|\.git)(\/|$)/i.test(file) && !/(^|\/)(\.env[^/]*|[^/]+\.(pem|key|p12|pfx))$/i.test(file));
      if (safe.length !== files.length) throw new Error('Sensitive paths found; snapshot refused');
      if (safe.length) patches.push({ name: stage.name, content: run('git', ['diff', '--no-renames', '--binary', ...stage.args, '--', ...safe.map((file) => `:(literal)${file}`)], actual) });
    }
    if (!patches.length) continue;
    const head = run('git', ['rev-parse', 'HEAD'], actual).trim();
    count++;
    for (const patch of patches) writeFileSync(join(destination, `worktree-${count}-${patch.name}.patch`), patch.content, { mode: 0o600 });
    writeFileSync(join(destination, `worktree-${count}.txt`), `worktree=${rel || '.'}\nhead=${head}\n`, { mode: 0o600 });
  }
  if (!count) { rmSync(destination, { recursive: true, force: true }); process.exit(0); }
  run('betterleaks', ['dir', '--no-banner', '--redact', destination], root);
  appendFileSync(process.env.GITHUB_OUTPUT, `path=${destination}\n`);
} catch (error) {
  rmSync(destination, { recursive: true, force: true });
  console.error(`Snapshot refused: ${error.message}`);
  process.exitCode = 1;
}
