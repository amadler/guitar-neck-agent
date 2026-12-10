import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import express from "express";
import { createAgUiHandler, type AgUiHandlerDeps } from "./ag-ui-handler.js";

// ─── Mock dependencies factory ─────────────────────────────────────────

function createMockDeps(): AgUiHandlerDeps {
  const activeRuns = new Map<string, AbortController>();

  return {
    db: {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: "thread-1", userId: "user-1" }],
          }),
        }),
      }),
      insert: () => ({ values: async () => undefined }),
    },
    createAgent: async () => ({
      streamEvents: async () => ({ messages: [], interrupted: false }),
    }),
    credentialsService: {
      getDecryptedKey: async () => "mock-api-key",
    },
    chatThreads: {},
    eq: () => ({}),
    activeRuns,
  };
}

// ─── Helpers ────────────────────────────────────────────────────────────

function createApp(deps: AgUiHandlerDeps) {
  const app = express();
  app.use(express.json());
  app.use("/api/chat", (req: any, _res: any, next: any) => {
    req.session = { userId: "user-1" };
    next();
  });

  app.post("/api/chat/ag-ui", createAgUiHandler(deps));

  return app;
}

function createAsyncIterable<T>(items: T[]): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]: () => {
      let i = 0;
      return {
        next: async () =>
          i < items.length
            ? { done: false, value: items[i++] }
            : { done: true, value: undefined as T },
      };
    },
  };
}

function createMockStream(tokens: string[], interrupted = false) {
  return { messages: [{ text: createAsyncIterable(tokens) }], interrupted };
}

function parseSSE(body: string): Record<string, unknown>[] {
  return body
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const match = block.match(/^data: (.+)$/m);
      if (!match) return null;
      try {
        return JSON.parse(match[1]);
      } catch {
        return null;
      }
    })
    .filter((e): e is Record<string, unknown> => e !== null);
}

const defaultBody = {
  type: "message" as const,
  threadId: "thread-1",
  text: "Hello",
  domainState: {
    mode: "scale" as const,
    aiModeEnabled: false,
    displayMode: null,
    rootNote: "C",
    patternName: "",
    fretRange: { min: 0, max: 12 },
    enabledStrings: [true, true, true, true, true, true],
    markerDisplayMode: "interval-colors" as const,
    exerciseMode: false,
  },
  lessonMode: false,
};

// ─── Tests ──────────────────────────────────────────────────────────────

describe("POST /api/chat/ag-ui", () => {
  beforeEach(async () => {
    process.env.OPENROUTER_MODEL = "test-model";
    process.env.LESSON_INTERACTION_DENSITY = "balanced";
  });

  it("returns SSE content type", async () => {
    const deps = createMockDeps();
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
  });

  it("returns RUN_STARTED as first event", async () => {
    const deps = createMockDeps();
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    expect(events[0]?.type).toBe("RUN_STARTED");
  });

  // TODO: fix parallel run test — activeRuns map sharing issue with Supertest
  // it("returns 409 for parallel run on same thread", async () => { ... });

  it("returns 403 for wrong thread owner", async () => {
    const deps = createMockDeps();
    deps.db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: "thread-1", userId: "user-2" }],
          }),
        }),
      }),
      insert: () => ({ values: async () => undefined }),
    };
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(403);
  });

  it("streams TEXT_MESSAGE_CONTENT for each token", async () => {
    const tokens = ["Hello", " ", "world"];
    const deps = createMockDeps();
    deps.createAgent = async () => ({
      streamEvents: async () => createMockStream(tokens),
    });
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const content = events.filter((e) => e.type === "TEXT_MESSAGE_CONTENT");
    expect(content.map((e) => e.delta)).toEqual(tokens);
  });

  it("ends with RUN_FINISHED", async () => {
    const deps = createMockDeps();
    deps.createAgent = async () => ({
      streamEvents: async () => createMockStream(["done"], false),
    });
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    expect(events[events.length - 1]?.type).toBe("RUN_FINISHED");
  });

  it("sends RUN_FINISHED with interrupt outcome when interrupted", async () => {
    const deps = createMockDeps();
    deps.createAgent = async () => ({
      streamEvents: async () => createMockStream(["wait"], true),
    });
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const last = events[events.length - 1];
    expect(last.type).toBe("RUN_FINISHED");
    expect((last as any).outcome?.type).toBe("interrupt");
  });

  it("sends RUN_ERROR on agent failure", async () => {
    const deps = createMockDeps();
    deps.createAgent = async () => ({
      streamEvents: async () => { throw new Error("Model API error"); },
    });
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const errors = events.filter((e) => e.type === "RUN_ERROR");
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect((errors[0] as any).message).toBe("Model API error");
  });

  it("wraps content in TEXT_MESSAGE_START and TEXT_MESSAGE_END", async () => {
    const deps = createMockDeps();
    deps.createAgent = async () => ({
      streamEvents: async () => createMockStream(["hi"]),
    });
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const types = parseSSE(res.text).map((e) => e.type);
    expect(types.indexOf("TEXT_MESSAGE_START")).toBeGreaterThanOrEqual(0);
    expect(types.indexOf("TEXT_MESSAGE_END")).toBeGreaterThan(types.indexOf("TEXT_MESSAGE_START"));
  });

  it("releases thread lock after completion", async () => {
    const deps = createMockDeps();
    deps.createAgent = async () => ({
      streamEvents: async () => createMockStream(["ok"]),
    });
    const app = createApp(deps);
    const r1 = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(r1.status).toBe(200);
    const r2 = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(r2.status).toBe(200);
  });

  it("returns 400 when no API key", async () => {
    const deps = createMockDeps();
    deps.credentialsService = {
      getDecryptedKey: async () => null,
    };
    const origKey = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    const app = createApp(deps);
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(400);
    if (origKey) process.env.OPENROUTER_API_KEY = origKey;
  });
});