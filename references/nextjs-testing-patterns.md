# Next.js 테스트 패턴 참조

Next.js 13+ App Router 기준. Pages Router 프로젝트는 일부 규칙이 다르다.

## 1. 컴포넌트 종류별 테스트 전략

| 타입 | 식별자 | 테스트 도구 | 이유 |
|---|---|---|---|
| **Server Component** | `'use server'` 미포함, 파일 상단에 `'use client'` 없음 | Playwright 권장 | Vitest에서 async 렌더링 지원 불안정 |
| **Client Component** | `'use client'` 선언 | Vitest + Testing Library | 브라우저 API 모킹 가능 |
| **Server Action** | `'use server'` 함수 | Playwright (호출 E2E) + Vitest (로직 분리 후) | DB/세션 의존 |
| **Route Handler** | `app/api/*/route.ts` | Vitest | 함수 직접 import 가능 |
| **Middleware** | `middleware.ts` | Vitest with mocked Request | NextResponse 검증 |
| **Layout** | `app/**/layout.tsx` | Playwright | 트리 컨텍스트 필요 |

## 2. `next/navigation` mock

```ts
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/current-path',
  useSearchParams: () => new URLSearchParams('key=value'),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));
```

## 3. `next/headers` mock (Server Component)

Next.js 15부터 `cookies()` / `headers()`는 **async**. 따라서 mock도 Promise 반환:

```ts
// Next.js 15+ (async API)
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => name === 'session' ? { value: 'token' } : undefined,
    getAll: () => [],
    set: vi.fn(),
    delete: vi.fn(),
    has: (name: string) => name === 'session',
  }),
  headers: async () => new Headers({ 'x-forwarded-for': '127.0.0.1' }),
}));

// Next.js 14 이하 (sync API) — 프로젝트 버전에 맞춰 선택
// vi.mock('next/headers', () => ({
//   cookies: () => ({ get: ..., set: vi.fn(), delete: vi.fn() }),
//   headers: () => new Headers({ 'x-forwarded-for': '127.0.0.1' }),
// }));
```

**주의**: 호출부가 `const store = await cookies()` 형태인지 확인. sync 버전 프로젝트에 async mock을 넣으면 `TypeError`.

## 4. Route Handler 테스트

```ts
import { describe, it, expect, vi } from 'vitest';
import { GET, POST } from '@/app/api/posts/route';

describe('POST /api/posts', () => {
  it('body 검증 실패 시 400', async () => {
    const req = new Request('http://localhost/api/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ /* title 누락 */ }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.errors).toContain('title is required');
  });
});
```

## 5. Server Action 로직 분리 패턴

Server Action을 직접 테스트하기 어려우므로 순수 로직을 분리:

```ts
// app/posts/actions.ts
'use server';
import { createPostLogic } from '@/lib/posts/create-post-logic';
export async function createPostAction(formData: FormData) {
  return createPostLogic({
    title: formData.get('title') as string,
    supabase: createServerClient(), // 주입
  });
}

// lib/posts/create-post-logic.ts  ← 이것을 Vitest로
export async function createPostLogic(input: {
  title: string;
  supabase: SupabaseClient;
}) {
  if (!input.title) throw new Error('title required');
  return input.supabase.from('posts').insert({ title: input.title });
}
```

이제 `create-post-logic.test.ts`에서 supabase mock만 주입해 테스트 가능.

## 6. Middleware 테스트

```ts
import { middleware } from '@/middleware';
import { NextRequest } from 'next/server';

it('미인증 요청은 /login으로 리다이렉트', async () => {
  const req = new NextRequest('http://localhost/dashboard');
  const res = await middleware(req);
  expect(res.headers.get('location')).toContain('/login');
});
```

## 7. Image / Link mock

대부분의 경우 mock 불필요하지만, 환경 문제 시:

```ts
vi.mock('next/image', () => ({
  default: (props: any) => <img {...props} />,
}));

vi.mock('next/link', () => ({
  default: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}));
```

## 8. 환경 변수

`.env.test` 또는 vitest 실행 시 주입:

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    env: {
      NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54321',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
    },
  },
});
```

## 9. 흔한 함정

- **Turbopack과 테스트**: `next dev --turbopack`과 Vitest는 별개. Vitest는 자체 Vite 사용.
- **CSS Modules**: `test.css: true` 설정 시 처리 가능. 그러나 시각 테스트는 Playwright가 적합.
- **Fonts (`next/font`)**: 테스트에서 import 시 에러 → mock 처리.
- **`cookies()` / `headers()`는 동기처럼 보이지만 Next.js 15+는 async**: `await cookies()` 패턴 준수.
