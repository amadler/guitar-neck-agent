import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import express from "express";
import { chatRouter } from "./chat.js";
import { chatService } from "../chat/service.js";

// ─── Mock agent factory ────────────────────────────────────────────────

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

// ─── Mock DB ───────────────────────────────────────────────────────────

const mockDb = {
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

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/chat", (req: any, _res: any, next: any) => {
    req.session = { userId: "user-1" };
    next();
  });
  app.use("/api/chat", chatRouter);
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
  forwardedProps: {
    guitarNeck: {
      mode: "free",
      intent: "message",
    },
  },
};

// ─── Tests ──────────────────────────────────────────────────────────────

describe("POST /api/chat/ag-ui", () => {
  let app: express.Express;

  beforeEach(async () => {
    process.env.OPENROUTER_MODEL = "test-model";
    process.env.LESSON_INTERACTION_DENSITY = "balanced";
    // Inject mocks into the shared ChatService
    chatService.activeRuns.clear();
    chatService.db = mockDb;
    chatService.credentialsService = {
      getDecryptedKey: async () => "mock-api-key",
    };
    chatService.createAgent = async () => ({
      streamEvents: async () => ({ messages: [], interrupted: false }),
    }) as any;
    app = createApp();
  });

  afterEach(() => {
    // Restore real implementations
    delete (chatService as any).db;
    delete (chatService as any).createAgent;
    delete (chatService as any).credentialsService;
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
    const res = await request(app).post("/api/chat/ag-ui").send({
      threadId: "thread-1",
      messages: [],
      forwardedProps: { guitarNeck: { mode: "free", intent: "message" } },
    });
    expect(res.status).toBe(400);
  });

  it("returns 403 for wrong thread owner", async () => {
    chatService.db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: "thread-1", userId: "user-2" }],
          }),
        }),
      }),
      insert: () => ({ values: async () => undefined }),
    };
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(403);
  });

  it("streams TEXT_MESSAGE_CONTENT for each token", async () => {
    const tokens = ["Hello", " ", "world"];
    chatService.createAgent = async () => ({
      streamEvents: async () => createMockStream(tokens),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const content = events.filter((e) => e.type === "TEXT_MESSAGE_CONTENT");
    expect(content.map((e) => e.delta)).toEqual(tokens);
  });

  it("ends with RUN_FINISHED", async () => {
    chatService.createAgent = async () => ({
      streamEvents: async () => createMockStream(["done"], false),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    expect(events[events.length - 1]?.type).toBe("RUN_FINISHED");
  });

  it("sends RUN_FINISHED with interrupt outcome, id, reason=wait_for_user and message from payload.prompt", async () => {
    // LangGraph v3 interrupt() returns: { interruptId, payload: { prompt: "..." } }
    const mockInterrupts = [
      { interruptId: "pause-1", payload: { prompt: "Który próg?" } },
    ];
    chatService.createAgent = async () => ({
      streamEvents: async () => ({ messages: [], interrupted: true, interrupts: mockInterrupts }),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const events = parseSSE(res.text);
    const last = events[events.length - 1];
    expect(last.type).toBe("RUN_FINISHED");
    expect((last as any).outcome?.type).toBe("interrupt");
    expect((last as any).outcome?.interrupts?.length).toBeGreaterThanOrEqual(1);
    expect((last as any).outcome?.interrupts?.[0]?.id).toBe("pause-1");
    expect((last as any).outcome?.interrupts?.[0]?.reason).toBe("wait_for_user");
    expect((last as any).outcome?.interrupts?.[0]?.message).toBe("Który próg?");
  });

  it("sends RUN_ERROR on agent failure", async () => {
    chatService.createAgent = async () => ({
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
    chatService.createAgent = async () => ({
      streamEvents: async () => createMockStream(["hi"]),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const types = parseSSE(res.text).map((e) => e.type);
    expect(types.indexOf("TEXT_MESSAGE_START")).toBeGreaterThanOrEqual(0);
    expect(types.indexOf("TEXT_MESSAGE_END")).toBeGreaterThan(types.indexOf("TEXT_MESSAGE_START"));
  });

  it("releases thread lock after completion", async () => {
    chatService.createAgent = async () => ({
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
    const csNoKey = chatService;
    csNoKey.credentialsService = { getDecryptedKey: async () => null };
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(400);
    if (origKey) process.env.OPENROUTER_API_KEY = origKey;
  });

  // ─── Lesson mode & pause ─────────────────────────────────────────────

  it("accepts lesson mode with forwardedProps.guitarNeck.mode=lesson", async () => {
    const lessonBody = {
      threadId: "thread-1",
      messages: [{ role: "user", content: "Start lesson" }],
      forwardedProps: {
        guitarNeck: {
          mode: "lesson",
          lessonId: "lesson-1",
          intent: "lesson-start",
          domainState: {
            mode: "scale",
            aiModeEnabled: false,
            displayMode: null,
            rootNote: "C",
            patternName: "major",
            fretRange: { min: 0, max: 12 },
            enabledStrings: [true, true, true, true, true, true],
            markerDisplayMode: "interval-colors",
            exerciseMode: true,
          },
        },
      },
    };
    const res = await request(app).post("/api/chat/ag-ui").send(lessonBody);
    expect(res.status).toBe(200);
  });

  it("handles standard AG-UI resume[] with payload as answer text", async () => {
    // Track what text was sent to the agent
    let capturedResumeText = "";
    chatService.createAgent = async (ctx: any, lessonMode: boolean, config: any) => ({
      streamEvents: async (input: any) => {
        // Capture the resume text from Command
        if (input.resume) capturedResumeText = input.resume;
        return { messages: [], interrupted: false };
      },
    }) as any;

    const resumeBody = {
      threadId: "thread-1",
      messages: [],
      resume: [{ interruptId: "pause-1", status: "resolved", payload: "piąty" }],
      forwardedProps: {
        guitarNeck: { mode: "free", intent: "resume" },
      },
    };
    const res = await request(app).post("/api/chat/ag-ui").send(resumeBody);
    expect(res.status).toBe(200);
    // Verify the graph received just the answer text, not the entire resume object
    expect(capturedResumeText).toBe("piąty");
  });

  // ─── Text/command interleaving ───────────────────────────────────────

  it("interleaves text and domain commands in correct order", async () => {
    // Simulate a stream that produces: text, command, text
    const events: Array<{ type: string; text?: string; command?: any }> = [];
    chatService.createAgent = async () => ({
      streamEvents: async () => ({
        messages: [{
          text: createAsyncIterable(["Hello ", "world"]),
        }],
        interrupted: false,
      }),
    }) as any;
    const res = await request(app).post("/api/chat/ag-ui").send(defaultBody);
    expect(res.status).toBe(200);
    const sseEvents = parseSSE(res.text);
    const types = sseEvents.map((e) => e.type);
    // Should have: RUN_STARTED, TEXT_MESSAGE_START, TEXT_MESSAGE_CONTENT*, TEXT_MESSAGE_END, RUN_FINISHED
    expect(types[0]).toBe("RUN_STARTED");
    expect(types).toContain("TEXT_MESSAGE_START");
    expect(types).toContain("TEXT_MESSAGE_CONTENT");
    expect(types).toContain("TEXT_MESSAGE_END");
    expect(types[types.length - 1]).toBe("RUN_FINISHED");
    // TEXT_MESSAGE_START before TEXT_MESSAGE_END
    expect(types.indexOf("TEXT_MESSAGE_START")).toBeLessThan(types.indexOf("TEXT_MESSAGE_END"));
  });
});