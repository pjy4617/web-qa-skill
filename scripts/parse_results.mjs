#!/usr/bin/env node
/**
 * 테스트 결과 JSON을 qa-reviewer 입력 형식으로 정규화.
 *
 * 사용법:
 *   node scripts/parse_results.mjs \
 *     --vitest /tmp/vitest-results.json \
 *     --playwright /tmp/playwright-results.json \
 *     --coverage coverage/coverage-summary.json \
 *     --out /tmp/qa-input.json
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    vitest:     { type: 'string' },
    playwright: { type: 'string' },
    coverage:   { type: 'string' },
    out:        { type: 'string', default: '/tmp/qa-input.json' },
  },
});

function readJson(p) {
  if (!p || !existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    console.warn(`[parse] ${p} 파싱 실패: ${e.message}`);
    return null;
  }
}

function summarizeVitest(raw) {
  if (!raw) return null;
  const failures = [];
  for (const file of raw.testResults ?? []) {
    if (file.status === 'failed') {
      for (const t of file.assertionResults ?? []) {
        if (t.status === 'failed') {
          failures.push({
            source: 'vitest',
            file: file.name,
            test: t.title ?? t.fullName,
            error: (t.failureMessages ?? []).join('\n').slice(0, 1500),
          });
        }
      }
    }
  }
  return {
    total: raw.numTotalTests ?? 0,
    passed: raw.numPassedTests ?? 0,
    failed: raw.numFailedTests ?? 0,
    skipped: raw.numPendingTests ?? 0,
    duration_ms: raw.startTime && raw.endTime ? (raw.endTime - raw.startTime) : null,
    failures,
  };
}

function walkPlaywright(node, failures, flaky) {
  for (const suite of node.suites ?? []) walkPlaywright(suite, failures, flaky);
  for (const spec of node.specs ?? []) {
    for (const t of spec.tests ?? []) {
      for (const r of t.results ?? []) {
        if (r.status === 'failed' || r.status === 'timedOut' || r.status === 'interrupted') {
          failures.push({
            source: 'playwright',
            file: spec.file ?? spec.title,
            test: spec.title,
            error: (r.error?.message ?? 'unknown').slice(0, 1500),
            duration_ms: r.duration,
          });
        } else if (r.status === 'passed' && (r.retry ?? 0) > 0) {
          flaky.push({
            source: 'playwright',
            file: spec.file ?? spec.title,
            test: spec.title,
            retries: r.retry,
          });
        }
      }
    }
  }
}

function summarizePlaywright(raw) {
  if (!raw) return null;
  let total = 0, passed = 0, failed = 0, skipped = 0;
  const failures = [];
  const flaky = [];

  const walk = (node) => {
    for (const suite of node.suites ?? []) walk(suite);
    for (const spec of node.specs ?? []) {
      for (const t of spec.tests ?? []) {
        for (const r of t.results ?? []) {
          total++;
          if (r.status === 'passed' || r.status === 'expected') passed++;
          else if (r.status === 'skipped') skipped++;
          else failed++;
        }
      }
    }
  };
  walk(raw);
  walkPlaywright(raw, failures, flaky);

  return {
    total, passed, failed, skipped,
    duration_ms: raw.stats?.duration ?? null,
    failures, flaky,
  };
}

function summarizeCoverage(raw, thresholds = { lines: 80, functions: 80, branches: 70, statements: 80 }) {
  if (!raw?.total) return null;
  const t = raw.total;
  const pcts = {
    lines: t.lines?.pct ?? 0,
    functions: t.functions?.pct ?? 0,
    branches: t.branches?.pct ?? 0,
    statements: t.statements?.pct ?? 0,
  };
  const shortfall = [];
  for (const [k, target] of Object.entries(thresholds)) {
    if (pcts[k] < target) shortfall.push(`${k}: ${(pcts[k] - target).toFixed(2)}pct`);
  }
  return {
    ...pcts,
    meets_target: shortfall.length === 0,
    shortfall,
  };
}

const vitest = summarizeVitest(readJson(values.vitest));
const playwright = summarizePlaywright(readJson(values.playwright));
const coverage = summarizeCoverage(readJson(values.coverage));

const verdict =
  (vitest?.failed > 0 || playwright?.failed > 0) ? 'failed'
  : (coverage && !coverage.meets_target) ? 'warn'
  : (playwright?.flaky?.length > 0) ? 'warn'
  : 'passed';

const out = {
  verdict,
  summary: { vitest, playwright, coverage },
};

writeFileSync(values.out, JSON.stringify(out, null, 2));
console.log(`[parse] Wrote ${values.out}`);
console.log(`[parse] Verdict: ${verdict}`);
if (vitest) console.log(`[parse] Vitest: ${vitest.passed}/${vitest.total}`);
if (playwright) console.log(`[parse] Playwright: ${playwright.passed}/${playwright.total}`);
if (coverage) console.log(`[parse] Coverage: lines=${coverage.lines}% (target met: ${coverage.meets_target})`);
