# Guitar Neck Agent — Domain Glossary

## Terms

### AG-UI (Agent-User Interface)
Open, lightweight protocol standardising the event stream between AI agents and user interfaces. Defines fixed event types (`run_started`, `text_content`, `tool_call_start`, `tool_call_end`, `run_finished`, `error`, `interrupt`) transported over SSE. Framework-agnostic — any agent backend can emit AG-UI events.

### AH-UI (Angular Headless UI)
Angular library (`@angular-architects/ah-ui`) that consumes the AG-UI protocol. Provides `provideCopilotKit()`, `injectAgentStore()` (Signals-based state), `runAgent()`, and a ready-made `<ah-chat />` component. Created by Manfred Styer / Angular Architects.

### AG-UI Adapter
Backend module (`src/agui-adapter.ts`) that converts LangGraph stream events into AG-UI protocol events. Sits in Express, translates `token` → `text_content`, tool calls → `tool_call_start`/`tool_call_end`, `interrupt` → `interrupt`, `done` → `run_finished`.

### SSE (Server-Sent Events)
Transport protocol for AG-UI. One-directional server→client stream over HTTP. Standardised (`text/event-stream`), supported by all browsers, easy to proxy.

### NDJSON (Newline-Delimited JSON)
Legacy custom streaming protocol. Each line is a JSON object. Being replaced by AG-UI/SSE.

### DomainCommand
Serializable command object emitted by agent tools to control the fretboard UI. Types: `show-pattern`, `show-intervals`, `compare-patterns`, `set-view`, `set-emphasis`, `clear-view`, `resolve-shape`, `set-ai-mode`, `start-exercise`, `submit-exercise`, `select-note`, `deselect-note`.

### DomainState
Snapshot of the current fretboard state, sent with each chat request. Contains: `mode`, `aiModeEnabled`, `displayMode`, `rootNote`, `patternName`, `fretRange`, `enabledStrings`, `markerDisplayMode`, `exerciseMode`.

### Command Sequencer
Legacy mechanism (`Promise` queue) that ensured deterministic ordering of domain commands when the LLM called multiple tools in parallel. No longer needed — AG-UI has built-in tool call lifecycle.