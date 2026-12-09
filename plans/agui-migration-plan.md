# Plan: Migracja z NDJSON na AG-UI

> **Status:** Groomed: 2026-12-09
> **Cel:** Zastąpić custom protokół NDJSON standardem AG-UI, uprościć codebase backendu i polepszyć UX frontendu.
> **Stack:** `@copilotkit/angular@0.7.0` + `@ag-ui/client@1.0.5` + `@angular/cdk@22.1.5`
> **Review:** [`plans/agui-migration-plan-review.md`](plans/agui-migration-plan-review.md) — dokument źródłowy dla poniższych korekt.

---

## Architektura docelowa

```
Frontend (Angular)                  Backend (Express :3001)
┌─────────────────────┐            ┌──────────────────────────────────┐
│  @copilotkit/angular│            │  POST /api/chat (NDJSON) — stary │
│  @ag-ui/client      │  SSE       │  POST /api/chat/ag-ui (AG-UI)   │
│  HttpAgent          │◄───────────│  ├── ag-ui-adapter.ts            │
│                     │  AG-UI     │  │   └── EventEncoder            │
│  injectAgentStore() │  events    │  ├── agent.ts (createDeepAgent)  │
│  lub ChatApiService │            │  └── tools/domain-tools.ts       │
│  + stream-helper.ts │            │                                  │
└─────────────────────┘            │  /api/auth/*                     │
                                   │  /api/credentials/*              │
                                   │  /api/progress/*                 │
                                   │  /api/chat/session               │
                                   │  /api/users/*                    │
                                   └──────────────────────────────────┘
```

**Kluczowe:**
- Jeden proces Express. Żadnego LangGraph API Server.
- Oba endpointy (`/api/chat` i `/api/chat/ag-ui`) współistnieją podczas migracji.
- Istniejące thread handling, session state, lesson mode — bez zmian.
- SDK przejmuje tylko transport i obsługę zdarzeń protokołu.

---

## Zaktualizowany todo — 4 PR-y

### PR 1: Backend — kontrakt AG-UI i testy

#### [ ] 1.1 Instalacja zależności

```bash
npm install @ag-ui/client@^1.0.5
# EventEncoder, schematy AG-UI
```

#### [ ] 1.2 Utwórz `src/ag-ui-adapter.ts`

Nowy moduł zawierający:

- **EventEncoder** z `@ag-ui/client` — koduje AG-UI eventy do SSE
- **AgUiResponse** — helper do ustawiania SSE headers:
  - `Content-Type: text/event-stream`
  - `Cache-Control: no-cache, no-transform`
  - `X-Accel-Buffering: no`
- **Schemat walidacji wejścia** — `RunAgentInputSchema`:
  ```typescript
  interface RunAgentInput {
    threadId?: string;
    runId: string;           // generowane przy każdej turze
    messages?: { id: string; role: "user"; content: string }[];
    context?: any[];
    state?: Record<string, unknown>;
    forwardedProps: {
      guitarNeck: {
        mode: "free" | "lesson";
        lessonId?: string;
        intent: "message" | "lesson-start" | "exercise-submitted" | "resume";
        messageId?: string;      // jednoznacznie wybiera wiadomość usera
        domainState: DomainState;
      };
    };
  }
  ```
- **Blokada wątku** — mapa `Map<string, AbortController>` w pamięci, 409 dla równoległych runów
- **Funkcje emitujące AG-UI eventy:**
  - `emitRunStarted(res, threadId, runId)` — `RUN_STARTED`
  - `emitTextMessageStart(res, messageId)` — `TEXT_MESSAGE_START`
  - `emitTextContent(res, delta)` — `TEXT_MESSAGE_CONTENT` (delta, token po tokenie)
  - `emitTextMessageEnd(res)` — `TEXT_MESSAGE_END`
  - `emitCustom(res, name, value)` — `CUSTOM` dla domain commandów
  - `emitToolCallArgs(res, callId, toolName, args)` — `TOOL_CALL_ARGS`
  - `emitToolCallEnd(res, callId)` — `TOOL_CALL_END`
  - `emitToolCallResult(res, callId, result)` — `TOOL_CALL_RESULT`
  - `emitRunFinished(res, outcome)` — `RUN_FINISHED` z `{ type: "success" }` lub `{ type: "interrupt", interrupts: [...] }`
  - `emitRunError(res, code, message)` — `RUN_ERROR`

Format AG-UI eventu (przez EventEncoder):
```
data: {"type":"TEXT_MESSAGE_CONTENT","delta":"C-dur","messageId":"msg_1","runId":"run_abc","threadId":"thread_xyz"}
```

#### [ ] 1.3 Utwórz `POST /api/chat/ag-ui` w `src/routes/chat.ts`

Nowy endpoint obok istniejącego NDJSON:

```typescript
chatRouter.post("/ag-ui", requireAuth, async (req, res) => {
  // 1. Walidacja RunAgentInput przez RunAgentInputSchema
  // 2. Sprawdź sesję, własność wątku, tryb (free/lesson)
  // 3. Sprawdź credential API key
  // 4. Zablokuj wątek (409 jeśli już aktywny run)
  // 5. Ustaw SSE headers przez AgUiResponse
  // 6. Utwórz AbortController → przekaż do LangGraph config
  // 7. emitRunStarted
  // 8. agent.streamEvents(input, { signal, ... })
  //    → for each token: emitTextContent (true streaming!)
  //    → for each tool call: emitToolCallArgs → emitCustom dla domain command
  // 9. Jeśli interrupt: emitRunFinished({ type: "interrupt", interrupts })
  // 10. Jeśli success: emitRunFinished({ type: "success" })
  // 11. catch: emitRunError
  // 12. finally: zwolnij blokadę, res.end()
  // 13. Obsłuż backpressure (res.write() drain)
  // 14. Obsłuż abort (zamknięcie połączenia → AbortController.abort())
});
```

**Domain command w CUSTOM evencie:**
```typescript
// W handlerze toola (domain-tools.ts):
const writer = getWriter(config);  // config = drugi argument handlera
await writer.write({
  method: "custom",
  payload: {
    name: "guitar-neck.domain-command.v1",
    value: {
      commandId: `${runId}.${sequence}`,
      command: { type: "show-pattern", patternType: "scale", ... }
    }
  }
});
```

**Obserwowane delty z LangGraph stream:**
- `params.data.event === "content-block-delta"` → `params.data.delta.type === "text-delta"` → TEXT_MESSAGE_CONTENT
- `params.data.event === "custom"` → `params.data.payload` → CUSTOM event

#### [ ] 1.4 Testy kontraktu

- **Supertest:** statusy HTTP (200, 400, 401, 403, 409, 503)
- **HttpAgent przeciw faktycznemu serwerowi:** SSE, przeplot tekst → CUSTOM → tekst
- **Kontrolowany model:** kolejność, pauza, wznowienie
- **Weryfikacja:** odmowa przy obcym właścicielu, złym trybie, błędnym body, obcym ID pauzy, równoległym runie
- **Współistnienie:** stare requesty NDJSON nadal działają

### PR 2: Free Chat za flagą

#### [ ] 2.1 Frontend — instalacja zależności

```bash
npm install @copilotkit/angular@^0.7.0 @ag-ui/client@^1.0.5
# Wymagane: Angular 22.1.5, CDK 22.1.5
```

#### [ ] 2.2 Modyfikacja `ChatApiService` i `stream-helper.ts`

- Dodaj wspólną ścieżkę wyboru transportu (NDJSON vs AG-UI) za flagą
- SDK przyjmuje własne `fetch` — przekaż `credentials: "include"`
- `HttpAgent` z `@ag-ui/client` jako klient SSE

#### [ ] 2.3 AG-UI eventy → istniejący model widoku

- `TEXT_MESSAGE_START/CONTENT/END` → aktualizuj istniejący model wiadomości
- `CUSTOM` (domain-command) → wykonaj przez `DomainService`, dopnij chip przez istniejący mechanizm
- `RUN_FINISHED` → zmień stan UI
- `RUN_ERROR` → obsłuż błąd
- Deduplikuj commandy po `commandId` w ramach aktywnego runu

#### [ ] 2.4 Obsługa anulowania

- `abortRun()` → `AbortController.abort()`
- Rozłączenie bez terminalnego eventu → klasyfikuj jako rozłączenie
- `onRunFinalized` → punkt sprzątania subskrypcji i flag (nie potwierdzenie sukcesu)

#### [ ] 2.5 Kryteria odbioru

- Przy deterministycznym przebiegu UI wyświetla pierwszy tekst przed końcem runu
- Widoczna zmiana gryfu przypada między właściwe fragmenty tekstu
- Dwa wywołania o tym samym command ID dają jeden efekt
- Odświeżenie/ponowne otwarcie odtwarza stan i historię bez ponownego wykonania akcji

### PR 3: Lesson Mode za flagą

#### [ ] 3.1 Obsługa pauzy i resume

- `RUN_FINISHED.outcome.type === "interrupt"` → przejdź w stan pauzy
- `interrupts[].id` → ID pauzy do resume
- `resume: [{ interruptId, status: "resolved", payload }]` → następny request
- Weryfikacja ID pauzy na checkpoincie przed `new Command({ resume: payload })`
- Odrzuć stare, obce i powtórzone wznowienia

#### [ ] 3.2 Start lekcji

- `intent: "lesson-start"` → nie pokazuje promptu
- Zachowaj kolejność: wyjaśnienie → demonstracja → pauza

#### [ ] 3.3 Zgłoszenie ćwiczenia

- `intent: "exercise-submitted"` → zapisz wynik, nie dubluj historii
- Frontend wybiera między wysłaniem komunikatu a wznowieniem pauzy

#### [ ] 3.4 Powrót po odświeżeniu

- Zachowaj starsze API snapshotów
- Przy wczytywaniu lekcji pobierz metadane pauzy z checkpointu
- Checkpoint rozstrzyga rozbieżność z klientem po rozłączeniu w trakcie runu
- Resume nie może degradować się po cichu do zwykłej wiadomości

#### [ ] 3.5 Kryteria odbioru

- Start lekcji nie pokazuje promptu
- Runda zachowuje kolejność: wyjaśnienie → demonstracja → pauza
- Powrót do wcześniej zapisanej lekcji (również NDJSON) pozwala odpowiedzieć raz i kontynuować
- Zgłoszenie ćwiczenia zapisuje wynik i nie dubluje historii
- Free Chat i dwie różne lekcje nie mieszają stanu

### PR 4: Wdrożenie i cleanup

#### [ ] 4.1 Testy produkcyjne za Caddy

- Smoke test: wczesny przyrost tekstu, przerwanie nawigacją, 401 bez sesji
- Pauza i wznowienie po odświeżeniu
- Sprawdź rzeczywisty tor z proxy i propagację rozłączenia
- Caddy: flush_interval (sprawdź przed dopisaniem -1)

#### [ ] 4.2 Włączenie flag dla obu trybów

- Free Chat → AG-UI
- Lesson Mode → AG-UI

#### [ ] 4.3 Osobna decyzja o usunięciu NDJSON

- Po okresie zgodności: usuń stare typy, parser, endpoint
- Możliwość powrotu bez migracji danych

#### [ ] 4.4 Cleanup kodu

- Usuń `src/types/contract.ts` — `ChatResponseEvent`, `ChatRequestBody`
- Usuń `commandQueue`, `emit()` z `src/routes/chat.ts`
- Usuń NDJSON headers
- Sprawdź czy inne pliki importują usunięte typy

---

## Co się zmienia — skorygowane

| Obszar | Mój plan (błędny) | Review (poprawny) |
|--------|-------------------|-------------------|
| **Frontend** | `@angular-architects/ah-ui` | `@copilotkit/angular@0.7.0` + `@ag-ui/client@1.0.5` |
| **Endpoint** | Nadpisanie `POST /api/chat` | Nowy `POST /api/chat/ag-ui`, współistnienie |
| **SSE format** | Custom `{ event, data, id, timestamp }` | `BaseEvent` przez `EventEncoder` |
| **Domain commands** | W `tool_call_start` | `CUSTOM` event przez `getWriter(config)` |
| **Interrupt** | Własny event + `status: "interrupted"` | `RUN_FINISHED.outcome.type === "interrupt"`, `resume[]` |
| **Thread/session** | Wyrzucić ręczną obsługę | Utrzymać, SDK tylko transport |
| **Event names** | `run_started`, `text_content` | `RUN_STARTED`, `TEXT_MESSAGE_START/CONTENT/END`, `CUSTOM` |
| **Blokada wątku** | Brak | 409 dla równoległych, blokada w pamięci |
| **Anulowanie** | Brak | `AbortController` + `abortRun()` |
| **Struktura** | 3 fazy | 4 PR-y z kryteriami odbioru |

## Co zostaje bez zmian

- `src/agent.ts` — `createDeepAgent` bez zmian
- `src/tools/domain-tools.ts` — wszystkie tool (z dodatkiem `getWriter(config)`)
- `DomainCommand`, `DomainState` — typy zostają
- Auth, users, credentials, progress, email — bez zmian
- Docker Compose — bez zmian
- Session state (`src/routes/session.ts`) — bez zmian
- Chat threads (`chat_threads` table) — bez zmian

## Backlog

- Istniejący **"Interleaved streaming"** → kryterium odbioru PR-ów 1-3
- **"Chat message history + SDK migration"** → rozdzielić na historię/listę wątków (oddzielne zadanie) i zmianę transportu (ten plan)
- Migracja transportu korzysta z istniejącego `session_state`. Rozbudowa modelu historii to osobne zadanie.

## QA — minimalny zestaw

- Testy parsera i walidacji kontraktu
- Supertest dla statusów HTTP
- Klient HttpAgent przeciw faktycznemu serwerowi dla SSE
- Kontrolowany model dla kolejności i przerywania
- Test w przeglądarce dla obu czatów
- Ręczny smoke test przez proxy
- Scenariusze: tekst częściowy, błąd po SSE, urwane połączenie, błędna komenda, restart lekcji w trakcie runu, 2 szybkie odpowiedzi, przelot między czatem a lekcją
- Weryfikacja: pierwszy przyrost przed ostatnim zdarzeniem, rzeczywista kolejność zmian (nie tylko obecność tekstu po całej odpowiedzi)