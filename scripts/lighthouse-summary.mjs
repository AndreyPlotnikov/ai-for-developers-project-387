#!/usr/bin/env node
// Turns a Lighthouse JSON report into a short summary for the audit agent.
// Each finding gets a stable fingerprint, so repeated runs find the same issue.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SCORED_MODES = new Set(['binary', 'numeric', 'metricSavings']);
const MAX_FINDINGS = 10;
const PASS_SCORE = 0.9;

export function summarize(lhr, { kind, appUrl, reason }) {
  const base = { kind, url: appUrl || null };
  if (!lhr) return { ...base, status: 'no_data', reason: reason || 'Отчёт Lighthouse не получен.' };
  if (lhr.runtimeError) {
    return { ...base, status: 'no_data', reason: `Lighthouse: ${lhr.runtimeError.code} ${lhr.runtimeError.message ?? ''}`.trim() };
  }
  const url = lhr.finalDisplayedUrl || lhr.finalUrl || lhr.requestedUrl || appUrl;
  const host = url ? new URL(url).host : 'unknown';
  const prefix = kind === 'training' ? 'training:lighthouse' : `lighthouse:${host}`;
  const categories = Object.fromEntries(
    Object.entries(lhr.categories ?? {}).map(([id, category]) => [id, category.score]),
  );
  const findings = Object.values(lhr.audits ?? {})
    .filter((audit) => SCORED_MODES.has(audit.scoreDisplayMode) && typeof audit.score === 'number' && audit.score < PASS_SCORE)
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id))
    .slice(0, MAX_FINDINGS)
    .map((audit) => ({
      fingerprint: `${prefix}:${audit.id}`,
      id: audit.id,
      title: audit.title,
      score: audit.score,
      displayValue: audit.displayValue ?? null,
      description: (audit.description ?? '').slice(0, 500),
    }));
  // Audits that failed to run are missing data, not passed checks.
  const erroredAudits = Object.values(lhr.audits ?? {})
    .filter((audit) => audit.scoreDisplayMode === 'error')
    .map((audit) => audit.id)
    .sort();
  return {
    ...base,
    status: 'ok',
    url,
    fetchTime: lhr.fetchTime ?? null,
    lighthouseVersion: lhr.lighthouseVersion ?? null,
    training: kind === 'training',
    categories,
    findings,
    erroredAudits,
  };
}

function main() {
  const [reportPath, outPath] = process.argv.slice(2);
  const kind = process.env.REPORT_KIND || 'live';
  let lhr = null;
  let reason = process.env.NO_DATA_REASON || '';
  if (!reason && existsSync(reportPath)) {
    try {
      lhr = JSON.parse(readFileSync(reportPath, 'utf8'));
    } catch (error) {
      reason = `Отчёт Lighthouse не читается: ${error.message}`;
    }
  }
  const summary = summarize(lhr, { kind, appUrl: process.env.APP_URL, reason });
  writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`status=${summary.status} findings=${summary.findings?.length ?? 0}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
