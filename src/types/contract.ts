/**
 * Transport-specific types for guitar-neck-agent.
 *
 * Domain types (DomainCommand, DomainState, etc.) are now in @guitar-neck/contract.
 * This file only contains types specific to the HTTP transport layer.
 */
import type { DomainCommand, DomainState } from '@guitar-neck/contract';

export interface ChatRequestBody {
  type: "message" | "resume";
  threadId: string;
  text: string;
  domainState?: DomainState;
  lessonMode: boolean;
  lessonId?: string;
}

export type ChatResponseEvent =
  | { type: "token"; text: string; contentType?: 'text/markdown' | 'text/plain' }
  | { type: "domain-command"; command: DomainCommand }
  | { type: "interrupt"; waitingForUser: boolean }
  | { type: "error"; message: string }
  | { type: "done" };

export type { DomainCommand, DomainState };