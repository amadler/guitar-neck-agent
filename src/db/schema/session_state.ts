import { pgTable, uuid, varchar, jsonb, timestamp, foreignKey } from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { chatThreads } from "./chat_threads.js";

export const sessionState = pgTable("session_state", {
  threadId: uuid("thread_id")
    .primaryKey()
    .references(() => chatThreads.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  domainState: jsonb("domain_state").notNull(),
  messages: jsonb("messages").notNull(),
  lessonId: varchar("lesson_id", { length: 255 }),
  waitingForUser: jsonb("waiting_for_user"),
  exerciseId: varchar("exercise_id", { length: 255 }),
  interruptIds: jsonb("interrupt_ids"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type SessionState = typeof sessionState.$inferSelect;
export type NewSessionState = typeof sessionState.$inferInsert;