import { Router } from "express";
import { HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { EventType } from "@ag-ui/core";
import { EventEncoder } from "@ag-ui/encoder";
import { v4 as uuid } from "uuid";
import { createAgent, type AgentRunContext } from "../agent.js";
import type { ChatRequestBody, ChatResponseEvent, DomainCommand, DomainState } from "../types/contract.js";
import { getWriter } from "../tools/domain-tools.js";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { chatThreads } from "../db/schema/chat_threads.js";
import { eq } from "drizzle-orm";
import { credentialsService } from "../credentials/service.js";
import { createAgUiHandler } from "./ag-ui-handler.js";

export const chatRouter = Router();

/**
 * In-memory lock preventing parallel runs on the same thread.
 * Maps threadId → AbortController for the active run.
 */
const activeRuns = new Map<string, AbortController>();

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

chatRouter.post("/", requireAuth, async (req, res) => {
  const {
    type,
    threadId,
    text,
    domainState,
    lessonMode,
    lessonId,
  } = req.body as ChatRequestBody;

  const userId = req.session.userId!;

  // Validate threadId if provided — must belong to this user
  try {
    if (threadId) {
      const [thread] = await db
        .select({ id: chatThreads.id, userId: chatThreads.userId })
        .from(chatThreads)
        .where(eq(chatThreads.id, threadId))
        .limit(1);

      if (thread) {
        // Thread exists — verify ownership
        if (thread.userId !== userId) {
          res.status(403).json({ error: "Thread does not belong to this user" });
          return;
        }
      } else {
        // Thread doesn't exist yet — create it with lessonId
        await db.insert(chatThreads).values({
          id: threadId,
          userId,
          lessonId: lessonId ?? null,
        });
      }
    }
  } catch (err) {
    res.status(503).json({
      error: "Database unavailable",
      message: err instanceof Error ? err.message : "Unknown error",
    });
    return;
  }

  const emit = (event: ChatResponseEvent) => {
    res.write(JSON.stringify(event) + "\n");
  };

  const resolvedDomainState = domainState ?? DEFAULT_DOMAIN_STATE;

  // Resolve API key — prefer user's encrypted credential, fallback to env for dev
  const userApiKey = await credentialsService.getDecryptedKey(userId);
  const apiKey = userApiKey ?? process.env.OPENROUTER_API_KEY;

  if (!apiKey) {
    emit({ type: "error", message: "No API key configured. Please add your OpenRouter key in settings." });
    res.end();
    return;
  }

  // Command sequencer — ensures deterministic ordering of domain commands
  // when the LLM calls multiple tools in parallel.
  // Each command waits for the previous one to finish emitting before proceeding.
  let commandQueue: Promise<void> = Promise.resolve();

  const executeCommand = async (command: DomainCommand) => {
    await (commandQueue = commandQueue.then(() => {
      emit({ type: "domain-command", command });
    }));
  };

  const ctx: AgentRunContext = {
    domainState: resolvedDomainState,
    executeCommand,
  };

  const interactionDensity = process.env.LESSON_INTERACTION_DENSITY ?? "balanced";

  const agent = await createAgent(ctx, lessonMode, {
    apiKey,
    model: process.env.OPENROUTER_MODEL!,
    interactionDensity,
  });

  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-cache");

  try {
    const input =
      type === "resume"
        ? new Command({ resume: text })
        : {
          messages: [new HumanMessage(text)],
        };

    const stream = await agent.streamEvents(
      input,
      {
        configurable: { thread_id: threadId },
        version: "v3",
      },
    );

    let finalText = "";
    for await (const message of stream.messages) {
      let currentText = "";

      for await (const token of message.text) {
        currentText += token;
      }

      if (currentText.trim()) {
        finalText = currentText;
      }
    }

    if (finalText) {
      emit({
        type: "token",
        text: finalText,
        contentType: 'text/markdown',
      });
    }

    emit({
      type: "interrupt",
      waitingForUser: Boolean(stream.interrupted),
    });

    emit({ type: "done" });
  } catch (err) {
    emit({
      type: "error",
      message: err instanceof Error ? err.message : "Unknown error",
    });
  } finally {
    res.end();
  }
});

// ─── AG-UI endpoint ────────────────────────────────────────────────────

chatRouter.post("/ag-ui", requireAuth, createAgUiHandler({
  db,
  createAgent,
  credentialsService,
  chatThreads,
  eq,
  activeRuns,
}));