# Shadcn/UI (Radix) 컴포넌트 테스트 가이드

Shadcn/UI는 Radix UI primitives 기반. 대부분의 대화형 컴포넌트가 **portal 렌더링**과 **accessible role**을 사용한다.

## 1. 핵심 원칙

- Shadcn 컴포넌트 자체(`components/ui/*`)는 대부분 **테스트 제외** 대상. 이미 Radix가 검증함.
- 테스트 대상은 **Shadcn을 조합해 만든 당신의 컴포넌트**: 로그인 폼, 데이터 테이블, 대시보드 카드 등.
- Radix portal 때문에 **`screen.getBy*` 대신 `within(document.body)` 또는 Playwright**가 더 안정적.

## 2. 컴포넌트별 로케이터 치트시트

### Dialog / AlertDialog / Sheet

Portal로 `<body>` 직하위에 렌더. Vitest + Testing Library에서:

```ts
// 트리거 클릭 후
await user.click(screen.getByRole('button', { name: '열기' }));

// dialog 자체
const dialog = screen.getByRole('dialog');
expect(dialog).toBeVisible();

// dialog 내부 요소
import { within } from '@testing-library/react';
const input = within(dialog).getByLabelText('제목');
```

Playwright:

```ts
await page.getByRole('button', { name: '열기' }).click();
const dialog = page.getByRole('dialog');
await expect(dialog).toBeVisible();
await dialog.getByLabel('제목').fill('Hi');
```

### DropdownMenu / ContextMenu

```ts
// Vitest
await user.click(screen.getByRole('button', { name: '메뉴' }));
const menu = screen.getByRole('menu');
await user.click(within(menu).getByRole('menuitem', { name: '삭제' }));

// Playwright
await page.getByRole('button', { name: '메뉴' }).click();
await page.getByRole('menuitem', { name: '삭제' }).click();
```

### Select

Radix Select는 native `<select>`가 아님. 실제 option이 portal에 렌더:

```ts
// Vitest
await user.click(screen.getByRole('combobox'));  // Select trigger
await user.click(screen.getByRole('option', { name: 'Apple' }));
expect(screen.getByRole('combobox')).toHaveTextContent('Apple');

// Playwright
await page.getByRole('combobox').click();
await page.getByRole('option', { name: 'Apple' }).click();
```

### Popover

Radix Popover는 role="dialog"를 가짐 (2024+ 버전):

```ts
await user.click(screen.getByRole('button', { name: '정보' }));
expect(screen.getByRole('dialog')).toBeVisible();
```

### Tabs

```ts
await user.click(screen.getByRole('tab', { name: '설정' }));
const panel = screen.getByRole('tabpanel', { name: '설정' });
expect(within(panel).getByLabelText('이메일')).toBeInTheDocument();
```

### Checkbox / Switch / RadioGroup

```ts
const checkbox = screen.getByRole('checkbox', { name: '동의합니다' });
expect(checkbox).not.toBeChecked();
await user.click(checkbox);
expect(checkbox).toBeChecked();

// Radio
const radio = screen.getByRole('radio', { name: '옵션 1' });
```

### Command (cmdk)

```ts
// Trigger 클릭 후 검색어 입력
await user.click(screen.getByRole('button', { name: '검색' }));
const input = screen.getByRole('combobox');  // cmdk는 combobox role
await user.type(input, 'apple');
await user.click(screen.getByRole('option', { name: /apple/i }));
```

### Toast (Sonner)

Sonner는 Shadcn과 함께 자주 쓰임:

```ts
// Vitest — Sonner는 status role 사용
const toast = await screen.findByRole('status');
expect(toast).toHaveTextContent('저장되었습니다');

// Playwright
const toast = page.getByRole('status');
await expect(toast).toContainText('저장');
```

### Form (react-hook-form + zod)

Shadcn Form은 `<FormMessage>` 가 role="alert":

```ts
// 제출 후 validation error
await user.click(screen.getByRole('button', { name: '저장' }));
const errors = screen.getAllByRole('alert');
expect(errors).toHaveLength(2); // title, content 누락
```

## 3. 흔한 함정

### ❌ `getByText` 로 Dialog 내부 찾기 실패

```ts
// 안됨: Dialog는 portal이라 screen.getByText가 못 찾을 수 있음
expect(screen.getByText('제목')).toBeInTheDocument();
```

```ts
// 해결
const dialog = screen.getByRole('dialog');
expect(within(dialog).getByText('제목')).toBeInTheDocument();
```

### ❌ happy-dom에서 Radix가 `ResizeObserver` 찾지 못함

Radix의 Select/Popover 등은 ResizeObserver 사용. happy-dom 신버전은 기본 제공하지만, 구버전이면 setup에 polyfill:

```ts
// tests/setup.ts
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
```

### ❌ `pointerEvents` 관련 오류

jsdom/happy-dom은 `hasPointerCapture` 미지원. 필요 시:

```ts
Element.prototype.hasPointerCapture = () => false;
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};
```

### ❌ Select의 option이 "not visible"

Radix Select는 드롭다운 열리기 전 option이 숨겨져 있음. 반드시 trigger 먼저 클릭.

## 4. 접근성 기본 체크리스트

Shadcn 조합 시 자주 놓치는 a11y:

- [ ] IconButton에 `aria-label` 또는 `title` 있는가
- [ ] Form field와 label이 htmlFor로 연결되었는가
- [ ] Error message가 `role="alert"` 또는 `aria-live="polite"` 인가
- [ ] Modal 열면 포커스가 내부로 이동하는가 (Radix가 자동 처리)
- [ ] ESC로 Modal/Dialog 닫히는가 (Radix 기본 동작)

Playwright + axe로 검증:

```ts
import AxeBuilder from '@axe-core/playwright';
test('a11y 위반 없음', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page })
    .exclude('.marketing-banner')  // 제외 섹션
    .analyze();
  expect(results.violations).toEqual([]);
});
```

## 5. 스냅샷보다 의미 있는 assertion

Shadcn 컴포넌트를 snapshot으로 찍으면 Radix internal이 자주 바뀌어 브레이크됨. 대신:

- 특정 텍스트 존재 여부
- 특정 속성 (aria-expanded, data-state)
- 스타일 클래스가 아닌 **시각적 결과** (Playwright screenshot)
