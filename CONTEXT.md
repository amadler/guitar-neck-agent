# Guitar Neck Agent — Domain Glossary

## Terms

### AG-UI (Agent-User Interface)
Open, lightweight protocol standardising the event stream between AI agents and user interfaces. Defines fixed event types (`run_started`, `text_content`, `tool_call_start`, `tool_call_end`, `run_finished`, `error`, `interrupt`) transported over SSE. Framework-agnostic — any agent backend can emit AG-UI events.

### AH-UI / @copilotkit/angular
Angular package (`@copilotkit/angular@0.7.0`) that consumes the AG-UI protocol together with `@ag-ui/client@1.0.5`. Provides `injectAgentStore()`, `injectInterrupt()`, `HttpAgent`, and `EventEncoder`. Created by CopilotKit team in collaboration with Angular Architects. Initial research suggested `@angular-architects/ah-ui` but npm returns E404 — the verified stack is CopilotKit Angular + AG-UI Client.

### AG-UI Adapter
Backend module (`src/ag-ui-adapter.ts`) that converts LangGraph stream events into AG-UI protocol events. Sits in Express, translates LangGraph deltas into `RUN_STARTED`, `TEXT_MESSAGE_START/CONTENT/END`, `CUSTOM` (for domain commands), `RUN_FINISHED`, `RUN_ERROR`. Uses `EventEncoder` from `@ag-ui/client`. Domain commands are sent as `CUSTOM` events with name `guitar-neck.domain-command.v1`, not as tool call events.

### SSE (Server-Sent Events)
Transport protocol for AG-UI. One-directional server→client stream over HTTP. Standardised (`text/event-stream`), supported by all browsers, easy to proxy. Uses `EventEncoder` from `@ag-ui/client` for encoding events.

### NDJSON (Newline-Delimited JSON)
Legacy custom streaming protocol. Each line is a JSON object. Being replaced by AG-UI/SSE.

### DomainCommand
Serializable command object emitted by agent tools to control the fretboard UI. Types: `show-pattern`, `show-intervals`, `compare-patterns`, `set-view`, `set-emphasis`, `clear-view`, `resolve-shape`, `set-ai-mode`, `start-exercise`, `submit-exercise`, `select-note`, `deselect-note`.

### DomainState
Snapshot of the current fretboard state, sent with each chat request. Contains: `mode`, `aiModeEnabled`, `displayMode`, `rootNote`, `patternName`, `fretRange`, `enabledStrings`, `markerDisplayMode`, `exerciseMode`.

### Command Sequencer
Legacy mechanism (`Promise` queue) that ensured deterministic ordering of domain commands when the LLM called multiple tools in parallel. Replaced by LangGraph's native stream ordering and `getWriter(config)` for custom events within the graph stream.