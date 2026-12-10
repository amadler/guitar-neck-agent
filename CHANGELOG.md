# Changelog

## Unreleased

### Chat Interface — AG-UI Migration (PR 1–4)

- **PR 1:** Backend — nowy endpoint `POST /api/chat/ag-ui` z `EventEncoder` (SSE), blokada wątku (409), `AbortController` dla anulowania, testy Supertest z HttpAgent
- **PR 2:** Free Chat za flagą — instalacja `@copilotkit/angular@0.7.0` + `@ag-ui/client@1.0.5`, wybór transportu za flagą w `ChatApiService`
- **PR 3:** Lesson Mode za flagą — pauza na `RUN_FINISHED.outcome.type === "interrupt"`, start lekcji (`lesson-start`), zgłoszenie ćwiczenia (`exercise-submitted`), checkpoint po odświeżeniu
- **PR 4:** Wdrożenie i cleanup — testy za Caddy, włączenie flag, decyzja o usunięciu NDJSON, usunięcie martwego kodu (`ChatResponseEvent`, `commandQueue`, NDJSON headers)
- **Branch:** `master` (maintenance commit)
- **ADR:** [`docs/adr/0001-adopt-agui-protocol.md`](docs/adr/0001-adopt-agui-protocol.md)
- **Plan:** [`plans/agui-migration-plan.md`](plans/agui-migration-plan.md)

---

## 2026-12-09 — Audit backlogu + archiwizacja planu password management

### Audit backlogu
- Zweryfikowano wszystkie itemy [x] względem kodu — wszystkie zrealizowane poprawnie
- Zaktualizowano blocker VPS Deployment: Faza 2 (pliki konfiguracyjne) ukończona, blocker zmieniony na DNS + operacje serwerowe

### Archiwizacja
- Zarchiwizowano [`plans/password-change-and-case-insensitive-email.md`](plans/password-change-and-case-insensitive-email.md) — w pełni zrealizowany (P01-P06)
- Zaktualizowano referencję w [`BACKLOG.md`](BACKLOG.md)

---

## 2026-12-09 — Izolacja zapisów stanu między kontami (fix bezpieczeństwa)

### Problem
- **PUT `/api/chat/threads/:id/state`** nie weryfikował właściciela przed aktualizacją przy konflikcie — wystarczyło znać `threadId` innego użytkownika, by nadpisać jego stan.
- **DELETE `/api/chat/threads/:id/state`** pomijał `userId` w warunku usuwania — każdy mógł usunąć stan dowolnego wątku.

### Zmiany w [`src/routes/session.ts`](src/routes/session.ts)
- **PUT**: Przed upsertem sprawdzane jest, czy istniejący rekord należy do bieżącego użytkownika. Jeśli nie — `403`. Przy pierwszym zapisie (brak rekordu) `userId` jest ustawiany z sesji.
- **DELETE**: Dodano weryfikację właściciela przed usunięciem. Rekord cudzego użytkownika zwraca `403`. Brak rekordu zwraca `404`.

### Testy
- **Nowy plik:** [`src/routes/session.spec.ts`](src/routes/session.spec.ts) — 6 testów izolacji dwóch kont:
  - PUT: zapis własny (pierwszy i aktualizacja)
  - PUT: odrzucenie zapisu dla cudzego threadId (`403`)
  - DELETE: usunięcie własne + weryfikacja braku
  - DELETE: odrzucenie usunięcia cudzego stanu (`403`) + weryfikacja nienaruszalności
  - DELETE: `404` dla nieistniejącego stanu

---

## 2026-10-13 — Emails wysyłane we wszystkich środowiskach (w tym dev)

### Zmiana
- **Usunięto dev-guard** w [`src/email/service.ts`](src/email/service.ts) — wcześniej w trybie dev email był tylko logowany do konsoli zamiast wysyłany. Teraz `nodemailer` wysyła email przez SMTP w każdym środowisku (`NODE_ENV` nie ma znaczenia).
- **Nowy plik:** [`.env.example`](.env.example) — szablon z wszystkimi zmiennymi, w tym SMTP (README już go wymagał, ale plik nie istniał).
- **Aktualizacja:** [`README.md`](README.md) — udokumentowane zmienne SMTP i opcje lokalnego odbioru emaili (Mailpit / realny SMTP).
- **Wymagana konfiguracja:** aby maile faktycznie docierały, ustaw prawdziwe `SMTP_USER` / `SMTP_PASS` / `SMTP_HOST` w `.env` (lub użyj lokalnego Mailpita na porcie 1025).

---

## 2026-10-06 — Password management: case-insensitive email, change password, password reset

### Case-insensitive email
- **Problem:** Rejestracja i logowanie były case-sensitive — "User@example.com" i "user@example.com" to dwa różne konta.
- **Zmiany w [`src/auth/routes.ts`](src/auth/routes.ts):**
  - `email.toLowerCase()` przy sprawdzaniu duplikatu w rejestracji
  - `email.toLowerCase()` przy zapisie nowego użytkownika
  - `email.toLowerCase()` przy szukaniu użytkownika w loginie

### Zmiana hasła — `PUT /api/auth/password`
- **Nowy endpoint** w [`src/auth/routes.ts`](src/auth/routes.ts) — wymaga autoryzacji sesji, weryfikuje `currentPassword` przez `bcrypt.compare`, zapisuje nowy hash.
- Sesja pozostaje aktywna po zmianie hasła.

### Reset hasła — `POST /api/auth/forgot-password` i `POST /api/auth/reset-password`
- **Nowa zależność:** `nodemailer` — wysyłka emaili przez SMTP
- **Nowa tabela:** [`src/db/schema/password_reset_tokens.ts`](src/db/schema/password_reset_tokens.ts) — token + userId + expiresAt + used
- **Nowy serwis:** [`src/email/service.ts`](src/email/service.ts) — wysyłka emaili z linkiem resetującym (w dev loguje do konsoli)
- **Nowe endpointy** w [`src/auth/routes.ts`](src/auth/routes.ts):
  - `POST /api/auth/forgot-password` — generuje token, wysyła email (zawsze zwraca 200 — ochrona przed enumeracją emaili)
  - `POST /api/auth/reset-password` — weryfikuje token, zmienia hasło, oznacza token jako użyty
- **Nowe zmienne `.env`:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `APP_URL`

### Testy
- **Nowy plik:** [`src/auth/routes.spec.ts`](src/auth/routes.spec.ts) — 13 testów dla case-insensitivity, change password, forgot-password, reset-password

---

## 2026-10-05 — Refaktor lesson execution + cleanup emitCommand

### Refaktor lesson execution
- **Cel:** Usunięcie `LessonGuard` (one-command-per-round), umożliwienie wielu sekwencyjnych komend w lesson mode, dodanie konfiguracji gęstości interakcji.
- **Zmiany:**
  - Usunięto [`src/lesson-guard.ts`](src/lesson-guard.ts) i [`src/lesson-guard.spec.ts`](src/lesson-guard.spec.ts) — cały mechanizm guarda usunięty
  - Dodano **command sequencer** (promise queue) w [`src/routes/chat.ts`](src/routes/chat.ts) — gwarantuje deterministyczną kolejność emisji przy równoległych tool callach LLM
  - Dodano `executeCommand` do [`src/tools/domain-tools.ts`](src/tools/domain-tools.ts) i [`src/agent.ts`](src/agent.ts) — wszystkie tooli używają `await ctx.executeCommand(command)`
  - Dodano `interactionDensity` config (`frequent` / `balanced` / `mostly-teach`) — walidacja w [`src/index.ts`](src/index.ts), iniekcja do `LESSON_SYSTEM_PROMPT` w [`src/agent.ts`](src/agent.ts)
  - Zaktualizowano testy w [`src/tools/domain-tools.spec.ts`](src/tools/domain-tools.spec.ts) — usunięto guard tests, dodano multi-command, ordering, snapshot-semantics (13 testów)

### Cleanup: usunięcie dead code — emitCommand
- `emitCommand` był zdefiniowany w `AgentRunContext` i `ToolContext`, ale żaden tool go nie wołał — wszystkie szły przez `executeCommand`.
- Usunięto z 4 plików: [`src/agent.ts`](src/agent.ts), [`src/tools/domain-tools.ts`](src/tools/domain-tools.ts), [`src/routes/chat.ts`](src/routes/chat.ts), [`src/tools/domain-tools.spec.ts`](src/tools/domain-tools.spec.ts)

---

## 2026-10-04 — Weryfikacja planów i archiwizacja

Zweryfikowano wszystkie 8 planów względem kodu. Zaktualizowano BACKLOG i zarchiwizowano zrealizowane plany.

### Zmiany

- **Nowe:** [`docs/`](docs/) — katalog z dokumentacją (przeniesiono z `plans/`):
  - [`docs/frontend-integration-instructions.md`](docs/frontend-integration-instructions.md) — instrukcje integracji frontendu
  - [`docs/deepagents-frontend-research.md`](docs/deepagents-frontend-research.md) — research DeepAgents SDK
- **Archiwum:** [`archived-plans-04.10.2026.zip`](archived-plans-04.10.2026.zip) — zarchiwizowane zrealizowane plany:
  - `backend-architecture.md` (P1–P7 w pełni wdrożone)
  - `fix-db-connection-and-error-handling.md` (wszystkie 11 itemów wdrożone)
  - `lesson-round-guard.md` (w pełni wdrożone)
  - `show-interval-array.md` (w pełni wdrożone)
- **Aktualizacja:** [`BACKLOG.md`](BACKLOG.md) — oczyszczono z wykonanych itemów, przeniesiono do osobnego pliku

---

## 2026-09-19 — Fix: LessonGuard return zamiast throw

`LessonGuard.checkCommand()` i `checkQuery()` zmienione z `throw Error` na `return string | null`.
Tool sprawdza return value i zwraca `{ error, action: "blocked" }` zamiast crashować stream przez `pending.rejectOutput`.

---

## 2026-09-18 — Runtime Lesson Round Guard

Dodano `LessonGuard` — per-request runtime guard egzekwujący regułę "jedno narzędzie domenowe na rundę" w lesson mode.

### Zmiany

- **Nowy:** [`src/lesson-guard.ts`](src/lesson-guard.ts) — klasa `LessonGuard` z `checkCommand()`, `checkQuery()`, `reset()`
- **Nowy:** [`src/lesson-guard.spec.ts`](src/lesson-guard.spec.ts) — 10 testów jednostkowych
- **Zmiana:** [`src/tools/domain-tools.ts`](src/tools/domain-tools.ts) — `ToolContext` dostaje `lessonGuard?`, wszystkie tooly sprawdzają guard, `waitForUserTool` zmieniony na factory
- **Zmiana:** [`src/agent.ts`](src/agent.ts) — `createAgent` tworzy `LessonGuard` per request w lesson mode
- **Zmiana:** [`src/types/prompts.ts`](src/types/prompts.ts) — `BASE_SYSTEM_PROMPT` bez ograniczeń rundy, `LESSON_SYSTEM_PROMPT` informuje o runtime guardzie
- **Zmiana:** [`src/tools/domain-tools.spec.ts`](src/tools/domain-tools.spec.ts) — przepisany na obecne API, testuje guard integration

### Zasady guarda

| Scenariusz | Rezultat |
|---|---|
| query → command → wait | ✅ |
| query → query → command → wait | ✅ |
| command → command | ❌ blokowane |
| command → query | ❌ blokowane |
| zwykły chat (lessonMode=false) | ✅ brak limitu |
| resume po interrupt | ✅ nowy guard, czysty stan |