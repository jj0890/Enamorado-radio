import { describe, it, expect, vi, afterEach } from "vitest";
import express from "express";
import http from "http";
import type { AddressInfo } from "net";

// Sign-in is covered by the authorization tests; this is about what the actions do
vi.mock("../server/adminAuth", () => ({ requireAdmin: (_q: unknown, _s: unknown, next: () => void) => next() }));
vi.mock("../server/roleAuth", () => ({ requireRole: () => (_q: unknown, _s: unknown, next: () => void) => next() }));

async function serve(register: (app: express.Express) => void) {
  const app = express();
  app.use(express.json());
  register(app);
  const server = http.createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    send: async (method: string, path: string) => {
      const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : "{}" });
      return { status: res.status, body: await res.json() };
    },
    close: () => new Promise(r => server.close(r)),
  };
}

afterEach(() => { delete process.env.STATION_MODE; vi.resetModules(); });

describe("actions that did not do what they said", () => {
  it("refuse without reporting success or contacting the station", async () => {
    process.env.STATION_MODE = "simulated";
    const { registerUnavailableActions } = await import("../server/unavailableActions");
    const { simulatedStation } = await import("../server/station/client");
    const app = await serve(registerUnavailableActions);

    for (const [method, path, status] of [
      ["GET", "/api/admin/backups", 410], ["POST", "/api/admin/backups", 410],
      ["POST", "/api/admin/backups/backup-1/restore", 410], ["DELETE", "/api/admin/backups/backup-1", 410],
      ["POST", "/api/admin/danger/clear-pending-mixes", 410], ["POST", "/api/admin/danger/reset-approvals", 410],
      ["POST", "/api/admin/danger/clear-all-mixes", 410], ["POST", "/api/admin/danger/clear-sessions", 410],
      ["POST", "/api/admin/danger/emergency-reset", 410], ["POST", "/api/admin/route-to-azuracast", 501],
      ["POST", "/api/mix/publish", 501], ["POST", "/api/mix/schedule", 501],
    ] as const) {
      const answer = await app.send(method, path);
      expect(answer.status, `${method} ${path}`).toBe(status);
      expect(answer.body.success).toBeUndefined();
      expect(answer.body.error).toBeTruthy();
    }
    expect(simulatedStation().calls).toEqual([]);
    expect(simulatedStation().uploads).toEqual([]);
    await app.close();
  });
});

describe("the station's playlist list", () => {
  async function playlistRoute() {
    const { registerStationPlaylists } = await import("../server/station/playlists");
    return serve(registerStationPlaylists);
  }

  it("shows what is on the station", async () => {
    process.env.STATION_MODE = "simulated";
    const { stationJson } = await import("../server/station/client");
    await stationJson("/api/station/simulated/playlists", "POST", { name: "Southside Sundays" });
    const app = await playlistRoute();
    const answer = await app.send("GET", "/api/azuracast/playlists");
    expect(answer.status).toBe(200);
    expect(answer.body.map((p: { name: string }) => p.name)).toEqual(["Southside Sundays"]);
    await app.close();
  });

  it("says the station is off instead of failing", async () => {
    const app = await playlistRoute();
    const answer = await app.send("GET", "/api/azuracast/playlists");
    expect(answer.status).toBe(503);
    expect(answer.body.error).toBeTruthy();
    await app.close();
  });
});
