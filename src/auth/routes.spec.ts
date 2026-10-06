import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import { authRouter } from "./routes.js";
import { sessionMiddleware } from "./middleware.js";
import { db } from "../db/client.js";
import { users } from "../db/schema/users.js";
import { eq } from "drizzle-orm";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use(sessionMiddleware);
  app.use("/api/auth", authRouter);
  return app;
}

// Skip DB-dependent tests in CI (no PostgreSQL available)
const runDbTests = !process.env.CI;
const describeDb = runDbTests ? describe : describe.skip;

describeDb("Auth routes", () => {
  let app: express.Express;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    // Clean up test data before each test
    await db.delete(users).where(eq(users.email, "test@example.com")).catch(() => {});
  });

  afterAll(async () => {
    // Final cleanup
    await db.delete(users).where(eq(users.email, "test@example.com")).catch(() => {});
  });

  describe("Case-insensitive email", () => {
    it("should register with uppercase email and store as lowercase", async () => {
      const res = await request(app)
        .post("/api/auth/register")
        .send({ email: "Test@Example.com", password: "Password123!" });

      expect(res.status).toBe(201);
      expect(res.body.user.email).toBe("test@example.com");
    });

    it("should login with different case email", async () => {
      // First register
      await request(app)
        .post("/api/auth/register")
        .send({ email: "test@example.com", password: "Password123!" });

      // Login with different case
      const res = await request(app)
        .post("/api/auth/login")
        .send({ email: "TEST@EXAMPLE.COM", password: "Password123!" });

      expect(res.status).toBe(200);
    });

    it("should reject duplicate registration with different case", async () => {
      // First register
      await request(app)
        .post("/api/auth/register")
        .send({ email: "test@example.com", password: "Password123!" });

      // Try to register with different case
      const res = await request(app)
        .post("/api/auth/register")
        .send({ email: "Test@Example.com", password: "Password123!" });

      expect(res.status).toBe(409);
    });
  });

  describe("Change password (PUT /api/auth/password)", () => {
    it("should return 401 without authentication", async () => {
      const res = await request(app)
        .put("/api/auth/password")
        .send({ currentPassword: "Password123!", newPassword: "NewPassword123!" });

      expect(res.status).toBe(401);
    });

    it("should return 400 without currentPassword", async () => {
      const agent = request.agent(app);

      // Register first to get a session
      await agent
        .post("/api/auth/register")
        .send({ email: "test@example.com", password: "Password123!" });

      const res = await agent
        .put("/api/auth/password")
        .send({ newPassword: "NewPassword123!" });

      expect(res.status).toBe(400);
    });

    it("should return 400 without newPassword", async () => {
      const agent = request.agent(app);

      // Register first to get a session
      await agent
        .post("/api/auth/register")
        .send({ email: "test@example.com", password: "Password123!" });

      const res = await agent
        .put("/api/auth/password")
        .send({ currentPassword: "Password123!" });

      expect(res.status).toBe(400);
    });

    it("should return 401 with wrong currentPassword", async () => {
      const agent = request.agent(app);

      // Register first to get a session
      await agent
        .post("/api/auth/register")
        .send({ email: "test@example.com", password: "Password123!" });

      const res = await agent
        .put("/api/auth/password")
        .send({ currentPassword: "WrongPassword!", newPassword: "NewPassword123!" });

      expect(res.status).toBe(401);
    });
  });

  describe("Forgot-password (POST /api/auth/forgot-password)", () => {
    it("should return 400 without email", async () => {
      const res = await request(app)
        .post("/api/auth/forgot-password")
        .send({});

      expect(res.status).toBe(400);
    });

    it("should return 200 for non-existent email (no info leak)", async () => {
      const res = await request(app)
        .post("/api/auth/forgot-password")
        .send({ email: "nonexistent@example.com" });

      expect(res.status).toBe(200);
    });

    it("should return 200 for existing email", async () => {
      // First register a user
      await request(app)
        .post("/api/auth/register")
        .send({ email: "test@example.com", password: "Password123!" });

      const res = await request(app)
        .post("/api/auth/forgot-password")
        .send({ email: "test@example.com" });

      expect(res.status).toBe(200);
    });
  });

  describe("Reset-password (POST /api/auth/reset-password)", () => {
    it("should return 400 without token", async () => {
      const res = await request(app)
        .post("/api/auth/reset-password")
        .send({ newPassword: "NewPassword123!" });

      expect(res.status).toBe(400);
    });

    it("should return 400 without newPassword", async () => {
      const res = await request(app)
        .post("/api/auth/reset-password")
        .send({ token: "some-token" });

      expect(res.status).toBe(400);
    });

    it("should return 400 with invalid token", async () => {
      const res = await request(app)
        .post("/api/auth/reset-password")
        .send({ token: "non-existent-token", newPassword: "NewPassword123!" });

      expect(res.status).toBe(400);
    });
  });
});