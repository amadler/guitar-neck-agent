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
  const forwardedProps = body.forwardedProps as Record<string, unknown> | undefined;
  const guitarNeck = forwardedProps?.guitarNeck as Record<string, unknown> | undefined;

  // Read lesson mode from forwardedProps.guitarNeck.mode (AG-UI convention)
  const lessonMode = guitarNeck?.mode === "lesson";
  const lessonId = (guitarNeck?.lessonId as string | undefined) ?? (body.lessonId as string | undefined);

  // Read intent from forwardedProps.guitarNeck.intent
  const intent = (guitarNeck?.intent as string | undefined) ?? "message";

  // Read domainState from forwardedProps.guitarNeck.domainState (AG-UI convention)
  const domainState = (guitarNeck?.domainState as DomainState | undefined) ?? DEFAULT_DOMAIN_STATE;

  // Detect resume: either from intent, body.type, or presence of resume[] in body
  const bodyResume = body.resume as Array<{ interruptId: string; status: string; payload?: string }> | undefined;
  const isResume = intent === "resume" || body.type === "resume" || (bodyResume && bodyResume.length > 0);

  // Extract text from the last user message (for non-resume requests)
  let text = "";
  if (messages && messages.length > 0) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") { text = messages[i].content; break; }
    }
    if (!text && messages.length > 0) text = messages[0].content;
  }

  // Resume requests may have empty text — that's OK
  if (!text && !isResume) {
    res.status(400).json({ error: "No user message found" });
    return;
  }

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

    // Build resume input for the graph
    // The graph expects the user's answer text, not the entire resume object
    let resumeText = text;
    if (isResume) {
      if (bodyResume && bodyResume.length > 0) {
        // Standard AG-UI resume: resume: [{ interruptId, status, payload }]
        // 'payload' contains the actual user response (e.g., "piąty")
        resumeText = (bodyResume[0].payload as string | undefined) ?? text;
      } else if (guitarNeck?.resumePayload) {
        const rp = guitarNeck.resumePayload as Record<string, unknown>;
        resumeText = (rp.payload as string | undefined) ?? (rp.text as string | undefined) ?? text;
      }
    }

    const input = isResume
      ? new Command({ resume: resumeText })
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
      // Extract pause IDs from stream metadata
      // stream.interrupts may contain [{ interruptId, message }] from DeepAgent
      // Extract pause IDs and questions from stream metadata
      // DeepAgent interrupts may have: interruptId, id, prompt, message, reason, value
      const interrupts = (stream as any).interrupts?.map?.((i: any) => {
        // Try all possible field names for the prompt/question
        const reason = i.reason ?? i.message ?? i.prompt ?? i.value?.prompt ?? i.value?.message ?? "";
        return {
          id: i.interruptId ?? i.id,
          reason,
        };
      }) ?? [];
      emit({
        type: EventType.RUN_FINISHED,
        threadId, runId,
        outcome: { type: "interrupt", interrupts },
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
