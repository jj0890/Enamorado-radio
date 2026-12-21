import http from "http";
import https from "https";
import { pipeline } from "stream";
import type { Request, Response } from "express";

const DEFAULT_STREAM_URL = "http://24.199.109.18/radio/8000/radio.mp3";
const STALL_TIMEOUT_MS = 15_000;

export function resolveStreamUrl(): string {
  return process.env.AZ_STREAM_URL || DEFAULT_STREAM_URL;
}

let activeListeners = 0;
export const getActiveListeners = () => activeListeners;

/**
 * Single HTTPS-safe proxy for the AzuraCast MP3 stream.
 * - non-200 upstream and connection failures return 502 before any audio is sent
 * - a stalled upstream (no bytes for 15s) is dropped so the player can reconnect
 * - closing the listener's connection tears down the upstream connection
 */
export function streamProxyHandler(getUrl: () => string = resolveStreamUrl) {
  return (req: Request, res: Response) => {
    let target: URL;
    try {
      target = new URL(getUrl());
    } catch {
      return res.status(500).json({ error: "Stream is not configured" });
    }

    const client = target.protocol === "https:" ? https : http;
    let counted = false;
    const release = () => {
      if (counted) {
        counted = false;
        activeListeners--;
      }
    };

    const upstream = client.get(target, { headers: { Accept: "audio/mpeg", "Icy-MetaData": "0" } }, up => {
      if (up.statusCode !== 200) {
        up.resume();
        if (!res.headersSent) {
          res.status(502).json({ error: "Stream unavailable", upstreamStatus: up.statusCode });
        }
        return;
      }

      counted = true;
      activeListeners++;
      res.status(200);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "no-cache, no-store");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("X-Content-Type-Options", "nosniff");

      pipeline(up, res, () => release());
    });

    upstream.setTimeout(STALL_TIMEOUT_MS, () => upstream.destroy(new Error("upstream stalled")));

    upstream.on("error", err => {
      release();
      if (!res.headersSent) {
        console.error("[stream] upstream error:", err.message);
        res.status(502).json({ error: "Stream unavailable" });
      } else {
        res.destroy();
      }
    });

    res.on("close", () => {
      release();
      upstream.destroy();
    });
  };
}
