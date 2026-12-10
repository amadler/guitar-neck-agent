import { HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { EventType } from "@ag-ui/core";
import { EventEncoder } from "@ag-ui/encoder";
import { v4 as uuid } from "uuid";
import type { Request, Response } from "express";
import type { DeepAgent } from "deepagents";
import type { DomainCommand, DomainState, ChatRequestBody } from "../types/contract.js";
import type { AgentRunContext } from "../agent.js";

// ─── Types ─────────────────────────────────────────────────────────────

export interface AgUiHandlerDeps {
  db: {
    select: (fields: Record<string, unknown>) => {
      from: (table: unknown) => {
        where: (condition: unknown) => {
          limit: (n: number) => Promise<unknown[]>;
        };
      };
    };
    insert: (table: unknown) => {
      values: (data: Record<string, unknown>) => Promise<void>;
    };
  };
  createAgent: (
    ctx: AgentRunContext,
    lessonMode: boolean,
    config: { apiKey: string; model: string; interactionDensity: string },
  ) => Promise<DeepAgent<any>>;
  credentialsService: {
    getDecryptedKey: (userId: string) => Promise<string | null>;
  };
  chatThreads: Record<string, unknown>;
  eq: (...args: unknown[]) => unknown;
  activeRuns: Map<string, AbortController>;
}

// ─── Default domain state ──────────────────────────────────────────────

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

// ─── Handler factory ───────────────────────────────────────────────────

export function createAgUiHandler(deps: AgUiHandlerDeps) {
  const { db, createAgent, credentialsService, chatThreads, eq, activeRuns } = deps;

  return async (req: Request, res: Response): Promise<void> => {
    const {
      type,
      threadId,
      text,
      domainState,
      lessonMode,
      lessonId,
    } = req.body as ChatRequestBody;

    const userId = req.session?.userId;
    if (!userId) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }

    // ── Validate threadId — must belong to this user ──────────────────
    try {
      if (threadId) {
        const [thread] = await db
          .select({ id: chatThreads.id, userId: chatThreads.userId })
          .from(chatThreads)
          .where(eq(chatThreads.id, threadId))
          .limit(1) as any[];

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

    // ── Thread lock: prevent parallel runs ────────────────────────────
    if (threadId && activeRuns.has(threadId)) {
      res.status(409).json({ error: "A run is already in progress for this thread" });
      return;
    }

    // ── Resolve API key ───────────────────────────────────────────────
    const userApiKey = await credentialsService.getDecryptedKey(userId);
    const apiKey = userApiKey ?? process.env.OPENROUTER_API_KEY;

    if (!apiKey) {
      res.status(400).json({ error: "No API key configured. Please add your OpenRouter key in settings." });
      return;
    }

    // ── SSE setup ────────────────────────────────────────────────────
    const runId = uuid();
    const encoder = new EventEncoder();

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    // ── AbortController for cancellation ──────────────────────────────
    const abortController = new AbortController();

    if (threadId) {
      activeRuns.set(threadId, abortController);
    }

    // Handle client disconnect
    req.on("close", () => {
      abortController.abort();
    });

    // Helper: write an AG-UI event as SSE
    const emit = (event: Record<string, unknown>) => {
      const sseData = encoder.encodeSSE(event as any);
      res.write(sseData);
    };

    const resolvedDomainState = domainState ?? DEFAULT_DOMAIN_STATE;

    try {
      // ── RUN_STARTED ─────────────────────────────────────────────────
      emit({
        type: EventType.RUN_STARTED,
        threadId,
        runId,
      });

      // ── Agent setup ─────────────────────────────────────────────────
      let commandSequence = 0;

      const executeCommand = async (command: DomainCommand) => {
        commandSequence++;
        emit({
          type: EventType.CUSTOM,
          name: "guitar-neck.domain-command.v1",
          value: {
            commandId: `${runId}.${commandSequence}`,
            command,
          },
        });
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
          signal: abortController.signal,
        },
      );

      // ── Stream tokens as TEXT_MESSAGE_CONTENT ───────────────────────
      const messageId = uuid();
      emit({
        type: EventType.TEXT_MESSAGE_START,
        messageId,
        role: "assistant",
      });

      let finalText = "";
      for await (const message of stream.messages) {
        let currentText = "";

        for await (const token of message.text) {
          currentText += token;
          emit({
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId,
            delta: token,
          });
        }

        if (currentText.trim()) {
          finalText = currentText;
        }
      }

      emit({
        type: EventType.TEXT_MESSAGE_END,
        messageId,
      });

      // ── RUN_FINISHED ────────────────────────────────────────────────
      if (stream.interrupted) {
        emit({
          type: EventType.RUN_FINISHED,
          threadId,
          runId,
          outcome: {
            type: "interrupt",
            interrupts: [],
          },
        });
      } else {
        emit({
          type: EventType.RUN_FINISHED,
          threadId,
          runId,
          outcome: {
            type: "success",
          },
        });
      }
    } catch (err) {
      if (abortController.signal.aborted) {
        // Client disconnected — not an application error
        return;
      }

      emit({
        type: EventType.RUN_ERROR,
        message: err instanceof Error ? err.message : "Unknown error",
        code: "STREAM_ERROR",
      });
    } finally {
      if (threadId) {
        activeRuns.delete(threadId);
      }
      res.end();
    }
  };
}