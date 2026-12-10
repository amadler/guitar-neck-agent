import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import express from "express";
import { EventType } from "@ag-ui/core";
import { EventEncoder } from "@ag-ui/encoder";
import { v4 as uuid } from "uuid";
import { ChatService, type DbOps } from "../chat/service.js";

// ─── Mock agent ────────────────────────────────────────────────────────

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

// ─── AG-UI handler factory (same logic as chat.ts but with DI) ────────

function createAgUiHandler(cs: ChatService) {
  return async (req: any, res: any) => {
    const body = req.body as Record<string, unknown>;
    const userId = req.session?.userId;
    if (!userId) { res.status(401).json({ error: "Not authenticated" }); return; }

    const threadId = body.threadId as string | undefined;
    const messages = body.messages as Array<{ role: string; content: string }> | undefined;
    const lessonMode = Boolean(body.lessonMode);
    const lessonId = body.lessonId as string | undefined;
    const domainState = body.domainState as any;

    const userMessage = messages?.findLast?.((m: any) => m.role === "user") ?? messages?.[0];
    const text = userMessage?.content ?? "";
    if (!text) { res.status(400).json({ error: "No user message found" }); return; }

    const threadCheck = await cs.findOrCreateThread(threadId, userId, lessonId);
    if (!threadCheck.ok) { res.status(threadCheck.status).json({ error: threadCheck.error }); return; }

    const abortController = cs.tryAcquireLock(threadId);
    if (!abortController) { res.status(409).json({ error: "A run is already in progress for this thread" }); return; }

    const apiKey = await cs.resolveApiKey(userId);
    if (!apiKey) {
      cs.releaseLock(threadId);
      res.status(400).json({ error: "No API key configured" });
      return;
    }

    const runId = uuid();
    const encoder = new EventEncoder();
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    res.on("close", () => abortController.abort());

    const emit = (event: Record<string, unknown>) => {
      try { res.write(encoder.encodeSSE(event as any)); } catch { /* ignore */ }
    };

    try {
      emit({ type: EventType.RUN_STARTED, threadId, runId });

      let commandSequence = 0;
      const executeCommand = async (command: any) => {
        commandSequence++;
        emit({ type: EventType.CUSTOM, name: "guitar-neck.domain-command.v1", value: { commandId: `${runId}.${commandSequence}`, command } });
      };

      const interactionDensity = process.env.LESSON_INTERACTION_DENSITY ?? "balanced";
      const agent = await cs.createAgent(
        { domainState: domainState ?? {}, executeCommand } as any,
        lessonMode,
        { apiKey, model: process.env.OPENROUTER_MODEL!, interactionDensity },
      );

      const stream = await agent.streamEvents(
        { messages: [new (await import("@langchain/core/messages")).HumanMessage(text)] },
        { configurable: { thread_id: threadId }, version: "v3", signal: abortController.signal },
      );

      const messageId = uuid();
      emit({ type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" });

      for await (const message of stream.messages) {
        for await (const token of message.text) {
          emit({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: token });
        }
      }

      emit({ type: EventType.TEXT_MESSAGE_END, messageId });

      emit({
        type: EventType.RUN_FINISHED, threadId, runId,
        outcome: stream.interrupted
          ? { type: "interrupt", interrupts: [] }
          : { type: "success" },
      });
    } catch (err) {
      if (abortController.signal.aborted) return;
      emit({ type: EventType.RUN_ERROR, message: err instanceof Error ? err.message : "Unknown error", code: "STREAM_ERROR" });
    } finally {
      cs.releaseLock(threadId);
      try { res.end(); } catch { /* ignore */ }
    }
  };
}

// ─── Mock DB ───────────────────────────────────────────────────────────

const mockDb: DbOps = {
  select: () => ({
    from: () => ({
      where: () => ({
        limit: async () => [{ id: "thread-1", userId: "user-1" }],
      }),
    }),
  }),
  insert: () => ({ values: async () => undefined }),
};

// ─── Helpers ────────────────────────────────────────────────────────────

function createApp(cs: ChatService) {
  const app = express();
  app.use(express.json());
  app.use("/api/chat", (req: any, _res: any, next: any) => {
    req.session = { userId: "user-1" };
    next();
  });
  app.post("/api/chat/ag-ui", createAgUiHandler(cs));
  return app;
}

function parseSSE(body: string): Record<string, unknown>[] {
  return body
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const match = block.match(/^data: (.+)$/m);
      if (!match) return null;
      try { return JSON.parse(match[1]); } catch { return null; }
    })
    .filter((e): e is Record<string, unknown> => e !== null);
}

const defaultBody = {
  threadId: "thread-1",
  messages: [{ role: "user", content: "Hello" }],
  lessonMode: false,
};

// ─── Tests ──────────────────────────────────────────────────────────────

describe("POST /api/chat/ag-ui", () => {
  let cs: ChatService;
  let app: express.Express;

  beforeEach(async () => {
    process.env.OPENROUTER_MODEL = "test-model";
    process.env.LESSON_INTERACTION_DENSITY = "balanced";
    cs = new ChatService();
    cs.db = mockDb;
    cs.credentialsService = {
      getDecryptedKey: async () => "mock-api-key",
    };
    cs.createAgent = async () => ({
      streamEvents: async () => ({ messages: [], interrupted: false }),
    }) as any;
    app = createApp(cs);
  });

  it("returns SSE content type", async () => {
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
  });

  it("returns RUN_STARTED as first event", async () => {
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    expect(events[0]?.type).toBe("RUN_STARTED");
  });

  it("returns 400 when no user message", async () => {
    const res = await request(app).post("/api/chat/ag-ui").send({ threadId: "thread-1", messages: [], lessonMode: false });
    expect(res.status).toBe(400);
  });

  it("returns 403 for wrong thread owner", async () => {
    cs.db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: "thread-1", userId: "user-2" }],
          }),
        }),
      }),
      insert: () => ({ values: async () => undefined }),
    } as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(403);
  });

  it("streams TEXT_MESSAGE_CONTENT for each token", async () => {
    const tokens = ["Hello", " ", "world"];
    cs.createAgent = async () => ({
      streamEvents: async () => createMockStream(tokens),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const content = events.filter((e) => e.type === "TEXT_MESSAGE_CONTENT");
    expect(content.map((e) => e.delta)).toEqual(tokens);
  });

  it("ends with RUN_FINISHED", async () => {
    cs.createAgent = async () => ({
      streamEvents: async () => createMockStream(["done"], false),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    expect(events[events.length - 1]?.type).toBe("RUN_FINISHED");
  });

  it("sends RUN_FINISHED with interrupt outcome when interrupted", async () => {
    cs.createAgent = async () => ({
      streamEvents: async () => createMockStream(["wait"], true),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const last = events[events.length - 1];
    expect(last.type).toBe("RUN_FINISHED");
    expect((last as any).outcome?.type).toBe("interrupt");
  });

  it("sends RUN_ERROR on agent failure", async () => {
    cs.createAgent = async () => ({
      streamEvents: async () => { throw new Error("Model API error"); },
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const errors = events.filter((e) => e.type === "RUN_ERROR");
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect((errors[0] as any).message).toBe("Model API error");
  });

  it("wraps content in TEXT_MESSAGE_START and TEXT_MESSAGE_END", async () => {
    cs.createAgent = async () => ({
      streamEvents: async () => createMockStream(["hi"]),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const types = parseSSE(res.text).map((e) => e.type);
    expect(types.indexOf("TEXT_MESSAGE_START")).toBeGreaterThanOrEqual(0);
    expect(types.indexOf("TEXT_MESSAGE_END")).toBeGreaterThan(types.indexOf("TEXT_MESSAGE_START"));
  });

  it("releases thread lock after completion", async () => {
    cs.createAgent = async () => ({
      streamEvents: async () => createMockStream(["ok"]),
    }) as any;
    const r1 = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(r1.status).toBe(200);
    const r2 = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(r2.status).toBe(200);
  });

  it("returns 400 when no API key", async () => {
    const origKey = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    // Create a fresh service with no API key
    const csNoKey = new ChatService();
    csNoKey.db = mockDb;
    csNoKey.credentialsService = {
      getDecryptedKey: async () => null,
    };
    csNoKey.createAgent = async () => ({
      streamEvents: async () => ({ messages: [], interrupted: false }),
    }) as any;
    const appNoKey = createApp(csNoKey);
    const res = await request(appNoKey).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(400);
    if (origKey) process.env.OPENROUTER_API_KEY = origKey;
  });
});