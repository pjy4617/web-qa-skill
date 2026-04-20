# Supabase 테스트 패턴

Supabase는 auth / database / storage / realtime / edge functions 다섯 영역. 각각 테스트 전략이 다르다.

## 1. 두 가지 접근법

| 접근 | 도구 | 언제 |
|---|---|---|
| **클라이언트 모킹** | vi.mock + MSW | Vitest 단위·통합 — 빠르고 결정적 |
| **로컬 Supabase** | `supabase start` (Docker) | Playwright E2E, RLS 검증 — 실제 동작 확인 |

**프로덕션 인스턴스에 테스트 절대 금지.**

## 2. 클라이언트 모킹 (Vitest)

### 2.1 기본 mock 구조

```ts
// tests/mocks/supabase-mock.ts
import { vi } from 'vitest';

export const createMockSupabase = (overrides: Partial<any> = {}) => {
  const chainable = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    then: (fn: any) => Promise.resolve({ data: [], error: null }).then(fn),
    ...overrides,
  };

  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { user: { id: 'u1' }, session: { access_token: 'x' } },
        error: null,
      }),
      signUp: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
    from: vi.fn(() => chainable),
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ data: { path: 'x' }, error: null }),
        download: vi.fn().mockResolvedValue({ data: new Blob(), error: null }),
        getPublicUrl: vi.fn(() => ({ data: { publicUrl: 'https://x/y' } })),
      })),
    },
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockResolvedValue('SUBSCRIBED'),
      unsubscribe: vi.fn(),
    })),
    ...overrides,
  };
};
```

### 2.2 사용

```ts
import { createMockSupabase } from '@/tests/mocks/supabase-mock';

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => createMockSupabase({
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { id: 1, title: 'Test' },
        error: null,
      }),
    })),
  }),
}));
```

### 2.3 MSW로 네트워크 레벨 모킹 (더 현실적)

```ts
// tests/mocks/handlers.ts
import { http, HttpResponse } from 'msw';

const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost:54321';

export const handlers = [
  // POST /auth/v1/token?grant_type=password
  http.post(`${SUPABASE}/auth/v1/token`, async ({ request }) => {
    const body = (await request.json()) as any;
    if (body.password === 'wrong') {
      return HttpResponse.json(
        { error: 'invalid_grant', error_description: 'Invalid login credentials' },
        { status: 400 }
      );
    }
    return HttpResponse.json({
      access_token: 'jwt-test',
      refresh_token: 'refresh',
      expires_in: 3600,
      token_type: 'bearer',
      user: { id: 'user-1', email: body.email, role: 'authenticated' },
    });
  }),

  // GET /rest/v1/posts?select=*
  http.get(`${SUPABASE}/rest/v1/posts`, ({ request }) => {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (id) {
      return HttpResponse.json([{ id: Number(id), title: 'Hello' }]);
    }
    return HttpResponse.json([
      { id: 1, title: 'Post 1' },
      { id: 2, title: 'Post 2' },
    ]);
  }),

  // POST /rest/v1/posts
  http.post(`${SUPABASE}/rest/v1/posts`, async ({ request }) => {
    const body = (await request.json()) as any;
    if (!body.title) {
      return HttpResponse.json({ code: '23502', message: 'null value in column "title"' }, { status: 400 });
    }
    return HttpResponse.json({ id: 3, ...body }, { status: 201 });
  }),
];
```

## 3. 로컬 Supabase (Playwright)

### 3.1 설정

```bash
# 프로젝트 루트에서 한 번만
npx supabase init
npx supabase start   # Docker 필요. 5~10초 소요.

# 출력되는 URL/키를 .env.test에 복사
# API URL: http://localhost:54321
# anon key: eyJhbG...
```

### 3.2 .env.test.example

```env
NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbG...local-anon-key
SUPABASE_SERVICE_ROLE_KEY=eyJhbG...local-service-role-key
TEST_EMAIL=test@example.com
TEST_PASSWORD=Test1234!
```

### 3.3 seed / cleanup

```sql
-- supabase/seed-test.sql
INSERT INTO auth.users (id, email, encrypted_password)
VALUES ('00000000-0000-0000-0000-000000000001', 'test@example.com', crypt('Test1234!', gen_salt('bf')))
ON CONFLICT DO NOTHING;

INSERT INTO posts (id, user_id, title) VALUES
  (1, '00000000-0000-0000-0000-000000000001', 'Seed Post 1')
ON CONFLICT DO NOTHING;
```

```ts
// tests/e2e/fixtures/db.ts
import { test as base } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

export const test = base.extend<{ admin: ReturnType<typeof createClient> }>({
  admin: async ({}, use) => {
    const admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    );
    await use(admin);
  },
});

// 각 test 전후에 cleanup
test.beforeEach(async ({ admin }) => {
  await admin.from('posts').delete().neq('id', 0);  // 전체 삭제 (테스트 DB)
});
```

## 4. RLS 정책 테스트

RLS는 반드시 **실 DB**에서 검증. 모킹으로는 불가.

```ts
test('사용자는 자기 게시물만 수정할 수 있다 (RLS)', async () => {
  // 사용자 A로 로그인
  const clientA = createClient(URL, ANON_KEY);
  await clientA.auth.signInWithPassword({ email: 'a@test.com', password: '...' });

  // 사용자 B의 게시물 수정 시도
  const { error } = await clientA
    .from('posts')
    .update({ title: 'hacked' })
    .eq('id', POST_BY_USER_B);

  // RLS가 막아야 함 (row not found 또는 permission denied)
  expect(error).toBeTruthy();
  // 또는 update가 0행 영향
});
```

## 5. Realtime 테스트

```ts
// Vitest — subscribe 호출만 검증
test('게시물 추가 시 realtime 구독이 콜백 호출', async () => {
  const callback = vi.fn();
  const channel = supabase.channel('posts-changes').on(
    'postgres_changes',
    { event: 'INSERT', schema: 'public', table: 'posts' },
    callback
  );
  await channel.subscribe();

  // 실제 INSERT 시뮬 (mock에서 트리거)
  // ... 이 부분은 로컬 Supabase에서만 실제 동작 확인 가능
});
```

Playwright에서는 두 탭 열어서 한 쪽 INSERT → 다른 쪽 UI 업데이트 확인.

## 6. Edge Functions 테스트

```bash
# 로컬 실행
supabase functions serve my-function --env-file .env.test

# 테스트에서 fetch
curl -X POST http://localhost:54321/functions/v1/my-function \
  -H "Authorization: Bearer $ANON_KEY" \
  -d '{"name":"test"}'
```

Vitest로도 함수 직접 import:

```ts
// supabase/functions/my-function/index.test.ts
import { describe, it, expect } from 'vitest';
import { handler } from './index';

it('이름이 없으면 400', async () => {
  const req = new Request('http://x/my-function', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const res = await handler(req);
  expect(res.status).toBe(400);
});
```

## 7. 흔한 함정

- **`service_role` 키를 클라이언트 번들에 노출**: 절대 금지. 서버 전용 env에만.
- **프로덕션에서 `supabase db reset`**: 재앙. 로컬에서만.
- **RLS 우회를 위해 service_role 사용 후 끄지 않음**: 테스트가 실 권한을 검증하지 못함.
- **세션 상태 공유**: 각 테스트가 독립적으로 로그인/로그아웃. 또는 storage state fixture 사용.
