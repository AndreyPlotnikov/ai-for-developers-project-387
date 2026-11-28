import { readFileSync } from 'node:fs';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const body = event.comment?.body || '';
if (/\/implement-spec(?=\s|$)/i.test(body)) {
  process.stdout.write(`${body}\n\nFor this implement-spec request, follow docs/agents/implement-spec-actions.md. Its checkpoint instructions apply throughout this GitHub Actions run, including before your final response.\n`);
}
