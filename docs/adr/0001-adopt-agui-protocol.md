# ADR 0001: Adopt AG-UI Protocol for Agent-to-UI Communication

**Date:** 2026-12-09

## Status

Accepted

## Context

The guitar-neck-agent uses a custom NDJSON streaming protocol for communication between the Express backend and the Angular frontend. This protocol was built early in the project and has several limitations:

1. **Custom event types** — `ChatResponseEvent` union type maintained manually in `src/types/contract.ts`
2. **Batched streaming** — text is collected in full before emitting, no true token-by-token streaming
3. **Manual tool call lifecycle** — `commandQueue` (Promise sequencer) in `src/routes/chat.ts` ensures ordering
4. **No reconnection** — one-shot HTTP request, no SSE semantics
5. **Framework coupling** — frontend needs a custom NDJSON parser

We evaluated several alternatives:

| Alternative | Verdict |
|---|---|
| **DeepAgents SDK (`@langchain/angular`)** | Requires LangGraph API Server — adds infrastructure complexity. Rejected. |
| **CopilotKit (React SDK)** | React-first, Angular support secondary. Not Angular-native. Rejected. |
| **NDJSON enhancements** | Would still be custom protocol. Misses standardisation benefits. Rejected. |
| **AG-UI protocol + AH-UI** | ✅ Selected. Standard protocol, Angular-native, no new services. |

## Decision

Adopt **AG-UI** as the standard protocol for agent-to-UI communication. Replace NDJSON with SSE (Server-Sent Events) carrying AG-UI events.

### Backend

Create `src/agui-adapter.ts` — a thin adapter that converts LangGraph stream events into AG-UI events:

- `token` → `text_content` (true token-by-token streaming)
- Tool calls → `tool_call_start` / `tool_call_end`
- `interrupt` → `interrupt`
- `done` → `run_finished`
- `error` → `error`

Rewrite `src/routes/chat.ts` to use the adapter instead of NDJSON. Remove `commandQueue`, `emit()`, and `ChatResponseEvent`.

### Frontend

Replace the custom NDJSON parser with `@angular-architects/ah-ui` (AH-UI), an Angular-native library that consumes AG-UI events:

- `provideCopilotKit()` for configuration
- `injectAgentStore()` for headless state (Signals)
- `<ah-chat />` for ready-made chat component

## Consequences

### Positive

- **Simpler backend** — removes `commandQueue`, `emit()`, `ChatResponseEvent` (~50 lines)
- **True streaming** — token-by-token instead of batched
- **Standard protocol** — AG-UI is framework-agnostic, well-documented
- **Angular-native** — AH-UI uses idiomatic Angular patterns (Signals, injectables)
- **No infrastructure changes** — Express stays, Docker Compose stays
- **Future-proof** — AG-UI supports subagents, custom state, reconnection

### Negative

- **New dependency** — `@angular-architects/ah-ui` (pre-1.0, active development)
- **Frontend migration** — existing NDJSON parser must be replaced
- **Learning curve** — team must learn AG-UI event types and AH-UI API

### Neutral

- Domain tools (`src/tools/domain-tools.ts`) are unaffected
- Auth, users, credentials, progress, email are unaffected
- `DomainCommand` and `DomainState` types are preserved

## Alternatives Considered

### DeepAgents SDK (`@langchain/angular`)
- **Pros:** Deep LangGraph integration, built-in tool call lifecycle, subagent support
- **Cons:** Requires separate LangGraph API Server process, more infrastructure, not a standard protocol

### NDJSON Enhancements
- **Pros:** No new dependencies, minimal changes
- **Cons:** Still custom, no standardisation benefits, more work long-term

### CopilotKit (React SDK)
- **Pros:** Mature, pre-built chat UI, active community
- **Cons:** React-first, Angular support through community adapters, not Angular-native