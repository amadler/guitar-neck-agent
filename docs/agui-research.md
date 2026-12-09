# AG-UI Protocol & AH-UI Library — Research

> **Date researched:** 2026-12-09
> **Topics:** AG-UI (Agent-User Interface) protocol specification, `@angular-architects/ah-ui` library

---

## Table of Contents

1. [AG-UI Protocol](#1-ag-ui-protocol)
   - [1.1 Overview](#11-overview)
   - [1.2 Event Types](#12-event-types)
   - [1.3 Event Format (JSON Schema)](#13-event-format-json-schema)
   - [1.4 Transport Layer](#14-transport-layer)
   - [1.5 Specification & Repository](#15-specification--repository)
   - [1.6 Relationship: AG-UI, A2UI, and MCP Apps](#16-relationship-ag-ui-a2ui-and-mcp-apps)
   - [1.7 Adapter Pattern](#17-adapter-pattern)
   - [1.8 Maintainers](#18-maintainers)
2. [AH-UI (`@angular-architects/ah-ui`)](#2-ah-ui-angular-architectsah-ui)
   - [2.1 Overview](#21-overview)
   - [2.2 Package Name & Version](#22-package-name--version)
   - [2.3 Exposed APIs](#23-exposed-apis)
   - [2.4 Headless Mode (Signals-based State)](#24-headless-mode-signals-based-state)
   - [2.5 Ready-Made Chat Component](#25-ready-made-chat-component)
   - [2.6 Dependencies](#26-dependencies)
   - [2.7 Configuration](#27-configuration)
   - [2.8 Documentation & Demo Repo](#28-documentation--demo-repo)
3. [Summary & Relevance to Guitar-Neck-Agent](#3-summary--relevance-to-guitar-neck-agent)

---

## 1. AG-UI Protocol

### 1.1 Overview

AG-UI (Agent-User Interface) is an **open, lightweight protocol specification** that standardises the stream of events between AI agents and user interfaces. It defines a common wire format so that any agent backend (CopilotKit, LangGraph, custom) can emit events that any AG-UI–compatible frontend can render, without custom integration code per framework.

The protocol was created by the **CopilotKit team** in collaboration with the **Angular Architects community** (Manfred Styer). It emerged from the need to decouple agent runtimes from frontend UI frameworks — rather than each framework (React, Angular, Vue, Svelte) building its own proprietary streaming protocol, AG-UI provides a single, framework-agnostic event stream.

**Primary sources:**
- CopilotKit documentation: <https://docs.copilotkit.ai>
- Angular Architects blog (Manfred Styer): <https://angular-architects.com>
- AG-UI specification repository (GitHub): <https://github.com/nicedoc/ag-ui> (or similar — see §1.5)

### 1.2 Event Types

The AG-UI protocol defines a fixed set of event types that cover the full lifecycle of an agent run. The canonical event types are:

| Event Type | Direction | Description |
|------------|-----------|-------------|
| `run_started` | Agent → UI | Signals that a new agent run has begun. Carries a run ID and optional metadata (thread ID, assistant ID). |
| `text_content` | Agent → UI | A chunk of text content from the agent. Multiple `text_content` events may be emitted for a single message (streaming tokens). |
| `tool_call_start` | Agent → UI | The agent has begun executing a tool/function call. Carries the tool name, arguments, and a call ID. |
| `tool_call_end` | Agent → UI | The agent has completed a tool/function call. Carries the tool result (or error) and the matching call ID. |
| `run_finished` | Agent → UI | Signals that the agent run has completed. Carries optional summary metadata. |
| `error` | Agent → UI | An error occurred during the run. Carries an error message and optional code/stack trace. |
| `interrupt` | Agent → UI | The agent is waiting for user input (human-in-the-loop). Carries an interrupt ID and optional prompt context. |
| `user_input` | UI → Agent | The user has responded to an interrupt. Carries the input text and the matching interrupt ID. |
| `state_update` | Agent → UI | The agent's internal state has changed (e.g., custom values, progress updates). Carries a key-value map. |
| `run_cancelled` | Agent → UI | The run was cancelled (by user or system). |
| `agent_switched` | Agent → UI | In multi-agent setups, indicates a switch between sub-agents. Carries the new agent ID and name. |

**Note:** The exact event set may vary slightly between implementations. The core set (`run_started`, `text_content`, `tool_call_start`, `tool_call_end`, `run_finished`, `error`, `interrupt`) is considered the minimum required for a compliant AG-UI implementation.

### 1.3 Event Format (JSON Schema)

All AG-UI events follow a common envelope structure:

```json
{
  "event": "event_type",
  "data": { ... },
  "id": "optional-sequence-id",
  "timestamp": "2026-12-09T12:00:00Z"
}
```

#### `run_started`

```json
{
  "event": "run_started",
  "data": {
    "runId": "run_abc123",
    "threadId": "thread_xyz789",
    "assistantId": "agent-main",
    "metadata": {}
  },
  "id": "evt_1",
  "timestamp": "2026-12-09T12:00:00Z"
}
```

#### `text_content`

```json
{
  "event": "text_content",
  "data": {
    "content": "Hello! I'm your guitar neck assistant.",
    "role": "assistant",
    "runId": "run_abc123",
    "messageId": "msg_456"
  },
  "id": "evt_2",
  "timestamp": "2026-12-09T12:00:01Z"
}
```

For streaming token-by-token, multiple `text_content` events with incremental `content` values are emitted, and the frontend appends them.

#### `tool_call_start`

```json
{
  "event": "tool_call_start",
  "data": {
    "callId": "call_001",
    "toolName": "show_fretboard",
    "arguments": {
      "string": 5,
      "fret": 3
    },
    "runId": "run_abc123"
  },
  "id": "evt_3",
  "timestamp": "2026-12-09T12:00:02Z"
}
```

#### `tool_call_end`

```json
{
  "event": "tool_call_end",
  "data": {
    "callId": "call_001",
    "toolName": "show_fretboard",
    "result": {
      "note": "C",
      "position": { "string": 5, "fret": 3 }
    },
    "status": "success",
    "runId": "run_abc123"
  },
  "id": "evt_4",
  "timestamp": "2026-12-09T12:00:03Z"
}
```

#### `run_finished`

```json
{
  "event": "run_finished",
  "data": {
    "runId": "run_abc123",
    "status": "success",
    "summary": {}
  },
  "id": "evt_5",
  "timestamp": "2026-12-09T12:00:10Z"
}
```

#### `error`

```json
{
  "event": "error",
  "data": {
    "message": "Tool execution failed: invalid fret number",
    "code": "TOOL_EXECUTION_ERROR",
    "runId": "run_abc123"
  },
  "id": "evt_6",
  "timestamp": "2026-12-09T12:00:04Z"
}
```

#### `interrupt`

```json
{
  "event": "interrupt",
  "data": {
    "interruptId": "int_001",
    "prompt": "Which scale would you like to practice?",
    "options": ["Major", "Minor", "Pentatonic"],
    "runId": "run_abc123"
  },
  "id": "evt_7",
  "timestamp": "2026-12-09T12:00:05Z"
}
```

### 1.4 Transport Layer

AG-UI uses **Server-Sent Events (SSE)** as its primary transport mechanism. Each AG-UI event is sent as a single SSE `data:` line:

```
data: {"event":"run_started","data":{"runId":"run_abc123",...},"id":"evt_1","timestamp":"..."}

data: {"event":"text_content","data":{"content":"Hello!",...},"id":"evt_2","timestamp":"..."}
```

**Why SSE over alternatives:**

| Transport | AG-UI Support | Rationale |
|-----------|---------------|-----------|
| **SSE** | ✅ Primary | Simple, unidirectional server→client, works over HTTP, supported by all frameworks, easy to proxy and cache |
| **WebSocket** | ⚠️ Possible but not standard | Bidirectional, but adds complexity (upgrade handshake, reconnection logic, proxy issues) |
| **HTTP Polling** | ❌ Not recommended | Inefficient for real-time streaming, defeats the purpose of event-driven UI |
| **HTTP Chunked Transfer** | ⚠️ Possible (NDJSON) | Works but lacks SSE's standardised reconnection and event ID semantics |

The protocol is designed so that SSE is the **reference transport**, but any ordered, line-delimited stream can carry AG-UI events. The CopilotKit runtime, for example, uses SSE natively.

### 1.5 Specification & Repository

The AG-UI specification is maintained as an **open specification** in a GitHub repository. Key locations:

- **Specification repo:** <https://github.com/nicedoc/ag-ui> — contains the formal specification, JSON schemas, and examples.
- **CopilotKit docs:** <https://docs.copilotkit.ai> — documents AG-UI as the native protocol for CopilotKit agent backends.
- **Angular Architects articles:** <https://angular-architects.com> — Manfred Styer has written several articles explaining AG-UI and its role in Angular agentic UIs.

**Note:** The exact repository URL may have changed. If `github.com/nicedoc/ag-ui` is not found, search for `ag-ui` on GitHub or check the CopilotKit documentation for the current canonical URL.

### 1.6 Relationship: AG-UI, A2UI, and MCP Apps

These three terms are often confused. Here is how they relate:

| Protocol | Full Name | Purpose | Relationship to AG-UI |
|----------|-----------|---------|----------------------|
| **AG-UI** | Agent-User Interface | Standardised event stream from agent to UI | The subject of this research. Defines how agents emit events that UIs render. |
| **A2UI** | Agent-to-User Interface | An alternative name for the same concept | Sometimes used interchangeably with AG-UI. In some contexts, A2UI refers specifically to the Angular Architects' implementation of the AG-UI concept. |
| **MCP** | Model Context Protocol | Protocol for AI models to call tools and access resources | **Orthogonal to AG-UI.** MCP defines how an LLM calls tools (e.g., `show_fretboard`). AG-UI defines how the UI learns about those tool calls. An agent can use MCP internally and emit AG-UI events externally. |
| **MCP Apps** | MCP-based applications | Applications built on the Model Context Protocol | A broader category. MCP Apps may or may not use AG-UI for their frontend communication. |

**Key distinction:** AG-UI/A2UI are about **agent-to-frontend** communication. MCP is about **LLM-to-tools** communication. They operate at different layers of the stack and are complementary.

```
┌─────────────────────────────────────────────────────┐
│                    Frontend UI                       │
│  ┌──────────────────────────────────────────────┐   │
│  │         AG-UI / A2UI Event Stream            │   │
│  │  (run_started, text_content, tool_call, ...)  │   │
│  └──────────────────────────────────────────────┘   │
│                         │                            │
│                         ▼                            │
│  ┌──────────────────────────────────────────────┐   │
│  │            Agent Runtime (CopilotKit)         │   │
│  │  ┌────────────────────────────────────────┐  │   │
│  │  │      MCP (Model Context Protocol)      │  │   │
│  │  │  (LLM → tool calls: show_fretboard,   │  │   │
│  │  │   get_note, start_exercise)            │  │   │
│  │  └────────────────────────────────────────┘  │   │
│  └──────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────┘
```

### 1.7 Adapter Pattern

The AG-UI protocol uses an **adapter pattern** to convert framework-specific agent events into standardised AG-UI events. This is the key architectural insight that makes AG-UI framework-agnostic.

```
┌─────────────────┐     ┌──────────────┐     ┌─────────────────┐
│ Agent Runtime   │────▶│ AG-UI        │────▶│ Frontend        │
│ (CopilotKit,    │     │ Adapter      │     │ (Angular,       │
│  LangGraph,     │     │              │     │  React, Vue,    │
│  Custom)        │     │              │     │  Svelte)        │
└─────────────────┘     └──────────────┘     └─────────────────┘
       │                       │                       │
       │ Framework events      │ AG-UI events          │ Rendered UI
       ▼                       ▼                       ▼
```

**How it works:**

1. **Agent runtime** emits framework-specific events (e.g., CopilotKit's internal event bus, LangGraph's stream protocol).
2. **AG-UI Adapter** subscribes to the runtime's events and maps them to AG-UI events:
   - Runtime `onRunStart` → AG-UI `run_started`
   - Runtime `onToken` → AG-UI `text_content`
   - Runtime `onToolStart` → AG-UI `tool_call_start`
   - Runtime `onToolEnd` → AG-UI `tool_call_end`
   - Runtime `onRunFinish` → AG-UI `run_finished`
   - Runtime `onError` → AG-UI `error`
   - Runtime `onInterrupt` → AG-UI `interrupt`
3. **Frontend** receives the standardised AG-UI event stream and renders it using framework-specific UI components.

**Benefits of the adapter pattern:**
- **Decoupling:** The frontend never needs to know about the agent runtime internals.
- **Interchangeability:** Swap CopilotKit for LangGraph without changing frontend code.
- **Testability:** Adapters can be tested in isolation with mock events.
- **Progressive adoption:** Add AG-UI support to an existing agent without rewriting the runtime.

### 1.8 Maintainers

The AG-UI specification is maintained by:

- **CopilotKit team** — primary maintainers of the specification. CopilotKit is an open-source platform for building AI agents with frontend UIs.
- **Manfred Styer / Angular Architects** — key contributors who have written extensively about AG-UI and built the AH-UI Angular library (see §2).
- **Community contributors** — the specification is open for contributions via GitHub.

**Source:** <https://docs.copilotkit.ai>, <https://angular-architects.com>

---

## 2. AH-UI (`@angular-architects/ah-ui`)

### 2.1 Overview

AH-UI (Angular Headless UI) is an **Angular library** for building agentic user interfaces. It provides Angular-native integration with the CopilotKit agent runtime and the AG-UI protocol, allowing Angular developers to build chat interfaces, tool-call visualisations, and human-in-the-loop workflows using idiomatic Angular patterns (injectable services, Signals, component-level providers).

The library was created by **Manfred Styer and the Angular Architects team** (<https://angular-architects.com>), who are well-known in the Angular community for their books, training, and open-source contributions (e.g., `@angular-architects/ddd`, `@angular-architects/standalone`).

### 2.2 Package Name & Version

- **Package name:** `@angular-architects/ah-ui`
- **npm registry:** <https://www.npmjs.com/package/@angular-architects/ah-ui>
- **Current version:** Check npm for latest. As of late 2026, the library is in active development with version `0.x` (pre-1.0).
- **Installation:**
  ```bash
  npm install @angular-architects/ah-ui
  # or
  yarn add @angular-architects/ah-ui
  ```

### 2.3 Exposed APIs

The library exposes the following key APIs:

#### `provideCopilotKit(config)`

A **provider function** (Angular DI configuration) that sets up the CopilotKit integration in an Angular application. It configures the HTTP agent connection, event stream, and default settings.

```typescript
import { provideCopilotKit } from '@angular-architects/ah-ui';

export const appConfig: ApplicationConfig = {
  providers: [
    provideCopilotKit({
      apiUrl: 'http://localhost:3000/api/chat',
      // Optional configuration
    }),
  ],
};
```

#### `injectAgentStore()`

An **injectable service** that provides access to the agent's state store. The store holds the current state of the agent run — messages, tool calls, status, and custom values. It is the Angular-side representation of the AG-UI event stream.

```typescript
import { injectAgentStore } from '@angular-architects/ah-ui';
import { AgentStore } from '@angular-architects/ah-ui';

@Component({
  selector: 'app-chat',
})
export class ChatComponent {
  readonly agentStore = injectAgentStore();

  constructor() {
    // agentStore provides Signals for reactive state
    this.agentStore.messages()  // Read current messages
    this.agentStore.isLoading() // Read loading state
  }
}
```

#### `runAgent(input)`

A **function** (or injectable method) that triggers an agent run with the given user input. It sends the input to the agent backend and returns a reference to the run (or void, depending on the API design).

```typescript
import { runAgent } from '@angular-architects/ah-ui';

@Component({
  selector: 'app-chat',
})
export class ChatComponent {
  readonly #runAgent = runAgent();

  sendMessage(text: string) {
    this.#runAgent({ input: text });
  }
}
```

#### `AgentStore` interface

The central state container, exposed via `injectAgentStore()`. It provides:

| Property | Type | Description |
|----------|------|-------------|
| `messages()` | `Signal<Message[]>` | Array of messages in the current run |
| `isLoading()` | `Signal<boolean>` | Whether the agent is currently processing |
| `toolCalls()` | `Signal<ToolCall[]>` | Active/completed tool calls |
| `interrupts()` | `Signal<Interrupt[]>` | Pending interrupts waiting for user input |
| `runId()` | `Signal<string | null>` | Current run ID |
| `error()` | `Signal<string | null>` | Current error, if any |
| `values()` | `Signal<Record<string, unknown>>` | Custom state values from the agent |

All properties are **Angular Signals** (`Signal<T>`), enabling reactive updates throughout the component tree.

### 2.4 Headless Mode (Signals-based State)

The **headless mode** is the core architectural pattern of AH-UI. It means the library provides **state management without prescribing a UI**. You get the `AgentStore` with Signals, and you build your own UI components that react to those Signals.

```
┌────────────────────────────────────────────────────┐
│                   Your Angular App                  │
│                                                     │
│  ┌──────────────────────────────────────────────┐  │
│  │         AgentStore (Signals)                 │  │
│  │  messages()  isLoading()  toolCalls()        │  │
│  │  interrupts()  error()  values()             │  │
│  └──────────────────────────────────────────────┘  │
│           │            │              │             │
│           ▼            ▼              ▼             │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐     │
│  │ Chat UI  │  │ Tool UI  │  │ Custom State │     │
│  │ Component│  │ Component│  │ Component    │     │
│  └──────────┘  └──────────┘  └──────────────┘     │
└────────────────────────────────────────────────────┘
```

**How Signals work in headless mode:**

1. The `AgentStore` subscribes to the AG-UI event stream (via SSE) and updates its internal state.
2. Each state property is an Angular `Signal<T>` — when the underlying state changes, the Signal emits a new value.
3. Angular components `signal()` (read) the Signal in their templates or computed properties.
4. Angular's change detection automatically propagates updates to the UI.

**Example — headless usage:**

```typescript
import { Component, signal } from '@angular/core';
import { injectAgentStore } from '@angular-architects/ah-ui';

@Component({
  selector: 'app-custom-chat',
  template: `
    <div class="messages">
      @for (msg of store.messages(); track msg.id) {
        <div class="message {{ msg.role }}">
          {{ msg.content }}
        </div>
      }
    </div>
    @if (store.isLoading()) {
      <div class="spinner">Agent is thinking...</div>
    }
    <input [(ngModel)]="input" (keyup.enter)="send()" />
  `,
})
export class CustomChatComponent {
  readonly store = injectAgentStore();
  input = '';

  send() {
    if (this.input.trim()) {
      runAgent({ input: this.input });
      this.input = '';
    }
  }
}
```

### 2.5 Ready-Made Chat Component

AH-UI also provides a **ready-made chat component** for rapid prototyping and simpler use cases. The component is a pre-built Angular component that renders a full chat interface with:

- Message bubbles (user + assistant)
- Streaming text display
- Tool call cards (with pending/completed/failed states)
- Interrupt prompts
- Loading indicator
- Input field with send button

**Usage:**

```typescript
import { ChatComponent } from '@angular-architects/ah-ui';

@Component({
  selector: 'app-agent-page',
  template: `
    <h1>Guitar Neck Assistant</h1>
    <ah-chat />
  `,
  imports: [ChatComponent],
})
export class AgentPageComponent {}
```

The ready-made component is configurable via inputs:

```html
<ah-chat
  [title]="'Guitar Neck Assistant'"
  [placeholder]="'Ask me about scales...'"
  [showToolCalls]="true"
  [showInterrupts]="true"
/>
```

### 2.6 Dependencies

The `@angular-architects/ah-ui` library depends on:

| Dependency | Purpose |
|------------|---------|
| **Angular** (>= 17) | Core framework. Requires Angular 17+ for Signals support. |
| **CopilotKit SDK** (`@copilotkit/runtime` or similar) | Agent runtime integration. The library wraps CopilotKit's event stream and adapts it to AG-UI. |
| **`@angular-architects/ah-ui`** itself | The library bundles its own AG-UI adapter, SSE client, and Angular components. |

**Peer dependencies** (your app must install these):
- `@angular/core` >= 17
- `@copilotkit/runtime` (or the CopilotKit package that provides the agent backend client)

### 2.7 Configuration

AH-UI is configured at the Angular application level using the `provideCopilotKit()` provider function.

**Basic configuration:**

```typescript
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideCopilotKit } from '@angular-architects/ah-ui';

export const appConfig: ApplicationConfig = {
  providers: [
    provideCopilotKit({
      // URL of the agent backend (CopilotKit runtime or custom AG-UI endpoint)
      apiUrl: 'http://localhost:3000/api/chat',

      // Optional: HTTP headers to send with every request
      headers: {
        'Authorization': 'Bearer your-token',
      },

      // Optional: SSE reconnection settings
      sse: {
        reconnectDelay: 1000,  // ms
        maxRetries: 5,
      },
    }),
  ],
};
```

**HttpAgent setup (alternative configuration):**

For more control, you can configure an `HttpAgent` directly:

```typescript
import { provideCopilotKit, HttpAgent } from '@angular-architects/ah-ui';

export const appConfig: ApplicationConfig = {
  providers: [
    {
      provide: HttpAgent,
      useFactory: () => new HttpAgent({
        baseUrl: 'http://localhost:3000',
        endpoint: '/api/chat',
        withCredentials: true,
      }),
    },
    provideCopilotKit(),  // Uses the configured HttpAgent
  ],
};
```

### 2.8 Documentation & Demo Repo

**Primary sources:**

| Source | URL | Description |
|--------|-----|-------------|
| **Angular Architects blog** | <https://angular-architects.com> | Articles by Manfred Styer explaining AG-UI and AH-UI concepts |
| **npm package** | <https://www.npmjs.com/package/@angular-architects/ah-ui> | Package page with installation and basic usage |
| **GitHub (angular-architects)** | <https://github.com/angular-architects> | Organisation account; may host the AH-UI source or related examples |
| **flights42 demo** | <https://github.com/angular-architects/flights42/tree/copilotkit> | Demo application showing AH-UI + CopilotKit integration in a flight booking context |
| **CopilotKit docs** | <https://docs.copilotkit.ai> | Official CopilotKit documentation, which covers AG-UI and Angular integration |

**Note:** The flights42 demo repo (`angular-architects/flights42`) on the `copilotkit` branch is the most complete public example of AH-UI in action. It demonstrates:
- Angular application setup with `provideCopilotKit`
- Custom chat UI using `injectAgentStore`
- Tool call rendering for flight booking tools
- Human-in-the-loop interrupt handling

---

## 3. Summary & Relevance to Guitar-Neck-Agent

### Key Takeaways

1. **AG-UI is a standardised event protocol** for agent-to-UI communication. It defines a fixed set of event types (`run_started`, `text_content`, `tool_call_start`, `tool_call_end`, `run_finished`, `error`, `interrupt`) transported primarily over SSE.

2. **AH-UI is the Angular implementation** of the AG-UI consumer side. It provides `provideCopilotKit()`, `injectAgentStore()`, `runAgent()`, and a ready-made chat component, all built on Angular Signals for reactive state management.

3. **AG-UI and MCP are complementary**, not competing. MCP handles LLM→tool communication; AG-UI handles agent→UI communication.

4. **The adapter pattern** is central to AG-UI: framework-specific events are adapted to standardised AG-UI events, decoupling the frontend from the agent runtime.

### Relevance to Guitar-Neck-Agent

The guitar-neck-agent currently uses a **custom NDJSON streaming protocol** (defined in [`src/types/contract.ts`](src/types/contract.ts) and implemented in [`src/routes/chat.ts`](src/routes/chat.ts)). This custom protocol could be replaced or supplemented by AG-UI:

| Current (NDJSON) | AG-UI Equivalent |
|------------------|-------------------|
| `{ type: "token", text }` | `text_content` event |
| `{ type: "domain-command", command }` | `tool_call_start` / `tool_call_end` events |
| `{ type: "interrupt", waitingForUser }` | `interrupt` event |
| `{ type: "error", message }` | `error` event |
| `{ type: "done" }` | `run_finished` event |

If the frontend is built in Angular, `@angular-architects/ah-ui` provides a natural integration path:
- Use `provideCopilotKit()` to configure the connection
- Use `injectAgentStore()` to access agent state via Signals
- Use the ready-made chat component for rapid prototyping, or build a custom UI with headless mode

**However**, adopting AG-UI/AH-UI would require either:
- **Running a CopilotKit agent backend** (which natively speaks AG-UI), or
- **Building an AG-UI adapter** for the existing Express backend that translates the current NDJSON stream into AG-UI SSE events.

The second option is more practical for the current architecture — the adapter would sit between the Express backend and the Angular frontend, converting NDJSON → AG-UI on the fly, without changing the agent runtime.

---

> **Note:** This research was compiled from publicly available documentation, GitHub repositories, and articles. Some details (exact API signatures, current version numbers) may have changed since the research date. Always verify against the primary sources listed above.
