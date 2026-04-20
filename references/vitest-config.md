# Vitest 설정 가이드 (Next.js + React 19)

## 권장 devDependencies

```json
{
  "devDependencies": {
    "vitest": "^2.1.0",
    "@vitest/coverage-v8": "^2.1.0",
    "@vitejs/plugin-react": "^4.3.0",
    "@testing-library/react": "^16.0.0",
    "@testing-library/jest-dom": "^6.5.0",
    "@testing-library/user-event": "^14.5.0",
    "happy-dom": "^15.0.0",
    "msw": "^2.6.0"
  }
}
```

> React 19 + Next.js 15 기준. React 18 프로젝트는 `@testing-library/react@^14`.

## 권장 `vitest.config.ts`

```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    css: true,
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
    include: ['**/*.{test,spec}.{ts,tsx}'],
    exclude: [
      'node_modules',
      '.next',
      'tests/e2e/**',
      'playwright.config.*',
      'playwright-report/**',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html', 'lcov'],
      reportsDirectory: 'coverage',
      include: [
        'app/**/*.{ts,tsx}',
        'components/**/*.{ts,tsx}',
        'lib/**/*.ts',
        'hooks/**/*.ts',
      ],
      exclude: [
        '**/*.stories.tsx',
        '**/*.d.ts',
        'components/ui/**',     // shadcn 자동 생성
        'app/**/layout.tsx',
        'app/**/loading.tsx',
        'app/**/error.tsx',
        'app/**/not-found.tsx',
        '**/*.config.{ts,js,mjs}',
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 70,
        statements: 80,
      },
    },
    pool: 'threads',            // 기본; vmThreads는 React DOM과 충돌 가능
    reporters: ['default'],
    // CI에서 JSON reporter 추가:
    // reporters: process.env.CI ? ['default', 'json'] : ['default'],
  },
});
```

## `tests/setup.ts`

```ts
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeAll, afterAll } from 'vitest';
import { server } from './mocks/server';

// happy-dom이 missing 하는 API polyfill
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;
}

if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
}

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

afterEach(() => cleanup());

// MSW 서버
beforeAll(() => server.listen({ onUnhandledRequest: 'warn' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
```

## package.json scripts

```json
{
  "scripts": {
    "test": "vitest",
    "test:run": "vitest run",
    "test:coverage": "vitest run --coverage",
    "test:ui": "vitest --ui",
    "test:e2e": "playwright test",
    "test:all": "pnpm test:run && pnpm test:e2e"
  }
}
```

## jsdom vs happy-dom

| 항목 | jsdom | happy-dom |
|---|---|---|
| 속도 | 느림 | **2-3배 빠름** |
| 호환성 | 높음 | 약간 낮음 (최신 Radix와 99% OK) |
| 권장 | 복잡한 브라우저 API 필요 시 | **기본 권장** |

Radix 컴포넌트 테스트 시 happy-dom에서 드물게 문제가 있으면 jsdom으로 전환.

## TypeScript config

`tsconfig.json`에 vitest globals 추가:

```json
{
  "compilerOptions": {
    "types": ["vitest/globals", "@testing-library/jest-dom"]
  }
}
```

## 실행 플래그 치트시트

```bash
vitest                    # watch 모드
vitest run                # 1회 실행
vitest run --coverage     # 커버리지 포함
vitest --ui               # 웹 UI
vitest run path/to/file   # 특정 파일
vitest -t "pattern"       # 이름 패턴
vitest --changed          # git 변경분만
vitest --reporter=json    # JSON 출력 (CI용)
vitest --bail 1           # 첫 실패 시 중단
```
