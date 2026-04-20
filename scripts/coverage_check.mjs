#!/usr/bin/env node
/**
 * 커버리지 summary JSON을 읽어 임계치 미달 파일을 보고.
 *
 * 사용법:
 *   node scripts/coverage_check.mjs --summary coverage/coverage-summary.json \
 *     --lines 80 --functions 80 --branches 70
 */

import { readFileSync, existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    summary:   { type: 'string', default: 'coverage/coverage-summary.json' },
    lines:     { type: 'string', default: '80' },
    functions: { type: 'string', default: '80' },
    branches:  { type: 'string', default: '70' },
    statements:{ type: 'string', default: '80' },
    top:       { type: 'string', default: '10' },
  },
});

if (!existsSync(values.summary)) {
  console.error(`[coverage] summary not found: ${values.summary}`);
  console.error('  npm run test -- --coverage 먼저 실행하세요.');
  process.exit(1);
}

const data = JSON.parse(readFileSync(values.summary, 'utf8'));
const thresholds = {
  lines: Number(values.lines),
  functions: Number(values.functions),
  branches: Number(values.branches),
  statements: Number(values.statements),
};

const t = data.total;
console.log('\n=== Coverage Totals ===');
console.log(`  lines:      ${t.lines.pct.toFixed(2)}% ${t.lines.pct >= thresholds.lines ? '✓' : '✗'} (target ${thresholds.lines})`);
console.log(`  functions:  ${t.functions.pct.toFixed(2)}% ${t.functions.pct >= thresholds.functions ? '✓' : '✗'} (target ${thresholds.functions})`);
console.log(`  branches:   ${t.branches.pct.toFixed(2)}% ${t.branches.pct >= thresholds.branches ? '✓' : '✗'} (target ${thresholds.branches})`);
console.log(`  statements: ${t.statements.pct.toFixed(2)}% ${t.statements.pct >= thresholds.statements ? '✓' : '✗'} (target ${thresholds.statements})`);

// 파일별 부족분 top-N
const files = Object.entries(data)
  .filter(([k]) => k !== 'total')
  .map(([file, cov]) => ({
    file,
    lines_pct: cov.lines?.pct ?? 0,
    functions_pct: cov.functions?.pct ?? 0,
    branches_pct: cov.branches?.pct ?? 0,
  }))
  .filter(f => f.lines_pct < thresholds.lines)
  .sort((a, b) => a.lines_pct - b.lines_pct)
  .slice(0, Number(values.top));

if (files.length > 0) {
  console.log(`\n=== Top ${files.length} files below lines threshold ===`);
  for (const f of files) {
    console.log(`  ${f.lines_pct.toFixed(1).padStart(5)}%  ${f.file}`);
  }
}

const fail =
  t.lines.pct < thresholds.lines ||
  t.functions.pct < thresholds.functions ||
  t.branches.pct < thresholds.branches ||
  t.statements.pct < thresholds.statements;

process.exit(fail ? 1 : 0);
