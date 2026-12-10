import { HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { createAgent as realCreateAgent, type AgentRunContext } from "../agent.js";
import { chatThreads } from "../db/schema/chat_threads.js";
import { eq } from "drizzle-orm";
import type { DomainCommand, DomainState } from "../types/contract.js";

// ─── Types ─────────────────────────────────────────────────────────────

export interface ThreadResult {
  ok: true;
  isOwner: boolean;
  threadExists: boolean;
}

export interface ThreadError {
  ok: false;
  status: number;
  error: string;
}

export type ThreadCheck = ThreadResult | ThreadError;

export interface RunConfig {
  apiKey: string;
  model: string;
  interactionDensity: string;
  signal?: AbortSignal;
}

export interface RunInput {
  type: "message" | "resume";
  text: string;
  lessonMode: boolean;
  domainState: DomainState;
  threadId?: string;
  signal?: AbortSignal;
}

export interface RunOutput {
  messages: AsyncIterable<{ text: AsyncIterable<string> }>;
  interrupted: boolean;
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

// ─── Database interface for DI ─────────────────────────────────────────

export interface DbOps {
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
}

// ─── Chat Service ──────────────────────────────────────────────────────

export class ChatService {
  readonly activeRuns = new Map<string, AbortController>();

  /** Overridable for testing */
  createAgent: typeof realCreateAgent = realCreateAgent;

  /** Must be set before use — typed as any to accept Drizzle's complex types */
  db: any;

  /** Overridable for testing — defaults to real implementation */
  credentialsService!: { getDecryptedKey: (userId: string) => Promise<string | null> };

  constructor() {
    // Lazy import to avoid triggering DB connection at module load time
    this.credentialsService = new Proxy({} as any, {
      get: (_target, prop) => {
        if (prop === 'getDecryptedKey') {
          return async (userId: string) => {
            const mod = await import("../credentials/service.js");
            return mod.credentialsService.getDecryptedKey(userId);
          };
        }
        return undefined;
      },
    });
  }

  /**
   * Validate thread ownership and create thread if it doesn't exist.
   */
  async findOrCreateThread(
    threadId: string | undefined,
    userId: string,
    lessonId?: string,
  ): Promise<ThreadCheck> {
    if (!threadId) {
      return { ok: true, isOwner: true, threadExists: false };
    }

    try {
      const [thread] = await this.db
        .select({ id: chatThreads.id, userId: chatThreads.userId })
        .from(chatThreads)
        .where(eq(chatThreads.id, threadId))
        .limit(1) as any[];

      if (thread) {
        if (thread.userId !== userId) {
          return { ok: false, status: 403, error: "Thread does not belong to this user" };
        }
        return { ok: true, isOwner: true, threadExists: true };
      }

      await this.db.insert(chatThreads).values({
        id: threadId,
        userId,
        lessonId: lessonId ?? null,
      });
      return { ok: true, isOwner: true, threadExists: false };
    } catch (err) {
      return {
        ok: false,
        status: 503,
        error: err instanceof Error ? err.message : "Database unavailable",
      };
    }
  }

  /**
   * Atomically check and acquire thread lock.
   */
  tryAcquireLock(threadId: string | undefined): AbortController | null {
    if (!threadId) return new AbortController();
    if (this.activeRuns.has(threadId)) return null;
    const ac = new AbortController();
    this.activeRuns.set(threadId, ac);
    return ac;
  }

  releaseLock(threadId: string | undefined): void {
    if (threadId) this.activeRuns.delete(threadId);
  }

  async resolveApiKey(userId: string): Promise<string | null> {
    const userKey = await this.credentialsService.getDecryptedKey(userId);
    return userKey ?? process.env.OPENROUTER_API_KEY ?? null;
  }

  async runChat(input: RunInput, config: RunConfig): Promise<RunOutput> {
    const resolvedDomainState = input.domainState ?? DEFAULT_DOMAIN_STATE;

    let commandQueue: Promise<void> = Promise.resolve();
    const executeCommand = async (command: DomainCommand) => {
      await (commandQueue = commandQueue.then(() => {}));
    };

    const ctx: AgentRunContext = {
      domainState: resolvedDomainState,
      executeCommand,
    };

    const agent = await this.createAgent(ctx, input.lessonMode, {
      apiKey: config.apiKey,
      model: config.model,
      interactionDensity: config.interactionDensity,
    });

    const agentInput =
      input.type === "resume"
        ? new Command({ resume: input.text })
        : { messages: [new HumanMessage(input.text)] };

    const stream = await agent.streamEvents(agentInput, {
      configurable: { thread_id: input.threadId },
      version: "v3",
      signal: config.signal,
    });

    return { messages: stream.messages, interrupted: stream.interrupted };
  }
}

export const chatService = new ChatService();
