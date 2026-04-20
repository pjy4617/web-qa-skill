# web-qa-skill — Next.js + Shadcn/UI + Supabase QA/QC 스킬

Next.js 기반 웹 애플리케이션의 **테스트 코드 생성·실행·진단·CI 설정**을 4-agent 오케스트레이션으로 자동화하는 Claude Code 스킬.

## 구성

| 경로 | 역할 |
|---|---|
| `SKILL.md` | 오케스트레이터 (planner → [vitest-writer ∥ playwright-writer] → reviewer 루프) |
| `agents/qa-planner.md` | 프로젝트 스캔 + 테스트 플랜 JSON 수립 |
| `agents/vitest-writer.md` | 단위·통합 `.test.tsx` 파일 작성 (Vitest + Testing Library + MSW) |
| `agents/playwright-writer.md` | E2E `.spec.ts` 파일 작성 (Playwright + POM + fixtures) |
| `agents/qa-reviewer.md` | vitest/playwright 결과·커버리지 분석 → verdict + 수정 지시 |
| `scripts/pipeline.mjs` | CLI 오케스트레이터 (vitest run + playwright test) |
| `scripts/parse_results.mjs` | 결과 JSON을 reviewer 입력 형식으로 정규화 |
| `scripts/coverage_check.mjs` | 커버리지 임계치 검사 + 부족 파일 top-N |
| `references/` | Next.js/Shadcn/Supabase 테스트 패턴, vitest/playwright/CI 설정 |
| `evals/evals.json` | 7개 테스트 시나리오 |

## 에이전트 흐름

```
사용자 요청
   ↓
[0] 프로젝트 구조 감지 (오케스트레이터가 Bash로 직접 수행)
   ↓
[1] qa-planner → 테스트 플랜 JSON
   ↓
[2] vitest-writer + playwright-writer 병렬 호출
       ↓              ↓
   .test.tsx 파일    .spec.ts 파일
   vitest.config    playwright.config
   MSW handlers     POM/fixtures
   ↓
[3] 테스트 실행 (scripts/pipeline.mjs 또는 npm run test + npx playwright test)
   ↓
[4] qa-reviewer → verdict(passed/warn/failed) + failures + next_actions
   ↓
[5] verdict=failed 이고 test_code 원인이면 writer 재호출 (최대 2회)
```

## 설치

### 로컬 + 프로젝트에 연결

```bash
# 스킬 원본 클론 (이미 있으면 skip)
git clone git@github.com:pjy4617/web-qa-skill.git /home/pjy4617/Repos/web-qa-skill

# Claude Code 프로젝트(.claude/)에 심볼릭 링크 또는 복사
mkdir -p /path/to/your-project/.claude/skills/web-qa
cp -r /home/pjy4617/Repos/web-qa-skill/* /path/to/your-project/.claude/skills/web-qa/

# 에이전트는 .claude/agents/ 로 개별 링크 (권장)
for a in qa-planner vitest-writer playwright-writer qa-reviewer; do
  cp /home/pjy4617/Repos/web-qa-skill/agents/$a.md /path/to/your-project/.claude/agents/
done
```

## 수동 사용법

### 파이프라인 실행

```bash
# vitest + playwright 모두
node scripts/pipeline.mjs --project-root /path/to/app --coverage

# vitest만
node scripts/pipeline.mjs --project-root . --only vitest --coverage

# playwright만
node scripts/pipeline.mjs --project-root . --only playwright
```

### 결과 파싱

```bash
node scripts/parse_results.mjs \
  --vitest /tmp/vitest-results.json \
  --playwright /tmp/playwright-results.json \
  --coverage coverage/coverage-summary.json \
  --out /tmp/qa-input.json
```

### 커버리지 점검

```bash
node scripts/coverage_check.mjs --summary coverage/coverage-summary.json \
  --lines 80 --functions 80 --branches 70
```

## 필수 환경

- **Node.js 20+** (Vitest 2.x / Next.js 15 요구)
- **Docker** (Playwright + 로컬 Supabase 사용 시)

## 지원 스택

- Next.js 13+ (App Router 권장, Pages Router 부분 지원)
- React 18 / 19
- Shadcn/UI (Radix primitives)
- Supabase (auth, database, storage, realtime, edge functions)
- Vitest 2.x + Testing Library + happy-dom / jsdom
- Playwright 1.48+
- MSW 2.x (네트워크 모킹)

## 스킬 트리거

다음 요청에 자동 발동:

- "테스트 작성해줘" / "QA 해줘" / "QC 검증"
- "단위 테스트" / "통합 테스트" / "E2E 테스트"
- "vitest" / "playwright" / "커버리지 확인"
- "회귀 테스트" / "CI 설정"
- "Shadcn 컴포넌트 테스트" / "Supabase RLS 테스트"

## 알려진 제약

- Server Component는 Vitest에서 완전 렌더링 불가 → Playwright로 자동 전환
- RLS 정책 검증은 모킹 불가 → 로컬 Supabase 필요
- 시각 회귀(visual regression)는 Playwright 기본만 지원 (Percy/Chromatic 미포함)
- 부하 테스트·보안 테스트는 스코프 외 (각각 k6/security-reviewer 사용)

## 스코프 외

- 프로덕션 Supabase 인스턴스에 대한 destructive 테스트 (금지)
- 앱 소스 코드 자체 수정 (테스트가 앱 버그 지목 시 사용자에게 지시만)
- React Native / 모바일 앱 테스트
- OWASP ZAP 등 보안 테스트

## 파일 근거

- Vitest: https://vitest.dev/
- Playwright: https://playwright.dev/
- Testing Library: https://testing-library.com/
- Next.js Testing: https://nextjs.org/docs/app/building-your-application/testing
- Supabase Testing: https://supabase.com/docs/guides/local-development/testing/overview
- Shadcn/UI: https://ui.shadcn.com/

## 라이선스

MIT.
