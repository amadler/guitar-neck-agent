# Backlog

## Dependency Upgrades (Major Version Bumps)

### [ ] Migrate to zod v4
- **Current:** `^3.23.0`
- **Latest:** `4.6.5`
- **Risk:** Breaking changes — project uses `z.object()`, `z.string()`, `z.number()`, `z.enum()`, `z.array()`, `z.boolean()`, `z.infer()`, `.optional()`, `.describe()`, `.min()`, `.max()`, `.length()`. Need to audit which v3 APIs changed in v4.
- **Blocked by:** Code audit of zod usage patterns

### [ ] Migrate to express v5
- **Current:** `^4.21.0`
- **Latest:** `5.2.1`
- **Risk:** Breaking changes — removed callback-based middleware signatures, changed error handling.
- **Blocked by:** Code audit of route handlers and middleware in [`src/index.ts`](src/index.ts) and [`src/routes/chat.ts`](src/routes/chat.ts)

### [ ] Migrate to TypeScript v7
- **Current:** `^5.6.0`
- **Latest:** `7.0.2`
- **Risk:** Breaking changes — new syntax restrictions, potential compilation errors.
- **Blocked by:** Code audit of TypeScript features used

### [ ] Migrate to vitest v5
- **Current:** `^2.0.0`
- **Latest:** `5.0.1`
- **Risk:** Breaking changes — API changes, config format changes.
- **Blocked by:** Code audit of test files and vitest config

### [ ] Update @types/express to v5
- **Current:** `^4.17.21`
- **Latest:** `5.0.6`
- **Risk:** Requires express v5 — blocked until express migration is done.
- **Blocked by:** express v5 migration

## Chat Interface — AG-UI Migration

**Decyzja:** AG-UI + `@copilotkit/angular@0.7.0` + `@ag-ui/client@1.0.5`. Express + AG-UI adapter, zero nowych serwisów.
**Plan:** [`plans/agui-migration-plan.md`](plans/agui-migration-plan.md)
**Review:** [`plans/agui-migration-plan-review.md`](plans/agui-migration-plan-review.md)
**ADR:** [`docs/adr/0001-adopt-agui-protocol.md`](docs/adr/0001-adopt-agui-protocol.md)

### [ ] PR 1: Backend — kontrakt AG-UI i testy
- Nowy endpoint `POST /api/chat/ag-ui` obok istniejącego NDJSON
- `EventEncoder` z `@ag-ui/client` do SSE
- `getWriter(config)` w toolach do `CUSTOM` eventów (domain commandy)
- Blokada wątku (409 dla równoległych runów)
- `AbortController` dla anulowania
- Testy: Supertest, HttpAgent, kontrolowany model, kolejność, pauza, współistnienie z NDJSON
- **Zależności:** [`src/routes/chat.ts`](src/routes/chat.ts), [`src/tools/domain-tools.ts`](src/tools/domain-tools.ts)
- **Kryterium:** Prawdziwy HttpAgent przechodzi testy kontraktu strumienia

### [ ] PR 2: Free Chat za flagą
- Instalacja `@copilotkit/angular@0.7.0` + `@ag-ui/client@1.0.5` (frontend)
- Modyfikacja `ChatApiService` i `stream-helper.ts` — wybór transportu za flagą
- AG-UI eventy → istniejący model widoku
- Obsługa anulowania (`abortRun()`)
- **Zależności:** PR 1
- **Kryterium:** UI wyświetla pierwszy tekst przed końcem runu, zmiana gryfu między fragmentami

### [ ] PR 3: Lesson Mode za flagą
- Pauza: `RUN_FINISHED.outcome.type === "interrupt"` + `resume[]`
- Start lekcji (`intent: "lesson-start"`)
- Zgłoszenie ćwiczenia (`intent: "exercise-submitted"`)
- Powrót po odświeżeniu (checkpoint)
- **Zależności:** PR 2
- **Kryterium:** Start lekcji nie pokazuje promptu, powrót do NDJSON lekcji działa

### [ ] PR 4: Wdrożenie i cleanup
- Testy za Caddy (flush, proxy, rozłączenie)
- Włączenie flag dla obu trybów
- Decyzja o usunięciu NDJSON
- Usunięcie martwego kodu: `ChatResponseEvent`, `commandQueue`, NDJSON headers
- **Zależności:** PR 3
- **Kryterium:** Produkcyjny smoke test, możliwość powrotu bez migracji danych

### [ ] Chat message history (oddzielone od migracji)
- **Problem:** Brak historii wiadomości (persystencja po wylogowaniu), brak listy wątków.
- **Uwaga:** Rozdzielone od migracji transportu. AG-UI korzysta z istniejącego `session_state`. Rozbudowa modelu historii to osobne zadanie.
- **Do zrobienia:**
  - Nowa tabela `chat_messages` + migracja Drizzle
  - Endpointy: `GET /api/chat/threads`, `GET /api/chat/threads/:id/messages`, `DELETE /api/chat/threads/:id`
  - Zapis wiadomości przy `POST /api/chat` (i `POST /api/chat/ag-ui`)
  - Endpoint `POST /api/chat/suggestions`
  - Frontend: sidebar wątków, sugestie, markdown
- **Blocked by:** — (niezależne od AG-UI)

## Lesson / Exercise Execution

### [x] Exercise initial state — showIntervals
- **Problem:** Agent nie może zainicjować ćwiczenia z widocznym stanem na gryfie. Np. pyta "znajdź kwinty od A" ale nie pokazuje A na gryfie — uczeń nie ma punktu odniesienia.
- **Plan:** [`plans/exercise-initial-state.md`](plans/exercise-initial-state.md)
- **Rozwiązanie:** Dodano opcjonalne pole `showIntervals` do `StartExerciseCommand` — agent określa które interwały wyświetlić na gryfie na starcie ćwiczenia.
- **Backend (zrobione):**
  - [`src/types/contract.ts`](src/types/contract.ts) — dodano `showIntervals?: string[]` do `StartExerciseCommand`
  - [`src/tools/domain-tools.ts`](src/tools/domain-tools.ts) — dodano `showIntervals` do schemy i handlera
  - [`src/types/prompts.ts`](src/types/prompts.ts) — zaktualizowano prompt by agent używał `showIntervals`
  - [`src/tools/domain-tools.spec.ts`](src/tools/domain-tools.spec.ts) — dodano testy
- **Frontend (guitar-neck-ui):** Plan w [`plans/frontend-showIntervals.md`](plans/frontend-showIntervals.md) — implementacja trackowana w repo frontendowym
- ~~**Blocked by:** Refaktor lesson execution (usunięcie LessonGuard)~~ — odblokowane, refaktor wdrożony

### [x] Refaktor lesson execution — usunięcie LessonGuard
- **Plan:** [`plans/refactor-lesson-execution.md`](plans/refactor-lesson-execution.md)
- **Zrobione:**
  - Usunięto `src/lesson-guard.ts` i `src/lesson-guard.spec.ts`
  - Dodano command sequencer (promise queue) w `src/routes/chat.ts`
  - Dodano `executeCommand` do `ToolContext` i `AgentRunContext`
  - Wszystkie tooli używają `await ctx.executeCommand(command)` zamiast `emitCommand`
  - Dodano `interactionDensity` config (`frequent` / `balanced` / `mostly-teach`)
  - Walidacja `LESSON_INTERACTION_DENSITY` przy starcie w `src/index.ts`
  - Iniekcja `{{interactionDensity}}` do `LESSON_SYSTEM_PROMPT`
  - Usunięto `emitCommand` jako dead code (cleanup)
  - Testy: 13/13 pass (multi-command, ordering, snapshot semantics)

## VPS Deployment

### [ ] Wdrożenie na VPS (Virterion)
- **Plan:** [`plans/vps-deployment-plan.md`](plans/vps-deployment-plan.md) — blueprint wdrożenia na Virterion.
- **Stan:** VPS już istnieje (Debian 13, 185.204.53.197). Domena `amadler.pl` kupiona.
- **Faza 2 — pliki konfiguracyjne:** ✅ Zrobione
  - [`docker-compose.prod.yml`](docker-compose.prod.yml), [`Caddyfile.prod`](Caddyfile.prod), [`.dockerignore`](.dockerignore), [`Dockerfile`](Dockerfile) (z `NODE_ENV=production`), [`scripts/backup.sh`](scripts/backup.sh), [`scripts/restore.sh`](scripts/restore.sh)
- **Do zrobienia (Faza 0 + 3-7 — operacyjne):**
  - Sprawdzić czy Docker jest zainstalowany na serwerze
  - DNS: `guitar-app.amadler.pl` → `185.204.53.197`
  - Sklonować repo na VPS, skonfigurować `.env`
  - Deploy stacka + migracja bazy
  - Zbudować Angular SPA i skonfigurować Caddy do serwowania statik
  - Backupy (pg_dump cron + snapshots Virterion)
- **Blocker:** DNS + operacje na serwerze (Fazy 0, 3-7)

---

## UX Audit 2026-10-05

**Źródło:** [`C:\code\Guitar-neck-app\Guitar neck UI\plans\ux-ui-audit-2026-10-05.md`](file:///C:/code/Guitar-neck-app/Guitar%20neck%20UI/plans/ux-ui-audit-2026-10-05.md)

### [x] Markdown content type w odpowiedziach AI

- **Problem:** Frontend nie wie, czy treść wiadomości AI zawiera Markdown do renderowania, czy czysty tekst. Obecnie wszystkie wiadomości są wysyłane jako `text/plain`, przez co frontend nie może automatycznie zastosować renderowania Markdown.
- **Rozwiązanie:** Dodać opcjonalne pole `contentType` do odpowiedzi AI (`"text/markdown"` lub `"text/plain"`). Frontend użyje go do wyboru renderowania. Backend nie zmienia treści — nadal wysyła Markdown od AI, ale z jawnym oznaczeniem formatu.
- **Zrobione:**
  - [`src/types/contract.ts`](src/types/contract.ts#L166) — `contentType?: 'text/markdown' | 'text/plain'` w `ChatResponseEvent`
  - [`src/routes/chat.ts`](src/routes/chat.ts#L141) — `contentType: 'text/markdown'` przy odpowiedzi AI
  - [`src/routes/chat.spec.ts`](src/routes/chat.spec.ts) — 2 testy: z contentType i bez (backward compat)

### [ ] Struktura lekcji jako sekwencja krok po kroku

- **Problem:** Obecnie AI prowadzi lekcję w formie swobodnej rozmowy. Instrukcja ćwiczenia, wyjaśnienie i pytanie mieszają się w historii czatu. Uczeń nie zawsze wie, czy ma czytać, klikać nuty, czy odpowiadać.
- **Plan:** [`plans/lesson-sequence-redesign.md`](plans/lesson-sequence-redesign.md) (w repo frontendowym)
- **Rozwiązanie:** Zdefiniować strukturę odpowiedzi AI w trybie lekcji jako sekwencję: **cel → krótkie wyjaśnienie → interakcja na gryfie → informacja zwrotna → następny krok**. Wymaga zmian w prompcie systemowym (`src/types/prompts.ts`) oraz potencjalnie w strukturze eventów.
- **Do zrobienia:**
  - Zaktualizować `LESSON_SYSTEM_PROMPT` w `src/types/prompts.ts` — dodać instrukcję strukturyzowania odpowiedzi jako sekwencji kroków
  - Dodać opcjonalne pole `step?: { type: 'explain' | 'exercise' | 'feedback' | 'next'; label: string }` do eventów
  - Frontend: wyświetlić aktywny krok w osobnym panelu (nie w czacie)
  - Testy: sprawdzić czy odpowiedzi AI zawierają strukturę kroków
- **Blocked by:** Frontendowa implementacja panelu lekcji (P26 w BACKLOG.md frontendu)

---

## Auth — Password Management

**Plan:** Zarchiwizowany w [`archived-plans-09.12.2026.zip`](archived-plans-09.12.2026.zip) — w pełni zrealizowany.

### [x] P01 — Normalizacja email (case-insensitive)
- **Problem:** Rejestracja i logowanie używają `eq(users.email, email)` który w PostgreSQL jest case-sensitive. "User@example.com" i "user@example.com" to dwa różne konta.
- **Rozwiązanie:** `email.toLowerCase()` przy zapisie i przy wyszukiwaniu w [`src/auth/routes.ts`](src/auth/routes.ts) (3 miejsca).
- **Blocked by:** —

### [x] P02 — Zmiana hasła (PUT /api/auth/password)
- **Problem:** Brak endpointu do zmiany hasła przez zalogowanego użytkownika.
- **Rozwiązanie:** Nowy endpoint w [`src/auth/routes.ts`](src/auth/routes.ts) — wymaga `requireAuth`, weryfikuje `currentPassword` przez `bcrypt.compare`, zapisuje nowy hash.
- **Blocked by:** P01

### [x] P03 — Tabela password_reset_tokens + nodemailer
- **Problem:** Brak tabeli do przechowywania tokenów resetowania hasła i brak biblioteki do wysyłania emaili.
- **Rozwiązanie:** Nowa schema Drizzle [`src/db/schema/password_reset_tokens.ts`](src/db/schema/password_reset_tokens.ts) + `npm install nodemailer`.
- **Blocked by:** P02

### [x] P04 — Endpointy forgot-password i reset-password
- **Problem:** Brak możliwości zresetowania hasła przez email.
- **Rozwiązanie:** Nowy serwis [`src/email/service.ts`](src/email/service.ts) (nodemailer) + endpointy `POST /api/auth/forgot-password` i `POST /api/auth/reset-password` w [`src/auth/routes.ts`](src/auth/routes.ts).
- **Blocked by:** P03

### [x] P05 — Testy auth
- **Problem:** Brak testów dla nowych funkcji auth.
- **Rozwiązanie:** Nowy plik [`src/auth/routes.spec.ts`](src/auth/routes.spec.ts) — testy dla case-insensitivity, change password, forgot-password, reset-password.
- **Blocked by:** P04

### [x] P06 — CHANGELOG + zmienne .env
- **Problem:** Brak wpisu w CHANGELOG i brak zmiennych SMTP w konfiguracji.
- **Rozwiązanie:** Aktualizacja [`CHANGELOG.md`](CHANGELOG.md) + dodanie `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `APP_URL` do `.env`.
- **Blocked by:** P05

---

## Session State — Izolacja zapisów między kontami

### [x] P1 — PUT i DELETE weryfikują właściciela wątku
- **Problem:** PUT używał `onConflictDoUpdate` wyłącznie po `threadId` — bez sprawdzenia `userId`. DELETE pomijał `userId` w warunku usuwania. Umożliwiało to nadpisanie lub usunięcie stanu innego użytkownika.
- **Rozwiązanie:** W [`src/routes/session.ts`](src/routes/session.ts):
  - **PUT**: Przed upsertem sprawdzane jest, czy istniejący rekord należy do bieżącego użytkownika. Jeśli nie — `403`. Przy pierwszym zapisie (brak rekordu) `userId` jest ustawiany z sesji.
  - **DELETE**: Dodano weryfikację właściciela przed usunięciem. Rekord cudzego użytkownika zwraca `403`. Brak rekordu zwraca `404`.
- **Testy:** [`src/routes/session.spec.ts`](src/routes/session.spec.ts) — 6 testów izolacji dwóch kont (Alice/Bob):
  - PUT: zapis własny (pierwszy i aktualizacja)
  - PUT: odrzucenie zapisu dla cudzego threadId (`403`)
  - DELETE: usunięcie własne + weryfikacja braku
  - DELETE: odrzucenie usunięcia cudzego stanu (`403`) + weryfikacja nienaruszalności
  - DELETE: `404` dla nieistniejącego stanu