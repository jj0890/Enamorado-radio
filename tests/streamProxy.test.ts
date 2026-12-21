import { describe, it, expect, afterEach } from "vitest";
import http from "http";
import express from "express";
import type { AddressInfo } from "net";
import { streamProxyHandler } from "../server/streamProxy";

const servers: http.Server[] = [];
const listen = (s: http.Server) =>
  new Promise<number>(r => s.listen(0, "127.0.0.1", () => { servers.push(s); r((s.address() as AddressInfo).port); }));
afterEach(async () => {
  await Promise.all(servers.splice(0).map(s => new Promise(r => { s.closeAllConnections?.(); s.close(r); })));
});

async function proxyFor(upstreamUrl: () => string) {
  const app = express();
  app.get("/stream.mp3", streamProxyHandler(upstreamUrl));
  return listen(http.createServer(app));
}

describe("stream proxy", () => {
  it("relays audio from a healthy upstream", async () => {
    const up = http.createServer((_q, r) => { r.writeHead(200, { "Content-Type": "audio/mpeg" }); r.end("AUDIO-BYTES"); });
    const upPort = await listen(up);
    const port = await proxyFor(() => `http://127.0.0.1:${upPort}/radio.mp3`);
    const res = await fetch(`http://127.0.0.1:${port}/stream.mp3`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(await res.text()).toBe("AUDIO-BYTES");
  });

  it("returns 502 when upstream answers with an error status", async () => {
    const up = http.createServer((_q, r) => { r.writeHead(503); r.end("down"); });
    const upPort = await listen(up);
    const port = await proxyFor(() => `http://127.0.0.1:${upPort}/radio.mp3`);
    const res = await fetch(`http://127.0.0.1:${port}/stream.mp3`);
    expect(res.status).toBe(502);
    expect((await res.json()).upstreamStatus).toBe(503);
  });

  it("returns 502 when upstream is unreachable", async () => {
    const port = await proxyFor(() => "http://127.0.0.1:1/radio.mp3");
    const res = await fetch(`http://127.0.0.1:${port}/stream.mp3`);
    expect(res.status).toBe(502);
  });

  it("closes the upstream connection when the listener disconnects", async () => {
    let upstreamClosed!: () => void;
    const closed = new Promise<void>(r => (upstreamClosed = r));
    const up = http.createServer((q, r) => {
      r.writeHead(200, { "Content-Type": "audio/mpeg" });
      const t = setInterval(() => r.write("x"), 20);
      q.on("close", () => { clearInterval(t); upstreamClosed(); });
    });
    const upPort = await listen(up);
    const port = await proxyFor(() => `http://127.0.0.1:${upPort}/radio.mp3`);
    const ctl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/stream.mp3`, { signal: ctl.signal });
    await res.body!.getReader().read();
    ctl.abort();
    await expect(Promise.race([closed, new Promise((_r, rej) => setTimeout(() => rej(new Error("upstream not closed")), 3000))])).resolves.toBeUndefined();
  });
});
