import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import { sessionRouter } from "./session.js";
import { sessionMiddleware } from "../auth/middleware.js";
import { authRouter } from "../auth/routes.js";
import { db } from "../db/client.js";
import { users } from "../db/schema/users.js";
import { chatThreads } from "../db/schema/chat_threads.js";
import { sessionState } from "../db/schema/session_state.js";
import { eq } from "drizzle-orm";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(sessionMiddleware);
  app.use("/api/auth", authRouter);
  app.use("/api/chat", sessionRouter);
  return app;
}

// Skip DB-dependent tests in CI (no PostgreSQL available)
const runDbTests = !process.env.CI;
const describeDb = runDbTests ? describe : describe.skip;

describeDb("Session state isolation", () => {
  let app: express.Express;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    // Clean up all test data
    await db.delete(sessionState).catch(() => {});
    await db.delete(chatThreads).catch(() => {});
    await db.delete(users).where(eq(users.email, "alice@test.com")).catch(() => {});
    await db.delete(users).where(eq(users.email, "bob@test.com")).catch(() => {});
  });

  afterAll(async () => {
    await db.delete(sessionState).catch(() => {});
    await db.delete(chatThreads).catch(() => {});
    await db.delete(users).where(eq(users.email, "alice@test.com")).catch(() => {});
    await db.delete(users).where(eq(users.email, "bob@test.com")).catch(() => {});
  });

  it("PUT: should allow saving own state (first write)", async () => {
    const agent = request.agent(app);

    // Register user
    const regRes = await agent
      .post("/api/auth/register")
      .send({ email: "alice@test.com", password: "Password123!" });
    expect(regRes.status).toBe(201);

    const userId: string = regRes.body.user.id;

    // Create a thread owned by this user
    const threadId = crypto.randomUUID();
    await db.insert(chatThreads).values({ id: threadId, userId });

    // Save state
    const res = await agent
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "scale" }, messages: [{ role: "user", content: "hello" }] });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it("PUT: should allow updating own state", async () => {
    const agent = request.agent(app);

    const regRes = await agent
      .post("/api/auth/register")
      .send({ email: "alice@test.com", password: "Password123!" });
    expect(regRes.status).toBe(201);

    const userId: string = regRes.body.user.id;
    const threadId = crypto.randomUUID();
    await db.insert(chatThreads).values({ id: threadId, userId });

    // First save
    await agent
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "scale" }, messages: [] });

    // Update
    const res = await agent
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "chord" }, messages: [{ role: "user", content: "updated" }] });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it("PUT: should reject saving state for another user's thread (isolation)", async () => {
    const alice = request.agent(app);
    const bob = request.agent(app);

    // Register Alice
    const aliceReg = await alice
      .post("/api/auth/register")
      .send({ email: "alice@test.com", password: "Password123!" });
    expect(aliceReg.status).toBe(201);
    const aliceId: string = aliceReg.body.user.id;

    // Register Bob
    const bobReg = await bob
      .post("/api/auth/register")
      .send({ email: "bob@test.com", password: "Password123!" });
    expect(bobReg.status).toBe(201);

    // Create a thread owned by Alice
    const threadId = crypto.randomUUID();
    await db.insert(chatThreads).values({ id: threadId, userId: aliceId });

    // Alice saves state — should work
    const alicePut = await alice
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "scale" }, messages: [{ role: "ai", content: "lesson" }] });
    expect(alicePut.status).toBe(200);

    // Bob tries to save state for Alice's thread — should be rejected
    const bobPut = await bob
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "chord" }, messages: [{ role: "ai", content: "hacked" }] });
    expect(bobPut.status).toBe(403);
    expect(bobPut.body.error).toBe("Thread does not belong to this user");
  });

  it("PUT: should reject first write for another user's thread (isolation)", async () => {
    const alice = request.agent(app);
    const bob = request.agent(app);

    // Register Alice
    const aliceReg = await alice
      .post("/api/auth/register")
      .send({ email: "alice@test.com", password: "Password123!" });
    expect(aliceReg.status).toBe(201);
    const aliceId: string = aliceReg.body.user.id;

    // Register Bob
    const bobReg = await bob
      .post("/api/auth/register")
      .send({ email: "bob@test.com", password: "Password123!" });
    expect(bobReg.status).toBe(201);

    // Create a thread owned by Alice (no session_state yet)
    const threadId = crypto.randomUUID();
    await db.insert(chatThreads).values({ id: threadId, userId: aliceId });

    // Bob tries to save state for Alice's thread — should be rejected
    const bobPut = await bob
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "chord" }, messages: [{ role: "ai", content: "hacked" }] });
    expect(bobPut.status).toBe(403);
    expect(bobPut.body.error).toBe("Thread does not belong to this user");
  });

  it("DELETE: should allow deleting own state", async () => {
    const agent = request.agent(app);

    const regRes = await agent
      .post("/api/auth/register")
      .send({ email: "alice@test.com", password: "Password123!" });
    expect(regRes.status).toBe(201);

    const userId: string = regRes.body.user.id;
    const threadId = crypto.randomUUID();
    await db.insert(chatThreads).values({ id: threadId, userId });

    // Save state first
    await agent
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "scale" }, messages: [] });

    // Delete own state
    const res = await agent.delete(`/api/chat/threads/${threadId}/state`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    // Verify it's gone
    const getRes = await agent.get(`/api/chat/threads/${threadId}/state`);
    expect(getRes.status).toBe(404);
  });

  it("DELETE: should reject deleting another user's state (isolation)", async () => {
    const alice = request.agent(app);
    const bob = request.agent(app);

    // Register Alice
    const aliceReg = await alice
      .post("/api/auth/register")
      .send({ email: "alice@test.com", password: "Password123!" });
    expect(aliceReg.status).toBe(201);
    const aliceId: string = aliceReg.body.user.id;

    // Register Bob
    const bobReg = await bob
      .post("/api/auth/register")
      .send({ email: "bob@test.com", password: "Password123!" });
    expect(bobReg.status).toBe(201);

    // Create a thread owned by Alice and save state
    const threadId = crypto.randomUUID();
    await db.insert(chatThreads).values({ id: threadId, userId: aliceId });

    await alice
      .put(`/api/chat/threads/${threadId}/state`)
      .send({ domainState: { mode: "scale" }, messages: [] });

    // Bob tries to delete Alice's state — should be rejected
    const bobDel = await bob.delete(`/api/chat/threads/${threadId}/state`);
    expect(bobDel.status).toBe(403);
    expect(bobDel.body.error).toBe("Thread does not belong to this user");

    // Alice's state should still be intact
    const aliceGet = await alice.get(`/api/chat/threads/${threadId}/state`);
    expect(aliceGet.status).toBe(200);
    expect(aliceGet.body.domainState.mode).toBe("scale");
  });

  it("DELETE: should return 404 for non-existent state", async () => {
    const agent = request.agent(app);

    const regRes = await agent
      .post("/api/auth/register")
      .send({ email: "alice@test.com", password: "Password123!" });
    expect(regRes.status).toBe(201);

    const userId: string = regRes.body.user.id;
    const threadId = crypto.randomUUID();
    await db.insert(chatThreads).values({ id: threadId, userId });

    // Delete non-existent state
    const res = await agent.delete(`/api/chat/threads/${threadId}/state`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("No saved state for this thread");
  });
});