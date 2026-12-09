# Plan: Migracja z NDJSON na AG-UI + AH-UI

> **Status:** Groomed: 2026-12-09
> **Cel:** Zastąpić custom protokół NDJSON standardem AG-UI, uprościć codebase backendu i polepszyć UX frontendu przez AH-UI.

---

## Architektura docelowa

```
Frontend (Angular)                  Backend (Express :3001)
┌─────────────────────┐            ┌──────────────────────────┐
│  AH-UI              │            │  /api/chat → AG-UI/SSE   │
│  @angular-architects│  SSE       │  ├── agui-adapter.ts     │
│  /ah-ui             │◄───────────│  ├── agent.ts (create)   │
│                     │  AG-UI     │  └── tools/domain-tools  │
│  <ah-chat />        │  events    │                          │
│  lub headless mode  │            │  /api/auth/*             │
│  (injectAgentStore) │            │  /api/credentials/*      │
└─────────────────────┘            │  /api/progress/*         │
                                   │  /api/chat/session       │
                                   │  /api/users/*            │
                                   │  /email/*                │
                                   └──────────────────────────┘
```

**Kluczowe:** Jeden proces Express. Żadnego LangGraph API Server. Żadnego splitowania.

---

## Todo list

### Faza 1: Backend — AG-UI adapter

#### [ ] 1.1 Utwórz `src/agui-adapter.ts`

Nowy moduł z funkcjami emitującymi AG-UI eventy przez SSE:

- `setupAgUiResponse(res)` — ustawia SSE headers (`text/event-stream`, `Cache-Control`, `X-Accel-Buffering`)
- `emitRunStarted(res, runId, threadId)` — AG-UI `run_started`
- `emitTextContent(res, content, runId)` — AG-UI `text_content` (true streaming, token po tokenie)
- `emitToolCallStart(res, callId, toolName, args, runId)` — AG-UI `tool_call_start`
- `emitToolCallEnd(res, callId, toolName, result, runId, status)` — AG-UI `tool_call_end`
- `emitInterrupt(res, interruptId, prompt, runId)` — AG-UI `interrupt`
- `emitError(res, message, runId)` — AG-UI `error`
- `emitRunFinished(res, runId, status)` — AG-UI `run_finished`

Format eventu:
```json
{
  "event": "tool_call_start",
  "data": {
    "callId": "call_001",
    "toolName": "show_pattern",
    "arguments": { "patternName": "major", "rootNote": "C" },
    "runId": "run_abc"
  },
  "id": "evt_3",
  "timestamp": "2026-12-09T12:00:02Z"
}
```

#### [ ] 1.2 Przepisz `src/routes/chat.ts`

**Usuń:**
- `emit()` — custom NDJSON writer
- `commandQueue` / command sequencer (promise queue)
- `ChatResponseEvent` — cały typ
- Batchowanie tekstu (`finalText`)
- `Content-Type: application/x-ndjson`

**Zmień:**
- Użyj `setupAgUiResponse(res)` zamiast ręcznych headers
- Emituj AG-UI eventy przez adapter zamiast NDJSON
- **True streaming token-by-token** — każdy fragment `message.text` → osobny `text_content` event
- Tool call lifecycle: `tool_call_start` → (tool wykonuje się) → `tool_call_end`
- `executeCommand` w `AgentRunContext` może zostać jako no-op lub do logowania (domain commandy są teraz w `tool_call_start` args)

**Zachowaj:**
- Auth + thread validation + API key resolution — bez zmian
- `createAgent()` — bez zmian
- `type === "resume"` — nadal działa (Command z resume)
- `lessonMode` / `lessonId` / `interactionDensity` — bez zmian

**Przepływ:**
```
POST /api/chat
  → validate auth + thread
  → setupAgUiResponse(res)
  → emitRunStarted
  → agent.streamEvents(input)
    → for each token: emitTextContent (true streaming!)
    → for each tool call:
        emitToolCallStart → tool executes → emitToolCallEnd
  → if interrupted: emitInterrupt
  → emitRunFinished
  → res.end()
```

#### [ ] 1.3 Uprość `src/types/contract.ts`

**Usuń:**
- `ChatRequestBody` — zastąpiony przez prostszy typ (tylko `text`, `threadId`, `domainState`, `lessonMode`, `lessonId`)
- `ChatResponseEvent` — cały typ (zastąpiony przez AG-UI eventy)
- `contentType` — AG-UI nie potrzebuje, AH-UI samo wykrywa

**Zachowaj:**
- `DomainCommand` — wszystkie command types (show-pattern, start-exercise, etc.)
- `DomainState` — snapshot stanu gryfu
- Wszystkie interfejsy commandów (`ShowPatternCommand`, `StartExerciseCommand`, etc.)

#### [ ] 1.4 Zaktualizuj `src/routes/chat.spec.ts`

- Testy NDJSON → testy SSE + AG-UI eventów
- Sprawdzić czy `tool_call_start` zawiera poprawne argumenty
- Sprawdzić true streaming (wiele `text_content` eventów)
- Sprawdzić `run_started` / `run_finished` sequence
- Sprawdzić `interrupt` → `run_finished` z statusem "interrupted"
- Zachować testy thread ownership, API key, error handling

### Faza 2: Frontend — AH-UI (w repo `guitar-neck-ui`)

#### [ ] 2.1 Instalacja `@angular-architects/ah-ui`

```bash
npm install @angular-architects/ah-ui
```

#### [ ] 2.2 Konfiguracja `provideCopilotKit`

W `app.config.ts`:
```typescript
import { provideCopilotKit } from '@angular-architects/ah-ui';

export const appConfig = {
  providers: [
    provideCopilotKit({
      apiUrl: '/api/chat',
      headers: { /* auth token */ },
      sse: { reconnectDelay: 1000, maxRetries: 5 },
    }),
  ],
};
```

#### [ ] 2.3 Zastąpienie custom NDJSON parsera

**Usuń:**
- `AgentApiService.chat()` z NDJSON parsing
- Custom `ChatResponseEvent` type handling
- Manual thread ID management
- Custom interrupt event handling

**Dodaj:**
- `injectAgentStore()` dla headless mode (jeśli potrzebujesz custom UI)
- Lub `<ah-chat />` dla gotowego czatu

#### [ ] 2.4 Domain command renderery

Domain commandy (`show-pattern`, `start-exercise`, etc.) przychodzą teraz jako AG-UI `tool_call_start` events. AH-UI udostępnia je przez `store.toolCalls()`.

Dla każdego toola stwórz Angular komponent renderujący:
- `show_pattern` → pokaż skalę/akord na gryfie
- `show_interval` → pokaż interwał
- `start_exercise` → rozpocznij ćwiczenie
- `select_note` / `deselect_note` → zaznacz/odznacz nutę

#### [ ] 2.5 Interrupt handling

Zastąp custom `{ type: "interrupt" }` → AG-UI `interrupt` event.
AH-UI udostępnia `store.interrupts()` jako Signal.

### Faza 3: Cleanup

#### [ ] 3.1 Usuń martwy kod backendu

- `src/types/contract.ts` — usuń `ChatResponseEvent`, `ChatRequestBody`
- `src/routes/chat.ts` — usuń `commandQueue`, `executeCommand`, NDJSON headers
- Sprawdź czy inne pliki importują usunięte typy

#### [ ] 3.2 Testy integracyjne

- Backend: `npm test` — wszystkie testy przechodzą
- Frontend: ręczne testy czatu z AG-UI
- Scenariusze: nowa rozmowa, resume, lesson mode, exercise, interrupt

---

## Co się zmienia — podsumowanie

| Obszar | Przed | Po |
|--------|-------|----|
| **Protokół** | NDJSON (`application/x-ndjson`) | SSE (`text/event-stream`) |
| **Eventy** | Custom `ChatResponseEvent` | AG-UI standard (`run_started`, `text_content`, `tool_call_start`, etc.) |
| **Streaming** | Batch (cały tekst na końcu) | True streaming (token po tokenie) |
| **Tool call lifecycle** | Ręczny command sequencer | Wbudowany: `tool_call_start` → `tool_call_end` |
| **Frontend SDK** | Custom NDJSON parser | `@angular-architects/ah-ui` |
| **Backend** | Express (jeden proces) | Express (jeden proces) — BEZ ZMIAN |
| **Infrastruktura** | Docker Compose (backend + postgres + caddy) | Docker Compose — BEZ ZMIAN |
| **Auth / Users / Credentials / Progress / Email** | Express routes | Express routes — BEZ ZMIAN |