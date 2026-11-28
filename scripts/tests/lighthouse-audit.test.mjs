import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarize } from '../lighthouse-summary.mjs';

const lhr = {
  lighthouseVersion: '13.6.0',
  requestedUrl: 'https://app.example/',
  finalDisplayedUrl: 'https://app.example/',
  fetchTime: '2026-11-28T03:17:00.000Z',
  categories: { performance: { score: 0.5 }, seo: { score: 1 } },
  audits: {
    'render-blocking-resources': { id: 'render-blocking-resources', title: 'Blocking', score: 0.4, scoreDisplayMode: 'metricSavings', displayValue: '1 s' },
    'largest-contentful-paint': { id: 'largest-contentful-paint', title: 'LCP', score: 0.2, scoreDisplayMode: 'numeric' },
    'is-on-https': { id: 'is-on-https', title: 'HTTPS', score: 1, scoreDisplayMode: 'binary' },
    'diagnostics': { id: 'diagnostics', title: 'Info', score: null, scoreDisplayMode: 'informative' },
    'unused-javascript': { id: 'unused-javascript', title: 'Unused JS', score: 0, scoreDisplayMode: 'manual' },
    'image-alt': { id: 'image-alt', title: 'Alt', score: null, scoreDisplayMode: 'error' },
  },
};

test('summary keeps failed scored audits, worst first, with stable fingerprints', () => {
  const summary = summarize(lhr, { kind: 'live', appUrl: 'https://app.example/' });
  assert.equal(summary.status, 'ok');
  assert.deepEqual(summary.categories, { performance: 0.5, seo: 1 });
  assert.deepEqual(summary.findings.map((f) => f.fingerprint), [
    'lighthouse:app.example:largest-contentful-paint',
    'lighthouse:app.example:render-blocking-resources',
  ]);
  assert.deepEqual(summarize(lhr, { kind: 'live' }).findings, summary.findings);
  assert.deepEqual(summary.erroredAudits, ['image-alt']);
});

test('training findings are marked and never share fingerprints with live ones', () => {
  const report = JSON.parse(readFileSync('.github/audit/training-report.json', 'utf8'));
  const summary = summarize(report, { kind: 'training' });
  assert.equal(summary.training, true);
  assert.equal(summary.findings.length, 1);
  assert.match(summary.findings[0].fingerprint, /^training:lighthouse:/);
  assert.match(summary.findings[0].title, /УЧЕБНАЯ/);
});

test('missing or failed reports are no data, not a clean result', () => {
  assert.deepEqual(summarize(null, { kind: 'live', appUrl: 'https://app.example/', reason: 'down' }), {
    kind: 'live', url: 'https://app.example/', status: 'no_data', reason: 'down',
  });
  const failed = summarize({ runtimeError: { code: 'NO_FCP', message: 'blank' } }, { kind: 'live' });
  assert.equal(failed.status, 'no_data');
  assert.equal(failed.findings, undefined);
});

test('audit workflow runs at most daily, is bounded and has only the needed permissions', () => {
  const workflow = readFileSync('.github/workflows/lighthouse-audit.yml', 'utf8');
  assert.match(workflow, /\n {2}schedule:\n/);
  assert.match(workflow, /\n {2}workflow_dispatch:\n/);
  const crons = [...workflow.matchAll(/- cron: '([^']+)'/g)].map((m) => m[1]);
  assert.equal(crons.length, 1);
  const [minute, hour, dayOfMonth, month] = crons[0].split(' ');
  assert.ok(/^\d+$/.test(minute) && /^\d+$/.test(hour), 'one fixed time a day');
  assert.equal(dayOfMonth, '*');
  assert.equal(month, '*');
  assert.match(workflow, /concurrency:\n {2}group: lighthouse-audit\n {2}cancel-in-progress: false/);
  assert.match(workflow, /timeout-minutes: 25/);
  assert.match(workflow, /permissions: \{\}/);
  const jobPermissions = workflow.split('    permissions:\n')[1].split('    env:')[0];
  assert.deepEqual(jobPermissions.match(/^ {6}[\w-]+: \w+$/gm).map((l) => l.trim()), ['contents: read', 'issues: write']);
  assert.match(workflow, /retention-days: 30/);
  assert.match(readFileSync('.gitignore', 'utf8'), /^\/audit-report\/$/m);
});
