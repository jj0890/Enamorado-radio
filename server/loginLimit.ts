/**
 * Slows down password and one-time-link guessing. Failures are counted per address and account,
 * and per address overall, so guessing from one place never locks the real person out elsewhere.
 * Counts live in memory: enough for the single instance this app runs as.
 */
import type { NextFunction, Request, Response } from "express";

export const WINDOW_MS = 15 * 60_000;
export const PER_ACCOUNT = 8;
export const PER_ADDRESS = 30;
const FAILURES = new Set([400, 401, 403, 410]);

const counts = new Map<string, { n: number; until: number }>();

function entry(key: string, now: number) {
  let found = counts.get(key);
  if (!found || found.until <= now) {
    if (counts.size > 10_000) counts.forEach((v, k) => { if (v.until <= now) counts.delete(k); });
    counts.set(key, (found = { n: 0, until: now + WINDOW_MS }));
  }
  return found;
}

/** `account` picks who is being signed in to, so one account's mistakes don't count against another. */
export function limitAttempts(kind: string, account: (req: Request) => unknown = () => "") {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const address = req.ip || req.socket.remoteAddress || "unknown";
    const pair = entry(`${kind}|${address}|${String(account(req) ?? "").trim().toLowerCase().slice(0, 100)}`, now);
    const overall = entry(`${kind}|${address}`, now);

    const blocked = [pair.n >= PER_ACCOUNT && pair, overall.n >= PER_ADDRESS && overall].find(Boolean);
    if (blocked) {
      const seconds = Math.ceil((blocked.until - now) / 1000);
      res.setHeader("Retry-After", String(seconds));
      return res.status(429).json({ error: `Too many attempts. Try again in ${Math.ceil(seconds / 60)} minutes.` });
    }

    // Counted on the way in, so a burst of parallel guesses can't slip through
    pair.n++;
    overall.n++;
    res.on("finish", () => {
      if (FAILURES.has(res.statusCode)) return;
      overall.n = Math.max(0, overall.n - 1);
      pair.n = res.statusCode < 400 ? 0 : Math.max(0, pair.n - 1);
    });
    next();
  };
}

export const resetAttemptCounts = () => counts.clear();
