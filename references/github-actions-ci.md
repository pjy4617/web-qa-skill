# GitHub Actions CI 템플릿

`.github/workflows/qa.yml` — Vitest + Playwright + 커버리지 업로드.

## 권장 워크플로우

```yaml
name: QA

on:
  push:
    branches: [main, master, develop]
  pull_request:
    branches: [main, master]
  workflow_dispatch:

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

env:
  NODE_VERSION: '22'

jobs:
  # ─────────────────────────────────────────────
  # Vitest (단위·통합)
  # ─────────────────────────────────────────────
  vitest:
    name: Vitest + Coverage
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'

      - name: Install deps
        run: npm ci

      - name: Run Vitest with coverage
        run: npm run test:coverage
        env:
          NEXT_PUBLIC_SUPABASE_URL: http://localhost:54321
          NEXT_PUBLIC_SUPABASE_ANON_KEY: test-anon-key

      - name: Upload coverage artifact
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: vitest-coverage
          path: coverage/
          retention-days: 7

      - name: Coverage summary to PR
        if: github.event_name == 'pull_request'
        uses: davelosert/vitest-coverage-report-action@v2
        with:
          json-summary-path: coverage/coverage-summary.json

  # ─────────────────────────────────────────────
  # Playwright (E2E)
  # ─────────────────────────────────────────────
  playwright:
    name: Playwright E2E
    runs-on: ubuntu-latest
    timeout-minutes: 30
    strategy:
      fail-fast: false
      matrix:
        project: [chromium, firefox, webkit]
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'

      - name: Install deps
        run: npm ci

      - name: Get Playwright version
        id: playwright-version
        run: echo "version=$(node -p "require('@playwright/test/package.json').version")" >> $GITHUB_OUTPUT

      - name: Cache Playwright browsers
        id: playwright-cache
        uses: actions/cache@v4
        with:
          path: ~/.cache/ms-playwright
          key: playwright-${{ runner.os }}-${{ steps.playwright-version.outputs.version }}

      - name: Install Playwright browsers
        if: steps.playwright-cache.outputs.cache-hit != 'true'
        run: npx playwright install --with-deps ${{ matrix.project }}

      - name: Install OS deps (cached browsers 경우에도 필요)
        if: steps.playwright-cache.outputs.cache-hit == 'true'
        run: npx playwright install-deps ${{ matrix.project }}

      - name: Build Next.js
        run: npm run build
        env:
          NEXT_PUBLIC_SUPABASE_URL: ${{ secrets.TEST_SUPABASE_URL }}
          NEXT_PUBLIC_SUPABASE_ANON_KEY: ${{ secrets.TEST_SUPABASE_ANON_KEY }}

      - name: Run Playwright tests
        run: npx playwright test --project=${{ matrix.project }}
        env:
          CI: true
          TEST_EMAIL: ${{ secrets.TEST_EMAIL }}
          TEST_PASSWORD: ${{ secrets.TEST_PASSWORD }}
          NEXT_PUBLIC_SUPABASE_URL: ${{ secrets.TEST_SUPABASE_URL }}
          NEXT_PUBLIC_SUPABASE_ANON_KEY: ${{ secrets.TEST_SUPABASE_ANON_KEY }}

      - name: Upload Playwright report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: playwright-report-${{ matrix.project }}
          path: playwright-report/
          retention-days: 7

      - name: Upload test results
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: playwright-results-${{ matrix.project }}
          path: test-results/
          retention-days: 7

  # ─────────────────────────────────────────────
  # 요약 (모든 job이 성공해야 merge 허용)
  # ─────────────────────────────────────────────
  qa-gate:
    name: QA Gate
    needs: [vitest, playwright]
    if: always()
    runs-on: ubuntu-latest
    steps:
      - name: Check results
        run: |
          if [ "${{ needs.vitest.result }}" != "success" ] || [ "${{ needs.playwright.result }}" != "success" ]; then
            echo "QA failed"; exit 1
          fi
          echo "All QA passed"
```

## 필요한 repo secrets

Settings → Secrets → Actions:

- `TEST_SUPABASE_URL` — 테스트 전용 Supabase 프로젝트 URL
- `TEST_SUPABASE_ANON_KEY` — 테스트 anon key
- `TEST_EMAIL` / `TEST_PASSWORD` — 테스트 계정

> **절대 production 키 사용 금지.** 별도 Supabase 프로젝트 또는 로컬 supabase-ci 사용.

## Branch protection 연동

Settings → Branches → main 에서:

- [x] Require status checks to pass before merging
  - [x] `QA Gate`

`qa-gate` job이 모든 테스트 결과를 요약하므로 이것만 required로 지정.

## 로컬 supabase를 CI에서 쓰는 변형

테스트 DB를 격리하려면:

```yaml
    services:
      supabase:
        image: supabase/postgres:15.1.0.117
        ports: ['54322:5432']
        env:
          POSTGRES_PASSWORD: postgres
```

또는 `supabase/setup-cli` 액션으로 CLI 설치 후 `supabase start`.

## 캐시 최적화 팁

- `actions/setup-node@v4` 의 `cache: 'npm'` → `node_modules` 빌드 재사용
- `actions/cache@v4` 로 Playwright 바이너리 캐시
- `actions/cache@v4` 로 `.next/cache` (incremental build)

## 스케줄 실행 (야간 회귀)

```yaml
on:
  schedule:
    - cron: '0 18 * * *'  # UTC 18:00 = KST 03:00
```
