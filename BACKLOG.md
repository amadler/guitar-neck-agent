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

## Chat Interface

### [ ] Chat message history + SDK migration
- **Problem:** Brak historii wiadomości (persystencja po wylogowaniu), brak listy wątków, brak streamowania token po tokenie.
- **Plan:** [`docs/deepagents-frontend-research.md`](docs/deepagents-frontend-research.md) — research porównujący NDJSON z DeepAgents SDK.
- **Werdykt:** SDK — tak, ale nie teraz. NDJSON działa i jest prostszy na obecnym etapie (live preview, jeden agent).
- **Konieczne zmiany (gdy przyjdzie czas):**
  - Nowa tabela `chat_messages` + migracja Drizzle
  - Endpointy: `GET /api/chat/threads`, `GET /api/chat/threads/:id/messages`, `DELETE /api/chat/threads/:id`
  - Zapis wiadomości przy `POST /api/chat`
  - Endpoint `POST /api/chat/suggestions`
  - Frontend: sidebar wątków, sugestie, markdown
- **Blocked by:** Decyzja o migracji na DeepAgents SDK

### [ ] Interleaved streaming — przeplatanie tokenów z domain commandami
- **Problem:** Obecnie backend zbiera cały tekst odpowiedzi w jeden event `token` na końcu requestu. Domain commandy są emitowane wcześniej, ale nie są przeplatane z tekstem. Frontend nie może wyświetlić zsynchronizowanego wyjaśnienia z demonstracją (np. "zobacz A" → pokaż A → "teraz D" → pokaż D).
- **Docelowe zachowanie:** Strumień eventów w kolejności chronologicznej: `token` → `domain-command` → `token` → `domain-command` → `interrupt` → `done`.
- **Do zrobienia:**
  - W `src/routes/chat.ts` emitować tokeny na bieżąco zamiast batchować do `finalText`
  - Sprawdzić czy `deepagents` / LangGraph `stream.messages` daje dostęp do tokenów w trakcie generowania
  - Frontend Angular musi umieć przetwarzać przeplatane eventy (nakładać command na gryf w trakcie wyświetlania tekstu)
- **Blocked by:** Decyzja o priorytecie — zmiana po stronie backendu i frontendu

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
- **Do zrobienia (Faza 0):**
  - Sprawdzić czy Docker jest zainstalowany na serwerze
- **Do zrobienia (Faza 2 — pliki w repo):**
  - Stworzyć [`docker-compose.prod.yml`](docker-compose.prod.yml) — stack: postgres + backend + caddy, bez n8n
  - Stworzyć [`Caddyfile.prod`](Caddyfile.prod) — routing dla `guitar-app.amadler.pl` (SPA + API proxy)
  - Dodać `ENV NODE_ENV=production` do [`Dockerfile`](Dockerfile)
  - Stworzyć `.dockerignore`
  - Stworzyć `scripts/backup.sh` + `scripts/restore.sh`
- **Do zrobienia (Faza 3-7 — operacyjne):**
  - DNS: `guitar-app.amadler.pl` → `185.204.53.197`
  - Sklonować repo na VPS, skonfigurować `.env`
  - Deploy stacka + migracja bazy
  - Zbudować Angular SPA i skonfigurować Caddy do serwowania statik
  - Backupy (pg_dump cron + snapshots Virterion)
- **Blocker:** Brakujące pliki konfiguracyjne (Faza 2)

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

**Plan:** [`plans/password-change-and-case-insensitive-email.md`](plans/password-change-and-case-insensitive-email.md)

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