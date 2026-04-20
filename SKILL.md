---
name: web-qa
description: Next.js + Shadcn/UI + Supabase 기반 웹 프로그램의 테스트(QA/QC)를 자동화하는 범용 스킬. qa-planner가 프로젝트를 분석해 단위/통합/E2E 시나리오를 설계하고, vitest-writer와 playwright-writer가 병렬로 테스트 코드를 작성하며, qa-reviewer가 실행 결과·커버리지를 분석해 수정 지시를 만드는 4-agent 오케스트레이션. 테스트 코드 생성, 실행(npm run test / npx playwright test), 실패 진단, 커버리지 분석, GitHub Actions CI 설정까지 수행한다. "테스트 작성해줘", "QA 해줘", "QC 검증", "E2E 테스트", "단위 테스트", "통합 테스트", "vitest", "playwright", "커버리지 확인", "회귀 테스트", "Shadcn 컴포넌트 테스트", "Supabase RLS 테스트", "CI 설정" 등의 요청에 반드시 자동 적용한다. 이 스킬은 CLI(Claude Code) 환경 전용이며 Task 서브에이전트와 Bash 도구를 사용해 실제로 npm/npx 명령을 구동한다.
---

# web-qa — Next.js + Shadcn/UI + Supabase QA/QC 스킬

웹 애플리케이션의 품질 보증을 **분석 → 작성 → 실행 → 진단** 루프로 자동화한다. 4개의 전문 에이전트가 협력한다.

| 단계 | 에이전트 | 산출물 |
|---|---|---|
| 1. 계획 | `qa-planner` | 테스트 시나리오 명세 (JSON) |
| 2a. 단위/통합 | `vitest-writer` | `*.test.ts(x)` + `vitest.config.ts` |
| 2b. E2E | `playwright-writer` | `tests/e2e/*.spec.ts` + `playwright.config.ts` |
| 3. 실행·진단 | `qa-reviewer` | pass/fail 리포트 + 수정 지시 |

## 언제 사용하는가

사용자 요청이 다음 중 하나에 해당하면 자동 발동한다:

- 테스트 작성 / QA 해줘 / QC 검증
- 단위 테스트 / 통합 테스트 / E2E 테스트
- vitest / playwright / 커버리지 확인
- 회귀 테스트 / CI 설정
- Shadcn 컴포넌트 테스트 / Supabase RLS 테스트

## 전제 조건 (CLI 모드)

- **환경**: Claude Code CLI (Task 서브에이전트 + Bash 도구 사용 가능)
- **프로젝트**: `package.json` + `next.config.*` 존재하는 Next.js 13+ 프로젝트
- **Node.js**: 20+ (Next.js 15 요구)
- **패키지 매니저**: npm / pnpm / yarn 중 하나 (프로젝트의 lockfile로 판정)

### Playwright 실행 방침 (고정)

이 스킬은 **Playwright CLI 전용**. 다음 규칙을 반드시 준수:

- ✅ **허용**: `npx playwright test`, `npx playwright install`, `npx playwright show-report`, `npx playwright codegen` 등 공식 CLI 서브커맨드
- ✅ **허용**: `@playwright/test` 패키지의 `defineConfig` / `test` / `expect` 를 사용한 spec 파일 작성
- ❌ **금지**: Playwright MCP 서버 (`@playwright/mcp`) 경유 브라우저 조작
- ❌ **금지**: `chromium.launch()` 같은 Playwright Library(비-test) API로 커스텀 러너 작성
- ❌ **금지**: puppeteer / selenium / webdriverio 등 다른 도구 혼용
- ❌ **금지**: Claude의 별도 `playwright-cli` 스킬에 위임 (이 스킬은 자체 Bash로 직접 호출)

근거: 프로젝트 최상위 CLAUDE.md에 "검증(vitest) 및 테스트시 playwright cli 필히 사용" 명시됨.

## 사용 가능한 도구 스택

| 레이어 | 도구 | 설정 파일 |
|---|---|---|
| 단위·통합 | Vitest 2+ + Testing Library | `vitest.config.ts` |
| E2E | Playwright 1.48+ | `playwright.config.ts` |
| 커버리지 | `@vitest/coverage-v8` | vitest.config의 `coverage` 필드 |
| DB 모킹 | `@supabase/supabase-js` 테스트 클라이언트 or MSW | `tests/mocks/` |
| 컴포넌트 테스트 환경 | `happy-dom` (권장) 또는 `jsdom` | vitest.config `environment` |

---

## 메인 오케스트레이션 흐름

### 0단계 — 프로젝트 구조 감지 (필수 선행)

매 요청마다 **먼저** 다음을 수행한다:

```bash
# 프로젝트 루트 확인
ls package.json next.config.* 2>/dev/null

# 기존 테스트 인프라 확인
ls vitest.config.* playwright.config.* 2>/dev/null
ls tests/ __tests__/ 2>/dev/null

# 패키지 매니저 판정
ls package-lock.json pnpm-lock.yaml yarn.lock 2>/dev/null
```

판정 결과에 따라:
- **신규**: qa-planner가 의존성 설치 + 설정 파일 생성을 포함한 시나리오 작성
- **기존**: 기존 설정 준수, 누락 시나리오만 보강

### 1단계 — qa-planner 호출

```
Task(
  subagent_type="qa-planner",
  prompt="""
  사용자 요구사항: {자연어 요구}
  프로젝트 루트: {absolute path}
  감지된 스택:
    - 패키지 매니저: {npm|pnpm|yarn}
    - 기존 vitest 설정: {있음/없음}
    - 기존 playwright 설정: {있음/없음}
    - Supabase 사용: {import 검색 결과}
    - Shadcn/UI 사용: {components/ui/ 존재 여부}

  다음 형식의 JSON 테스트 플랜을 반환하세요:
  {
    "unit": [{ "target": "파일경로", "cases": [...] }],
    "integration": [{ "feature": "기능명", "cases": [...] }],
    "e2e": [{ "flow": "사용자 여정", "steps": [...] }],
    "coverage_targets": { "lines": 80, "functions": 80 },
    "ci": { "needed": true|false, "workflow_name": "..." }
  }
  """
)
```

### 2단계 — vitest-writer + playwright-writer 병렬 호출

qa-planner의 결과에서 `unit` + `integration` 부분은 `vitest-writer`, `e2e` 부분은 `playwright-writer`에게 **동시 메시지**로 보낸다 (두 Task 호출을 한 응답에 담음). 작성이 끝나면 파일이 프로젝트에 기록된다.

```
# 같은 응답 안에 두 Task 호출:
Task(subagent_type="vitest-writer", prompt=<unit+integration 시나리오>)
Task(subagent_type="playwright-writer", prompt=<e2e 시나리오>)
```

### 3단계 — 실행

writer들이 파일 작성을 완료하면 `scripts/pipeline.mjs` 또는 직접 명령으로 실행한다.

```bash
# 단위·통합 (Vitest) — vitest의 --outputFile 플래그로 JSON 저장
npx vitest run --reporter=json --outputFile=/tmp/vitest-results.json

# 커버리지 포함
npx vitest run --coverage

# E2E (Playwright) — playwright.config.ts의 webServer 설정이 dev 서버를 자동 기동·재사용
# 별도로 dev를 띄울 필요 없음. JSON 리포터는 stdout이므로 리다이렉션
npx playwright test --reporter=json > /tmp/playwright-results.json
```

**중요**:
- `npm install`, 커버리지 수집 등 **장기 실행 명령은 반드시 `run_in_background: true`** 로 실행
- `playwright test` 는 여러 브라우저 프로젝트면 수 분 소요 가능 → 대형 프로젝트는 background 권장
- `vitest run` 은 일반적으로 수 초 → foreground OK
- Playwright dev 서버는 `playwright.config.ts` 의 `webServer.command` 가 처리. 오케스트레이터가 수동으로 `npm run dev` 띄우지 말 것 (포트 충돌 위험)

### 4단계 — qa-reviewer 호출

```
Task(
  subagent_type="qa-reviewer",
  prompt="""
  실행 결과 파일:
    - /tmp/vitest-results.json
    - /tmp/playwright-results.json
    - coverage/coverage-summary.json (있다면)

  기대 커버리지: lines >= 80, functions >= 80
  프로젝트 루트: {path}

  다음 JSON을 반환하세요:
  {
    "verdict": "passed" | "warn" | "failed",
    "summary": { "vitest": {...}, "playwright": {...}, "coverage": {...} },
    "failures": [{ "test": "...", "cause": "...", "fix_hint": "..." }],
    "next_actions": ["앱 코드 수정 필요 지점", "테스트 코드 보정", "CI 설정"]
  }
  """
)
```

### 5단계 — 사용자 보고 + 필요 시 수정 루프

`verdict`가 `failed`이고 원인이 **테스트 코드 쪽**이면 qa-reviewer의 `next_actions`를 근거로 해당 writer를 **재호출**한다 (최대 2회 반복). 원인이 **앱 코드 쪽**이면 사용자에게 구체 수정 지시를 제시하고 종료(앱 코드 수정은 이 스킬의 스코프 외 — 별도 요청 필요).

---

## 각 에이전트 스코프 요약

### qa-planner
- **입력**: 자연어 요구 + 프로젝트 구조
- **산출**: 테스트 플랜 JSON (unit/integration/e2e/coverage/ci)
- **맡지 않는 일**: 실제 테스트 코드 작성·실행

### vitest-writer
- **입력**: unit + integration 시나리오
- **산출**: 테스트 파일 + (필요 시) `vitest.config.ts` + MSW 핸들러
- **대상**: 컴포넌트 (Testing Library), 훅 (renderHook), 유틸 함수, API Route
- **맡지 않는 일**: E2E, 브라우저 기반 테스트

### playwright-writer
- **입력**: e2e 시나리오
- **산출**: `tests/e2e/*.spec.ts` + `playwright.config.ts` + fixtures
- **대상**: 사용자 여정 (로그인→CRUD→로그아웃), 시각 회귀, 접근성
- **맡지 않는 일**: 단위·통합 테스트, 컴포넌트 격리 테스트

### qa-reviewer
- **입력**: 테스트 실행 결과 + 커버리지
- **산출**: verdict + failures + next_actions
- **맡지 않는 일**: 테스트 코드 직접 수정 (지시만 생성)

---

## 기술 스택별 패턴 참조

상세 패턴은 별도 파일로 분리되어 있다. qa-planner / writer가 필요 시 읽는다.

| 파일 | 내용 |
|---|---|
| `references/nextjs-testing-patterns.md` | App Router, Server Components, Route Handlers, `next/navigation` 모킹 |
| `references/shadcn-component-testing.md` | Radix UI primitives, Dialog/Popover/DropdownMenu 테스트 팁 |
| `references/supabase-testing-patterns.md` | auth 세션 모킹, RLS 검증, Realtime 구독, Edge Function |
| `references/vitest-config.md` | 권장 vitest.config.ts (Next.js + React 19 + happy-dom) |
| `references/playwright-config.md` | baseURL, webServer 자동 기동, projects(chromium/firefox/webkit) |
| `references/github-actions-ci.md` | `.github/workflows/qa.yml` 템플릿 (vitest + playwright + coverage artifacts) |

---

## 실행 체크리스트 (매 세션)

오케스트레이터(메인 스킬)가 반드시 순서대로 수행:

- [ ] 0. 프로젝트 구조 감지 (Bash로 파일 확인)
- [ ] 1. qa-planner 호출 → 플랜 JSON 수신
- [ ] 2. 사용자에게 플랜 요약 제시 (테스트 개수, 대상, 예상 시간)
- [ ] 3. vitest-writer + playwright-writer **같은 응답에서 병렬 호출**
- [ ] 4. 의존성 미설치 시 `npm install --save-dev <deps>` (background)
- [ ] 5. vitest 실행 → JSON 결과 저장
- [ ] 6. Playwright 실행 (`playwright.config.ts`의 `webServer` 설정이 dev 서버를 자동 기동·재사용). 별도로 `npm run dev` 를 띄울 필요 없음 — 이미 3000 포트를 다른 프로세스가 점유 중이면 `reuseExistingServer: !CI` 옵션이 자동으로 감지해 재사용
- [ ] 7. qa-reviewer 호출 → verdict 수신
- [ ] 8. 사용자에게 최종 리포트 제시 (pass/fail, 커버리지, 다음 단계)
- [ ] 9. verdict=failed 이고 원인이 테스트 코드면 writer 재호출 (최대 2회)

---

## 하지 말아야 하는 일

- ❌ 앱 소스 코드 수정 (테스트 코드와 설정 파일만 수정 가능)
- ❌ 사용자 확인 없이 기존 테스트 파일 대량 삭제·재작성 (보강 원칙)
- ❌ `--force`/`--no-verify`/`--skip` 플래그로 검증 회피
- ❌ Playwright 테스트에서 `page.waitForTimeout(arbitrary ms)` 남발 (대신 `waitFor` + expect 매처 사용)
- ❌ Supabase 실제 프로덕션 인스턴스에 대한 destructive 테스트 (반드시 로컬 or 테스트 프로젝트 사용)
- ❌ 커버리지 수치만으로 성공 판정 (실제 assertion의 의미성도 qa-reviewer가 검토)

---

## 스코프 외 (명시적으로 제외)

- 수동 시각 회귀 리뷰 (Percy/Chromatic 연동은 추후 확장)
- 부하 테스트(k6, Artillery) — QA 스코프와 분리
- 보안 테스트(OWASP ZAP) — security-reviewer 에이전트로 별도 위임
- 모바일 앱 테스트 (React Native, Detox 등)
- 앱 로직 결함 자체 수정 (테스트 실패가 앱 버그를 지목하면 사용자에게 알리고 종료)

---

## 파일 근거 / 주요 참조

- Vitest 공식: https://vitest.dev/
- Playwright 공식: https://playwright.dev/
- Testing Library: https://testing-library.com/
- Next.js Testing: https://nextjs.org/docs/app/building-your-application/testing
- Supabase Testing: https://supabase.com/docs/guides/local-development/testing/overview
- Shadcn/UI: https://ui.shadcn.com/

각 에이전트 파일(`agents/*.md`)과 references(`references/*.md`)가 이 스킬의 실제 동작 세부를 담는다. 변경 이력은 `README.md` + git log를 참조.
