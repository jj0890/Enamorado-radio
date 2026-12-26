import { describe, it, expect, vi, beforeEach } from "vitest";
import { spawn } from "child_process";
import { readFileSync, readdirSync, statSync } from "fs";
import http from "http";
import path from "path";
import type { AddressInfo } from "net";

// Every way the app can reach a station, tried against a copy that may not change one.
const doors = vi.hoisted(() => ({ sftp: [] as any[], paths: [] as string[] }));
vi.mock("ssh2-sftp-client", () => ({
  default: class {
    async connect(options: any) { doors.sftp.push(options); }
    async put(_from: string, to: string) { doors.paths.push(to); }
    async fastPut(_from: string, to: string) { doors.paths.push(to); }
    async mkdir() {} async list() { return []; } async end() {}
  },
}));
vi.mock("../server/storage", () => ({ storage: {} }));

const LIVE = "24.199.109.18";
const full = (url: string, host: string) => ({
  AZURACAST_BASE_URL: url, AZURACAST_API_KEY: "test-key", AZURACAST_STATION_ID: "1", AZURACAST_STATION_SLUG: "s",
  SFTP_HOST: host, SFTP_USER: "u", SFTP_PASS: "p",
});
const sent: { url: string; method: string }[] = [];

function environment(vars: Record<string, string>) {
  for (const name of Object.keys(process.env)) if (/^(STATION|AZURACAST|AZ_|SFTP)/.test(name)) delete process.env[name];
  Object.assign(process.env, vars);
}

beforeEach(() => {
  sent.length = 0;
  doors.sftp.length = 0;
  doors.paths.length = 0;
  environment({});
  vi.stubGlobal("fetch", async (url: any, init?: RequestInit) => {
    sent.push({ url: String(url), method: init?.method ?? "GET" });
    return new Response("[]", { status: 200 });
  });
});

/** Tries to change the station through every integration. */
async function tryEveryWrite() {
  const { azuraCastManager } = await import("../server/azuracastManager");
  const { azuracastService } = await import("../server/azuracastService");
  const { azuracastIntegration } = await import("../server/azuracastIntegration");
  const helpers = await import("../server/azuracastHelpers");
  const ops = await import("../server/azuracastOps");
  const { pushToAzuraCast } = await import("../server/lib/azuracast");
  await azuracastService.initializeWithStorage();

  const attempts: Record<string, () => Promise<unknown>> = {
    "manager upload": () => azuraCastManager.uploadEpisode(1, __filename, { title: "t", showSlug: "s" }),
    "manager rescan": () => azuraCastManager.triggerRescan(),
    "manager new playlist": () => azuraCastManager.ensurePlaylist("s", "S", true),
    "manager schedule": () => azuraCastManager.scheduleEpisode("1", new Date(), 60),
    "mix upload": () => azuracastService.uploadMixToAzuraCast("t", "a", __filename),
    "new streamer": () => azuracastService.createStreamer({ streamer_username: "x", streamer_password: "y", display_name: "z" }),
    "remove streamer": () => azuracastService.deleteStreamer(1),
    "community upload": () => azuracastIntegration.pushFileToAzuraCast(__filename, "a", "t"),
    "helper upload": () => helpers.uploadViaSftp(__filename, "x.mp3"),
    "helper media": () => helpers.addMediaToPlaylist(1, ["x.mp3"]),
    "helper schedule": () => helpers.createSchedule(1, ["mon"], "1000", "1100"),
    "disconnect DJ": () => ops.returnToAuto(),
    "skip track": () => ops.skipTrack(),
    "push file": () => pushToAzuraCast(__filename, "x.mp3"),
  };
  for (const attempt of Object.values(attempts)) await attempt().catch(() => {});
  return Object.keys(attempts).length;
}
const writes = () => sent.filter(r => r.method !== "GET" && r.method !== "HEAD");

describe("a copy that may not change the station", () => {
  it.each([
    ["with nothing configured", {}],
    ["with live details but no STATION_MODE", full(`http://${LIVE}`, LIVE)],
    ["with a mistyped mode", { STATION_MODE: "prod", ...full(`http://${LIVE}`, LIVE) }],
    ["in test mode pointed at the live station", { STATION_MODE: "test", ...full(`http://${LIVE}`, LIVE) }],
    ["in test mode with only the upload door pointed at live", { STATION_MODE: "test", ...full("http://test.station", LIVE) }],
    ["in live mode outside production", { STATION_MODE: "live", ...full(`http://${LIVE}`, LIVE) }],
  ])("changes nothing %s", async (_name, vars) => {
    environment(vars);
    expect(await tryEveryWrite()).toBeGreaterThan(10);
    expect(writes()).toEqual([]);
    expect(doors.sftp).toEqual([]);
  });

  it("keeps the simulated station in memory even when live details are configured", async () => {
    environment({ STATION_MODE: "simulated", ...full(`http://${LIVE}`, LIVE) });
    await tryEveryWrite();
    expect(sent).toEqual([]);
    expect(doors.sftp).toEqual([]);
    const { simulatedStation } = await import("../server/station/client");
    expect(simulatedStation().uploads.length).toBeGreaterThan(0);
  });

  it("does write to a configured test station, so the guard is not simply refusing everything", async () => {
    environment({ STATION_MODE: "test", ...full("http://test.station", "test.station") });
    await tryEveryWrite();
    expect(writes().length).toBeGreaterThan(5);
    expect(writes().every(r => r.url.startsWith("http://test.station/"))).toBe(true);
    expect(doors.sftp.length).toBeGreaterThan(0);
    expect(doors.sftp.every(d => d.host === "test.station")).toBe(true);
    // Every full upload path is inside the configured station's own folder
    const absolute = doors.paths.filter(p => p.startsWith("/"));
    expect(absolute.length).toBeGreaterThanOrEqual(4);
    expect(absolute.filter(p => !p.startsWith("/var/azuracast/stations/s/media/"))).toEqual([]);
  });

  it("ignores a station address and key saved in the database", async () => {
    environment({ STATION_MODE: "test" });
    const { azuracastService } = await import("../server/azuracastService");
    const saved = vi.fn().mockResolvedValue({ value: `http://${LIVE}` });
    expect(await azuracastService.initializeWithStorage({ getSettingByKey: saved } as any)).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });

  it("has no listener stream until one is configured", async () => {
    const { resolveStreamUrl } = await import("../server/streamProxy");
    expect(resolveStreamUrl()).toBe("");
  });
});

const root = path.resolve(__dirname, "..");
const sources = (dir: string): string[] => readdirSync(path.join(root, dir)).flatMap(name => {
  const file = `${dir}/${name}`;
  if (statSync(path.join(root, file)).isDirectory()) return name === "deprecated" ? [] : sources(file);
  return /\.(ts|tsx)$/.test(name) ? [file] : [];
});

describe("the code keeps one door to the station", () => {
  const files = [...sources("server"), ...sources("client/src")];
  const containing = (pattern: RegExp) => files.filter(f => pattern.test(readFileSync(path.join(root, f), "utf8")));

  it("names the live station only in the module that guards it", () => {
    expect(containing(/24\.199\.109\.18/)).toEqual(["server/station/config.ts"]);
  });
  it("has no station name or number written into it", () => {
    expect(containing(/enamorado_radio|stations\/[A-Za-z0-9_-]+\//)).toEqual([]);
  });
  it("reads station settings only there", () => {
    expect(containing(/process\.env\.(STATION_|AZURACAST_|AZ_SFTP|AZ_STREAM|AZ_STATION|SFTP_)/)).toEqual([]);
  });
  it("opens SFTP only there", () => {
    expect(containing(/from ['"]ssh2-sftp-client['"]/).filter(f => !/^server\/(azuracastManager|azuracastService)\.ts$/.test(f)))
      .toEqual(["server/station/client.ts"]);
    expect(containing(/new (Sftp)?Client\(|new SftpClient\(/)).toEqual(["server/station/client.ts"]);
  });
});

describe("the test run stays offline behind a proxy", () => {
  it("never hands a request to the proxy", async () => {
    const asked: string[] = [];
    const proxy = http.createServer((q, r) => { asked.push(`${q.method} ${q.url}`); r.end("from proxy"); });
    proxy.on("connect", (q, socket) => { asked.push(`CONNECT ${q.url}`); socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"); });
    await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
    const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const env = { ...process.env, NODE_USE_ENV_PROXY: "1", HTTP_PROXY: address, HTTPS_PROXY: address, http_proxy: address, https_proxy: address };
    for (const name of Object.keys(env)) if (name.startsWith("VITEST")) delete env[name as keyof typeof env];

    const run = spawn(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/noNetwork.test.ts"], { cwd: root, env });
    let output = "";
    run.stdout.on("data", d => (output += d));
    run.stderr.on("data", d => (output += d));
    const code = await new Promise(resolve => run.on("close", resolve));
    proxy.close();

    expect(asked).toEqual([]);
    expect(code, output).toBe(0);
  }, 60_000);
});
