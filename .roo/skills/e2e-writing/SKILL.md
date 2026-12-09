---
name: e2e-writing
description: Write Playwright E2E tests with Gherkin story documents, Page Objects, and helper refactoring. Protects existing tests from modification.
---

# E2E Writing

Use this skill when you want to add Playwright E2E tests for a specific feature or area.

**This is an ON-DEMAND skill** — not part of the standard implementation pipeline.
Call it explicitly when you need E2E coverage.

## When NOT to use

- Do NOT use this skill as part of every feature implementation
- E2E tests are written on request, not per-backlog-item
- Unit/integration tests are the default — use those in the pipeline

---

## Purpose

E2E tests guard against regressions introduced by AI agents. They are systemic (no mocking unless unavoidable) and must not be silently modified to fit implementation.

---

## CRITICAL RULES

### Existing tests are READ-ONLY

- NEVER modify an existing `*.spec.ts` file
- If you believe a test needs changing: STOP, report to the user, wait for explicit approval
- Only create NEW spec files
- The pre-commit hook enforces this — modifications to existing spec files will be rejected

### No mocking without justification

- Mock only when there is NO alternative (e.g. auth guard, third-party API)
- Every mock must be documented with a comment explaining WHY
- Prefer real API calls and real UI interaction

### Story before test

- Every test MUST have a corresponding story document
- Write the story FIRST, then the test
- Stories go in `e2e/stories/`

---

## Workflow

### Phase 1: Write the Story (user-story-creator mode)

1. Switch to **user-story-creator** mode if available
2. Create a story document in `e2e/stories/STORY-NNN-description.md`
3. Use Gherkin-like format for humans:

```markdown
# STORY-NNN: Short title

Jako <rola> chcę <czynność> żeby <korzyść>.

GIVEN <warunek początkowy>
AND <dodatkowy warunek>
WHEN <akcja>
AND <dodatkowa akcja>
THEN <oczekiwany rezultat>
AND <dodatkowy rezultat>

## Test coverage

- `e2e/regression/feature.spec.ts`

## Edge cases

- <przypadek brzegowy 1>
- <przypadek brzegowy 2>
```

4. Return to this skill after the story is written

### Phase 2: Write the Test (code mode)

1. Prerequisites:
   - Frontend running on `localhost:4200` (`npm start`)
   - Backend running (started manually by user)

2. Create test file in the appropriate directory:
   - `e2e/smoke/` — quick happy-path tests (1-2 assertions, <50 lines)
   - `e2e/regression/` — detailed scenario tests (full coverage)

3. Test structure:

```typescript
import { test, expect } from "@playwright/test";
import { LoginPage } from "../pages/login.page";

test.describe("Feature name", () => {
  test("should do something specific", async ({ page }) => {
    // Arrange
    const loginPage = new LoginPage(page);
    await loginPage.loginAsTestUser();

    // Act
    // ... user actions ...

    // Assert
    await expect(page.locator(".selector")).toBeVisible();
  });
});
```

4. Rules:
   - No duplicating selectors — use Page Objects
   - No duplicating setup logic — use helpers
   - Use `page.locator()` with semantic selectors (data-testid preferred)
   - Avoid `page.waitForTimeout()` — use `waitForSelector()` or `waitForResponse()`
   - Every test must be independently runnable
   - Keep tests focused: one logical assertion per test

### Phase 3: Refactor

After the test passes, extract:

1. **Page Objects** (`e2e/pages/`) — for reusable page interactions
2. **Helpers** (`e2e/helpers/`) — for shared setup and utilities
3. Verify: `npx playwright test` passes

### Phase 4: If a test needs modification (HITL)

1. STOP
2. Report to user:
   - Which test needs changing
   - Why (what changed in the app)
   - What the modification would be
3. Wait for explicit user approval
4. Only then make the change

---

## Directory Structure

```
e2e/
  stories/          # Gherkin-like story documents (markdown)
  smoke/            # Quick happy-path tests
  regression/       # Detailed scenario tests
  pages/            # Page Objects
  helpers/          # Shared utilities and setup
```

---

## Prerequisites

- `npm install` (Playwright is a dev dependency)
- `npx playwright install` (browsers)
- Frontend: `npm start` (localhost:4200)
- Backend: running on configured port (started manually by user)

---

## Running Tests

```bash
npx playwright test                          # All tests
npx playwright test e2e/regression/file.spec.ts  # Single file
npx playwright test --ui                     # UI mode
npx playwright test --debug                  # Debug mode
```

---

## Checklist (BEFORE attempt_completion)

```
[OK] E2E test created: <filename>
   - Story document: [OK] (e2e/stories/STORY-NNN-*.md)
   - Test file: [OK] (e2e/smoke|regression/*.spec.ts)
   - Page Objects extracted: [OK]/N/A
   - Helpers extracted: [OK]/N/A
   - Test passes: [OK] (npx playwright test)
   - No existing tests modified: [OK]
```
