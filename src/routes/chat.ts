import { Router } from "express";
import { HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { EventType } from "@ag-ui/core";
import { EventEncoder } from "@ag-ui/encoder";
import { v4 as uuid } from "uuid";
import type { AgentRunContext } from "../agent.js";
import type { ChatRequestBody, ChatResponseEvent, DomainCommand, DomainState } from "../types/contract.js";
import { requireAuth } from "../auth/middleware.js";
import { chatService } from "../chat/service.js";

export const chatRouter = Router();

const DEFAULT_DOMAIN_STATE: DomainState = {
  mode: "scale",
  aiModeEnabled: false,
  displayMode: null,
  rootNote: "C",
  patternName: "",
  fretRange: { min: 0, max: 12 },
  enabledStrings: [true, true, true, true, true, true],
  markerDisplayMode: "interval-colors",
  exerciseMode: false,
};

// ─── NDJSON endpoint (existing) ────────────────────────────────────────

chatRouter.post("/", requireAuth, async (req, res) => {
  const { type, threadId, text, domainState, lessonMode, lessonId } = req.body as ChatRequestBody;
  const userId = req.session.userId!;

  const threadCheck = await chatService.findOrCreateThread(threadId, userId, lessonId);
  if (!threadCheck.ok) { res.status(threadCheck.status).json({ error: threadCheck.error }); return; }

  const emit = (event: ChatResponseEvent) => { res.write(JSON.stringify(event) + "\n"); };
  const resolvedDomainState = domainState ?? DEFAULT_DOMAIN_STATE;

  const apiKey = await chatService.resolveApiKey(userId);
  if (!apiKey) {
    emit({ type: "error", message: "No API key configured. Please add your OpenRouter key in settings." });
    res.end();
    return;
  }

  let commandQueue: Promise<void> = Promise.resolve();
  const executeCommand = async (command: DomainCommand) => {
    await (commandQueue = commandQueue.then(() => { emit({ type: "domain-command", command }); }));
  };

  const ctx: AgentRunContext = { domainState: resolvedDomainState, executeCommand };
  const interactionDensity = process.env.LESSON_INTERACTION_DENSITY ?? "balanced";

  const agent = await chatService.createAgent(ctx, lessonMode, {
    apiKey, model: process.env.OPENROUTER_MODEL!, interactionDensity,
  });

  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-cache");

  try {
    const input = type === "resume"
      ? new Command({ resume: text })
      : { messages: [new HumanMessage(text)] };

    const stream = await agent.streamEvents(input, {
      configurable: { thread_id: threadId }, version: "v3",
    });

    let finalText = "";
    for await (const message of stream.messages) {
      let currentText = "";
      for await (const token of message.text) { currentText += token; }
      if (currentText.trim()) finalText = currentText;
    }

    if (finalText) emit({ type: "token", text: finalText, contentType: "text/markdown" });
    emit({ type: "interrupt", waitingForUser: Boolean(stream.interrupted) });
    emit({ type: "done" });
  } catch (err) {
    emit({ type: "error", message: err instanceof Error ? err.message : "Unknown error" });
  } finally {
    res.end();
  }
});

// ─── AG-UI endpoint ────────────────────────────────────────────────────

chatRouter.post("/ag-ui", requireAuth, async (req, res) => {
  const body = req.body as Record<string, unknown>;
  const userId = req.session.userId!;

  // ── Parse AG-UI RunAgentInput ──────────────────────────────────────
  const threadId = body.threadId as string | undefined;
  const messages = body.messages as Array<{ role: string; content: string }> | undefined;
  const lessonMode = Boolean(body.lessonMode);
  const lessonId = body.lessonId as string | undefined;
  const type = (body.type as string | undefined) ?? "message";
  const forwardedProps = body.forwardedProps as Record<string, unknown> | undefined;

  // Read domainState from forwardedProps.guitarNeck (AG-UI convention)
  // or from the top-level domainState field
  const domainState = (body.domainState ??
    (forwardedProps?.guitarNeck as DomainState | undefined)) as DomainState | undefined;

  // Extract text from the last user message
  let userMessage: { role: string; content: string } | undefined;
  if (messages && messages.length > 0) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") { userMessage = messages[i]; break; }
    }
    if (!userMessage) userMessage = messages[0];
  }
  const text = userMessage?.content ?? "";
  if (!text) { res.status(400).json({ error: "No user message found" }); return; }

  // ── Thread ownership check ─────────────────────────────────────────
  const threadCheck = await chatService.findOrCreateThread(threadId, userId, lessonId);
  if (!threadCheck.ok) { res.status(threadCheck.status).json({ error: threadCheck.error }); return; }

  // ── Resolve API key BEFORE acquiring lock ──────────────────────────
  // This avoids leaving a stale lock if resolveApiKey throws
  const apiKey = await chatService.resolveApiKey(userId);
  if (!apiKey) {
    res.status(400).json({ error: "No API key configured. Please add your OpenRouter key in settings." });
    return;
  }

  // ── Thread lock (atomic — no await between check and set) ──────────
  const abortController = chatService.tryAcquireLock(threadId);
  if (!abortController) {
    res.status(409).json({ error: "A run is already in progress for this thread" });
    return;
  }

  // ── SSE setup ─────────────────────────────────────────────────────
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

  const resolvedDomainState = domainState ?? DEFAULT_DOMAIN_STATE;

  try {
    // ── RUN_STARTED ─────────────────────────────────────────────────
    emit({ type: EventType.RUN_STARTED, threadId, runId });

    // ── Agent setup ─────────────────────────────────────────────────
    let commandSequence = 0;
    const executeCommand = async (command: DomainCommand) => {
      commandSequence++;
      emit({
        type: EventType.CUSTOM,
        name: "guitar-neck.domain-command.v1",
        value: { commandId: `${runId}.${commandSequence}`, command },
      });
    };

    const ctx: AgentRunContext = { domainState: resolvedDomainState, executeCommand };
    const interactionDensity = process.env.LESSON_INTERACTION_DENSITY ?? "balanced";

    const agent = await chatService.createAgent(ctx, lessonMode, {
      apiKey, model: process.env.OPENROUTER_MODEL!, interactionDensity,
    });

    const input = type === "resume"
      ? new Command({ resume: text })
      : { messages: [new HumanMessage(text)] };

    const stream = await agent.streamEvents(input, {
      configurable: { thread_id: threadId },
      version: "v3",
      signal: abortController.signal,
    });

    // ── Stream tokens as TEXT_MESSAGE_CONTENT ───────────────────────
    const messageId = uuid();
    emit({ type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" });

    for await (const message of stream.messages) {
      for await (const token of message.text) {
        emit({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: token });
      }
    }

    emit({ type: EventType.TEXT_MESSAGE_END, messageId });

    // ── RUN_FINISHED ────────────────────────────────────────────────
    if (stream.interrupted) {
      // TODO: extract actual pause IDs from stream metadata when available
      emit({
        type: EventType.RUN_FINISHED,
        threadId, runId,
        outcome: { type: "interrupt", interrupts: [] },
      });
    } else {
      emit({
        type: EventType.RUN_FINISHED,
        threadId, runId,
        outcome: { type: "success" },
      });
    }
  } catch (err) {
    if (abortController.signal.aborted) return;
    emit({
      type: EventType.RUN_ERROR,
      message: err instanceof Error ? err.message : "Unknown error",
      code: "STREAM_ERROR",
    });
  } finally {
    chatService.releaseLock(threadId);
    try { res.end(); } catch { /* ignore */ }
  }
});
