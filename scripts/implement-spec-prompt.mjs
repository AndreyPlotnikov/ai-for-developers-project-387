import { readFileSync } from 'node:fs';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const body = event.comment?.body || '';
// Accept "/implement-spec" and prose such as "run the implement-spec skill",
// but not paths or branch names like docs/agents/implement-spec-actions.md.
if (/(?<![\w./-])\/?implement-spec(?![\w/.-]*[\w/])/i.test(body)) {
  process.stdout.write(`${body}\n\nIf this comment asks you to run implement-spec, follow docs/agents/implement-spec-actions.md. Its checkpoint instructions apply throughout this GitHub Actions run, including before your final response. Otherwise ignore this note.\n`);
}
