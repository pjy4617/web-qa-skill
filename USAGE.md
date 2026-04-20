# web-qa-skill 사용 예시

## 기본 시나리오 — "테스트 작성해줘"

### 1. 완전 신규 프로젝트

```
사용자: Next.js 15 + Supabase 블로그 프로젝트야.
        로그인, 게시물 CRUD, 대시보드 정도 있어.
        QA 해줘.
```

**내부 동작**:

1. 오케스트레이터가 Bash로 `package.json`, `app/`, `components/`, `lib/supabase/` 등 스캔
2. `Task(qa-planner)` 호출 → 플랜 JSON:
   ```json
   {
     "unit": [3개], "integration": [2개], "e2e": [3개],
     "dependencies_to_install": ["vitest", "@playwright/test", ...],
     "ci": { "needed": true }
   }
   ```
3. 사용자에게 플랜 요약 제시 → 확인
4. `npm install --save-dev ...` (background)
5. `Task(vitest-writer)` + `Task(playwright-writer)` **병렬 호출** (같은 응답에서 2개 Task)
6. `node scripts/pipeline.mjs --coverage` 실행
7. `Task(qa-reviewer)` 호출 → verdict
8. 최종 보고

**산출물**:

```
├── vitest.config.ts
├── playwright.config.ts
├── tests/
│   ├── setup.ts
│   ├── mocks/
│   │   ├── server.ts
│   │   └── handlers.ts
│   ├── integration/
│   │   └── login-form.test.tsx
│   └── e2e/
│       ├── auth.setup.ts
│       ├── fixtures/auth.ts
│       ├── pom/login-page.ts
│       └── signup-flow.spec.ts
├── components/
│   └── login-form.test.tsx
├── lib/utils/format.test.ts
├── coverage/
└── .github/workflows/qa.yml
```

---

## 시나리오 2 — 커버리지 올리기

```
사용자: 지금 lines 45%인데 80%까지 올리고 싶어.
```

**동작**:

1. `node scripts/pipeline.mjs --coverage` → `coverage/coverage-summary.json` 생성
2. `node scripts/coverage_check.mjs --top 20` → 부족 파일 top-20 출력
3. `Task(qa-planner)` 재호출: "다음 파일들의 uncovered 줄을 커버할 테스트만 설계" + top-N 목록
4. `Task(vitest-writer)` 로 보강 테스트 생성
5. 재실행 → 80% 달성 확인

---

## 시나리오 3 — E2E flaky 진단

```
사용자: tests/e2e/checkout.spec.ts가 CI에서 가끔 실패해. 고쳐줘.
```

**동작**:

1. `npx playwright test tests/e2e/checkout.spec.ts --reporter=json --repeat-each=10`
2. `Task(qa-reviewer)` 호출:
   ```json
   {
     "verdict": "warn",
     "flaky": [{ "test": "결제 완료 후 대시보드 이동", "retries": 3 }],
     "failures": [{
       "category": "flaky",
       "root_cause": "page.waitForTimeout(1000) 사용 + Stripe iframe 로드 대기 없음",
       "fix_hint": "waitForTimeout 제거, stripe iframe을 frameLocator로 대기"
     }],
     "next_actions": [{
       "agent": "playwright-writer",
       "instructions": "checkout.spec.ts:42의 waitForTimeout(1000)을 page.frameLocator('iframe[src*=stripe]').getByRole(...).waitFor()로 교체"
     }]
   }
   ```
3. `Task(playwright-writer)` 재호출 → 수정 적용
4. 재검증

---

## 시나리오 4 — Shadcn Dialog 테스트

```
사용자: 게시물 작성 Dialog (Shadcn Dialog + react-hook-form)를 vitest + playwright로 테스트해줘.
```

**vitest-writer 산출물 예시** (`components/post-dialog.test.tsx`):

```tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PostDialog } from './post-dialog';

describe('PostDialog', () => {
  it('트리거 클릭 → 다이얼로그 열림', async () => {
    const user = userEvent.setup();
    render(<PostDialog />);
    await user.click(screen.getByRole('button', { name: '새 게시물' }));
    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('제목 없이 제출 → role=alert 표시', async () => {
    const user = userEvent.setup();
    render(<PostDialog />);
    await user.click(screen.getByRole('button', { name: '새 게시물' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '저장' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('제목은 필수');
  });
});
```

**playwright-writer 산출물 예시** (`tests/e2e/post-create.spec.ts`):

```ts
import { test, expect } from './fixtures/auth';

test('인증된 사용자가 게시물을 생성한다', async ({ authenticatedPage: page }) => {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: '새 게시물' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('제목').fill('테스트 제목');
  await dialog.getByLabel('내용').fill('본문');
  await dialog.getByRole('button', { name: '저장' }).click();

  await expect(page.getByRole('status')).toContainText('저장되었습니다');
  await expect(page.getByRole('heading', { name: '테스트 제목' })).toBeVisible();
});
```

---

## 시나리오 5 — Supabase RLS 검증

```
사용자: posts 테이블 RLS 정책 잘 동작하는지 확인해줘.
```

**사전 조건**:
```bash
npx supabase start  # Docker 필요
```

**산출물** (`tests/e2e/rls-posts.spec.ts`):

```ts
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY!;

test.describe('posts RLS', () => {
  test('자기 게시물만 수정 가능', async () => {
    const admin = createClient(SUPABASE_URL, SERVICE);

    // seed
    const { data: userA } = await admin.auth.admin.createUser({
      email: `a-${Date.now()}@test.com`, password: 'Test1234!',
    });
    const { data: userB } = await admin.auth.admin.createUser({
      email: `b-${Date.now()}@test.com`, password: 'Test1234!',
    });
    await admin.from('posts').insert([
      { id: 100, user_id: userA.user!.id, title: 'A의 글' },
      { id: 101, user_id: userB.user!.id, title: 'B의 글' },
    ]);

    // userA로 로그인
    const clientA = createClient(SUPABASE_URL, ANON);
    await clientA.auth.signInWithPassword({
      email: userA.user!.email!, password: 'Test1234!',
    });

    // userB 게시물 수정 시도 → 실패해야 함
    const { data, error } = await clientA.from('posts')
      .update({ title: 'HACKED' })
      .eq('id', 101)
      .select();

    // RLS가 막으면 data는 []
    expect(data).toEqual([]);
  });
});
```

---

## 시나리오 6 — CI만 추가

```
사용자: GitHub Actions QA 워크플로우만 만들어줘. 테스트는 이미 있어.
```

**동작**:

1. `qa-planner` 호출 → 기존 테스트 감지 → `ci.needed=true`로 플랜 생성
2. `.github/workflows/qa.yml` 작성 (references/github-actions-ci.md 템플릿 기반)
3. 필요 secrets 목록 안내 (TEST_SUPABASE_URL 등)

---

## 자주 쓰는 명령 레퍼런스

```bash
# 전체 QA 사이클
node scripts/pipeline.mjs --project-root . --coverage

# 특정 단계
npm run test -- --run                        # vitest 1회
npm run test -- --coverage                   # 커버리지
npx playwright test --ui                     # 디버깅 UI
npx playwright test --project=chromium       # 특정 브라우저
npx playwright test --grep "로그인"          # 이름 필터
npx playwright show-report                   # 최근 리포트

# 커버리지 점검
node scripts/coverage_check.mjs --summary coverage/coverage-summary.json

# 결과 파싱 (reviewer 입력용)
node scripts/parse_results.mjs --vitest /tmp/vitest-results.json \
  --playwright /tmp/playwright-results.json \
  --coverage coverage/coverage-summary.json \
  --out /tmp/qa-input.json
```

## 트러블슈팅

### "vitest.config.ts not found"
→ qa-planner가 `dependencies_to_install`에 vitest 포함 + vitest-writer가 기본 config 생성하도록.

### "Playwright webServer timeout"
→ `playwright.config.ts`의 `webServer.timeout`을 180000으로 올림. Turbopack 첫 컴파일 느림.

### "Radix Select option not found"
→ Select trigger를 먼저 `click()`한 뒤 `getByRole('option')` 사용. happy-dom의 pointerEvents polyfill 확인.

### "MSW가 요청을 intercept 못 함"
→ `tests/setup.ts`에서 `server.listen({ onUnhandledRequest: 'error' })` 로 설정해 미등록 요청 감지.

### "커버리지 수집이 app/ 를 무시"
→ `vitest.config.ts`의 `coverage.include` 에 `app/**/*.{ts,tsx}` 포함 확인.
