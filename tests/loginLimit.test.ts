import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import http from "http";
import express from "express";
import type { AddressInfo } from "net";
import { limitAttempts, resetAttemptCounts, PER_ACCOUNT, PER_ADDRESS, WINDOW_MS } from "../server/loginLimit";

let server: http.Server;
let base = "";

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", 1);
  app.post("/login", limitAttempts("t", req => req.body?.username), (req, res) =>
    res.status(req.body.password === "right" ? 200 : 401).json({}));
  server = http.createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise(r => server.close(r)); });
beforeEach(() => { resetAttemptCounts(); vi.useRealTimers(); });

const attempt = (username: string, password = "wrong", address = "10.0.0.1") =>
  fetch(`${base}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": address },
    body: JSON.stringify({ username, password }),
  });
const fail = async (times: number, username: string) => {
  for (let i = 0; i < times; i++) expect((await attempt(username)).status).toBe(401);
};

describe("sign-in limits", () => {
  it("stops guessing at one account, even with the right password, and says for how long", async () => {
    await fail(PER_ACCOUNT, "ana");
    const blocked = await attempt("ANA ", "right");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    // Other accounts, and the same account from somewhere else, are unaffected
    expect((await attempt("ben", "right")).status).toBe(200);
    expect((await attempt("ana", "right", "10.0.0.2")).status).toBe(200);
  });

  it("forgets mistakes after a successful sign-in", async () => {
    await fail(PER_ACCOUNT - 1, "ana");
    expect((await attempt("ana", "right")).status).toBe(200);
    await fail(PER_ACCOUNT - 1, "ana");
  });

  it("stops one address from working through many accounts", async () => {
    for (let i = 0; i < PER_ADDRESS; i++) await attempt(`user${i}`);
    expect((await attempt("someone-new")).status).toBe(429);
  });

  it("counts a burst of parallel guesses", async () => {
    const results = await Promise.all(Array.from({ length: PER_ACCOUNT * 3 }, () => attempt("ana")));
    expect(results.filter(r => r.status === 401)).toHaveLength(PER_ACCOUNT);
  });

  it("opens again when the window has passed", async () => {
    await fail(PER_ACCOUNT, "ana");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + WINDOW_MS + 1000);
    expect((await attempt("ana", "right")).status).toBe(200);
  });
});
