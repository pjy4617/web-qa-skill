#!/usr/bin/env node
/**
 * web-qa pipeline — Vitest + Playwright 통합 실행기
 *
 * 사용법:
 *   node scripts/pipeline.mjs --project-root /path/to/app
 *   node scripts/pipeline.mjs --project-root . --only vitest
 *   node scripts/pipeline.mjs --project-root . --only playwright --skip-build
 *   node scripts/pipeline.mjs --project-root . --coverage
 *
 * 출력:
 *   /tmp/vitest-results.json
 *   /tmp/playwright-results.json
 *   coverage/coverage-summary.json (--coverage 지정 시)
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    'project-root': { type: 'string', default: '.' },
    'only':         { type: 'string' }, // vitest | playwright | both(default)
    'coverage':     { type: 'boolean', default: false },
    'skip-build':   { type: 'boolean', default: false },
    'output-dir':   { type: 'string', default: '/tmp' },
  },
});

const ROOT = path.resolve(values['project-root']);
const ONLY = values.only ?? 'both';
const COVERAGE = values.coverage;
const OUT = values['output-dir'];
const SKIP_BUILD = values['skip-build'];

if (!existsSync(path.join(ROOT, 'package.json'))) {
  console.error(`[pipeline] package.json not found in ${ROOT}`);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });

const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const pm = detectPackageManager(ROOT);

function detectPackageManager(root) {
  if (existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(path.join(root, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    console.log(`[pipeline] $ ${cmd} ${args.join(' ')}`);
    const p = spawn(cmd, args, {
      cwd: ROOT,
      stdio: opts.captureOutput ? ['inherit', 'pipe', 'inherit'] : 'inherit',
      shell: false,
      env: { ...process.env, CI: '1', ...opts.env },
    });
    let stdout = '';
    if (opts.captureOutput) {
      p.stdout.on('data', (d) => {
        stdout += d;
        process.stdout.write(d);
      });
    }
    p.on('close', (code) => resolve({ code, stdout }));
  });
}

async function runVitest() {
  console.log('\n[pipeline] === Vitest ===');
  if (!existsSync(path.join(ROOT, 'vitest.config.ts')) &&
      !existsSync(path.join(ROOT, 'vitest.config.js')) &&
      !existsSync(path.join(ROOT, 'vitest.config.mjs'))) {
    console.log('[pipeline] vitest.config.* not found — skipping vitest');
    return { skipped: true };
  }

  const args = ['vitest', 'run', '--reporter=json', `--outputFile=${path.join(OUT, 'vitest-results.json')}`];
  if (COVERAGE) args.push('--coverage');

  // npx는 모든 패키지 매니저(npm/pnpm/yarn)에서 동일하게 동작 — 단순 & 안전
  const result = await run('npx', args);

  const jsonPath = path.join(OUT, 'vitest-results.json');
  let summary = { total: 0, passed: 0, failed: 0 };
  if (existsSync(jsonPath)) {
    try {
      const data = JSON.parse(readFileSync(jsonPath, 'utf8'));
      summary.total = data.numTotalTests ?? 0;
      summary.passed = data.numPassedTests ?? 0;
      summary.failed = data.numFailedTests ?? 0;
    } catch (e) {
      console.warn('[pipeline] vitest JSON parse 실패:', e.message);
    }
  }
  console.log(`[pipeline] vitest: ${summary.passed}/${summary.total} passed, ${summary.failed} failed`);
  return { code: result.code, summary };
}

async function runPlaywright() {
  console.log('\n[pipeline] === Playwright ===');
  if (!existsSync(path.join(ROOT, 'playwright.config.ts')) &&
      !existsSync(path.join(ROOT, 'playwright.config.js'))) {
    console.log('[pipeline] playwright.config.* not found — skipping playwright');
    return { skipped: true };
  }

  if (!SKIP_BUILD && process.env.CI) {
    console.log(`[pipeline] CI=1 — building Next.js first (${pm} run build)`);
    const build = await run(pm, ['run', 'build']);
    if (build.code !== 0) return { code: build.code, summary: { error: 'build failed' } };
  }

  const args = ['playwright', 'test', '--reporter=json'];
  const outPath = path.join(OUT, 'playwright-results.json');

  // Playwright JSON reporter는 stdout으로 출력하므로 capture 후 파일로 저장
  const result = await run('npx', args, { captureOutput: true });
  if (result.stdout) {
    try {
      writeFileSync(outPath, result.stdout);
    } catch (e) {
      console.warn('[pipeline] playwright JSON write 실패:', e.message);
    }
  }

  let summary = { total: 0, passed: 0, failed: 0 };
  if (existsSync(outPath)) {
    try {
      const data = JSON.parse(readFileSync(outPath, 'utf8'));
      summary = countPlaywright(data);
    } catch (e) {
      console.warn('[pipeline] playwright JSON parse 실패:', e.message);
    }
  }
  console.log(`[pipeline] playwright: ${summary.passed}/${summary.total} passed, ${summary.failed} failed`);
  return { code: result.code, summary };
}

function countPlaywright(data, acc = { total: 0, passed: 0, failed: 0, skipped: 0 }) {
  for (const suite of data.suites ?? []) {
    countPlaywright(suite, acc);
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        for (const r of t.results ?? []) {
          acc.total++;
          if (r.status === 'passed' || r.status === 'expected') acc.passed++;
          else if (r.status === 'skipped') acc.skipped++;
          else acc.failed++;
        }
      }
    }
  }
  return acc;
}

async function main() {
  console.log(`[pipeline] Project root: ${ROOT}`);
  console.log(`[pipeline] Package manager: ${pm}`);
  console.log(`[pipeline] Scope: ${ONLY}, coverage=${COVERAGE}`);

  const results = {};
  if (ONLY === 'vitest' || ONLY === 'both')     results.vitest = await runVitest();
  if (ONLY === 'playwright' || ONLY === 'both') results.playwright = await runPlaywright();

  // 요약
  console.log('\n[pipeline] === Summary ===');
  if (results.vitest && !results.vitest.skipped) {
    console.log(`  vitest:     ${results.vitest.summary.passed}/${results.vitest.summary.total} passed`);
  }
  if (results.playwright && !results.playwright.skipped) {
    console.log(`  playwright: ${results.playwright.summary.passed}/${results.playwright.summary.total} passed`);
  }

  const failed =
    (results.vitest?.summary?.failed ?? 0) +
    (results.playwright?.summary?.failed ?? 0);

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('[pipeline] 오류:', e);
  process.exit(2);
});
