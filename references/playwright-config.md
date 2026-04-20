# Playwright 설정 가이드

## 설치

```bash
npm install -D @playwright/test
npx playwright install --with-deps  # 브라우저 바이너리 + OS 의존성
# 또는 특정 브라우저만:
npx playwright install chromium --with-deps
```

> CI 환경은 반드시 `--with-deps` (Ubuntu는 libnss, libxkbcommon 등 필요).

## 권장 `playwright.config.ts`

```ts
import { defineConfig, devices } from '@playwright/test';
// .env.test 자동 로드 — dotenv 미설치 프로젝트는 `npm i -D dotenv` 또는 이 줄 삭제
import 'dotenv/config';

const PORT = process.env.PORT ?? '3000';
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',

  timeout: 30_000,
  expect: { timeout: 5_000 },

  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,

  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['json', { outputFile: 'playwright-results.json' }],
    ['junit', { outputFile: 'playwright-junit.xml' }],
  ],

  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: process.env.CI ? 'retain-on-failure' : 'off',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    // 느린 네트워크 시뮬 (선택)
    // launchOptions: { slowMo: 0 },
  },

  projects: [
    // 인증 setup (한 번만 로그인하고 storageState 저장)
    {
      name: 'setup',
      testMatch: /.*\.setup\.ts/,
    },
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        storageState: '.auth/user.json',
      },
      dependencies: ['setup'],
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        storageState: '.auth/user.json',
      },
      dependencies: ['setup'],
    },
    {
      name: 'webkit',
      use: {
        ...devices['Desktop Safari'],
        storageState: '.auth/user.json',
      },
      dependencies: ['setup'],
    },
    // 비인증 경로 전용 (회원가입, 공개 페이지)
    {
      name: 'guest-chromium',
      testMatch: /guest\/.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    // 모바일 (선택)
    // {
    //   name: 'mobile-chrome',
    //   use: { ...devices['Pixel 7'] },
    // },
  ],

  webServer: {
    command: process.env.CI ? 'npm run start' : 'npm run dev',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // 테스트 환경 변수
      NODE_ENV: 'test',
    },
  },

  // 출력 디렉토리
  outputDir: 'test-results',
});
```

## 인증 setup 파일 (한 번만 로그인)

```ts
// tests/e2e/auth.setup.ts
import { test as setup, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const authFile = path.join('.auth', 'user.json');

setup('authenticate', async ({ page }) => {
  fs.mkdirSync('.auth', { recursive: true });

  await page.goto('/login');
  await page.getByLabel('이메일').fill(process.env.TEST_EMAIL!);
  await page.getByLabel('비밀번호').fill(process.env.TEST_PASSWORD!);
  await page.getByRole('button', { name: '로그인' }).click();

  // 로그인 성공 확인
  await expect(page).toHaveURL(/\/dashboard/);

  // storage state 저장 (cookies + localStorage)
  await page.context().storageState({ path: authFile });
});
```

## `.gitignore` 권장

```gitignore
# Playwright
test-results/
playwright-report/
playwright-results.json
playwright-junit.xml
/.auth/
/playwright/.cache/

# 커버리지 (Vitest)
coverage/
```

## CI에서 주의

- **브라우저 설치 캐시**: GitHub Actions에서 `actions/cache`로 `~/.cache/ms-playwright` 캐시
- **실패 아티팩트 업로드**: `playwright-report/`, `test-results/` 를 upload-artifact
- **병렬성**: workers는 보통 2 (러너 CPU 2코어 기준). 더 많은 코어면 올려도 됨

## 실행 플래그 치트시트

```bash
npx playwright test                          # 전체
npx playwright test --project=chromium       # 특정 브라우저만
npx playwright test tests/e2e/login.spec.ts  # 특정 파일
npx playwright test --grep "로그인"          # 이름 패턴
npx playwright test --ui                     # UI 모드 (디버깅 최고)
npx playwright test --debug                  # inspector 모드
npx playwright test --headed                 # 브라우저 창 표시
npx playwright test --workers=1              # 직렬 실행
npx playwright test --trace on               # 모든 trace 수집
npx playwright show-report                   # HTML 리포트 열기
npx playwright codegen http://localhost:3000 # 레코더
```

## `package.json` scripts

```json
{
  "scripts": {
    "test:e2e": "playwright test",
    "test:e2e:ui": "playwright test --ui",
    "test:e2e:chromium": "playwright test --project=chromium",
    "test:e2e:report": "playwright show-report"
  }
}
```
