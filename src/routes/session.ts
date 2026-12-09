import { Router } from "express";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { sessionState } from "../db/schema/session_state.js";
import { chatThreads } from "../db/schema/chat_threads.js";
import { eq, and, desc, isNull } from "drizzle-orm";

export const sessionRouter = Router();

// GET /api/chat/threads/free-chat — znajdź ostatni Free Chat thread (lessonId IS NULL)
// Must be defined BEFORE the /:id route to avoid "free-chat" being parsed as :id
sessionRouter.get("/threads/free-chat", requireAuth, async (req, res) => {
  const userId = req.session.userId!;

  try {
    const [thread] = await db
      .select({ id: chatThreads.id })
      .from(chatThreads)
      .where(and(
        eq(chatThreads.userId, userId),
        isNull(chatThreads.lessonId),
      ))
      .orderBy(desc(chatThreads.createdAt))
      .limit(1);

    if (!thread) {
      res.status(404).json({ error: "No Free Chat thread found" });
      return;
    }

    res.json({ threadId: thread.id });
  } catch (err) {
    res.status(503).json({
      error: "Database unavailable",
      message: err instanceof Error ? err.message : "Unknown error",
    });
  }
});

// GET /api/chat/threads/by-lesson/:lessonId — znajdź ostatni wątek dla lekcji
sessionRouter.get("/threads/by-lesson/:lessonId", requireAuth, async (req, res) => {
  const userId = req.session.userId!;
  const lessonId = req.params.lessonId;

  try {
    const [thread] = await db
      .select({ id: chatThreads.id })
      .from(chatThreads)
      .where(and(
        eq(chatThreads.userId, userId),
        eq(chatThreads.lessonId, lessonId),
      ))
      .orderBy(desc(chatThreads.createdAt))
      .limit(1);

    if (!thread) {
      res.status(404).json({ error: "No thread found for this lesson" });
      return;
    }

    res.json({ threadId: thread.id });
  } catch (err) {
    res.status(503).json({
      error: "Database unavailable",
      message: err instanceof Error ? err.message : "Unknown error",
    });
  }
});

// GET /api/chat/threads/:id/state — odczytaj zapisany stan
sessionRouter.get("/threads/:id/state", requireAuth, async (req, res) => {
  const userId = req.session.userId!;
  const threadId = req.params.id;

  try {
    const [row] = await db
      .select()
      .from(sessionState)
      .where(eq(sessionState.threadId, threadId))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "No saved state for this thread" });
      return;
    }

    if (row.userId !== userId) {
      res.status(403).json({ error: "Thread does not belong to this user" });
      return;
    }

    res.json({
      domainState: row.domainState,
      messages: row.messages,
      lessonId: row.lessonId,
      waitingForUser: row.waitingForUser,
      exerciseId: row.exerciseId,
    });
  } catch (err) {
    res.status(503).json({
      error: "Database unavailable",
      message: err instanceof Error ? err.message : "Unknown error",
    });
  }
});

// PUT /api/chat/threads/:id/state — zapisz snapshot stanu
sessionRouter.put("/threads/:id/state", requireAuth, async (req, res) => {
  const userId = req.session.userId!;
  const threadId = req.params.id;
  const { domainState, messages, lessonId, waitingForUser, exerciseId } = req.body;

  if (!domainState || !messages) {
    res.status(400).json({ error: "domainState and messages are required" });
    return;
  }

  try {
    // Verify ownership — check session_state first, then chat_threads for first write
    const [existing] = await db
      .select({ userId: sessionState.userId })
      .from(sessionState)
      .where(eq(sessionState.threadId, threadId))
      .limit(1);

    if (existing) {
      if (existing.userId !== userId) {
        res.status(403).json({ error: "Thread does not belong to this user" });
        return;
      }
    } else {
      // First write — check thread ownership from chat_threads
      const [thread] = await db
        .select({ userId: chatThreads.userId })
        .from(chatThreads)
        .where(eq(chatThreads.id, threadId))
        .limit(1);

      if (!thread) {
        res.status(404).json({ error: "Thread not found" });
        return;
      }

      if (thread.userId !== userId) {
        res.status(403).json({ error: "Thread does not belong to this user" });
        return;
      }
    }

    await db
      .insert(sessionState)
      .values({
        threadId,
        userId,
        domainState,
        messages,
        lessonId,
        waitingForUser,
        exerciseId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: sessionState.threadId,
        set: {
          domainState,
          messages,
          lessonId,
          waitingForUser,
          exerciseId,
          updatedAt: new Date(),
        },
      });

    res.json({ success: true });
  } catch (err) {
    res.status(503).json({
      error: "Database unavailable",
      message: err instanceof Error ? err.message : "Unknown error",
    });
  }
});

// DELETE /api/chat/threads/:id/state — usuń zapisany stan
sessionRouter.delete("/threads/:id/state", requireAuth, async (req, res) => {
  const userId = req.session.userId!;
  const threadId = req.params.id;

  try {
    const [existing] = await db
      .select({ userId: sessionState.userId })
      .from(sessionState)
      .where(eq(sessionState.threadId, threadId))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "No saved state for this thread" });
      return;
    }

    if (existing.userId !== userId) {
      res.status(403).json({ error: "Thread does not belong to this user" });
      return;
    }

    await db
      .delete(sessionState)
      .where(eq(sessionState.threadId, threadId));

    res.json({ success: true });
  } catch (err) {
    res.status(503).json({
      error: "Database unavailable",
      message: err instanceof Error ? err.message : "Unknown error",
    });
  }
});