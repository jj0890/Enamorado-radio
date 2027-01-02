/**
 * Caps how often one address can use the forms that need no sign-in. Every request counts,
 * accepted or not. Signed-in editors are not limited. Counts live in memory, which is enough for
 * the single instance this app runs as. Behind a proxy, TRUST_PROXY must be set, or every visitor
 * shares the proxy's address and so one limit.
 */
import type { NextFunction, Request, Response } from "express";
import { isEditor } from "./publicView";

export const HOUR_MS = 60 * 60_000;
export const PUBLIC_LIMITS = { uploads: 5, forms: 20, signups: 5 } as const;

const counts = new Map<string, { n: number; until: number }>();

export function limitPublic(kind: keyof typeof PUBLIC_LIMITS) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (await isEditor(req)) return next();
    } catch { /* if the account cannot be checked, limit as a visitor */ }

    const now = Date.now();
    if (counts.size > 10_000) counts.forEach((v, k) => { if (v.until <= now) counts.delete(k); });
    const key = `${kind}|${req.ip || req.socket.remoteAddress || "unknown"}`;
    let entry = counts.get(key);
    if (!entry || entry.until <= now) counts.set(key, (entry = { n: 0, until: now + HOUR_MS }));

    if (entry.n >= PUBLIC_LIMITS[kind]) {
      const seconds = Math.ceil((entry.until - now) / 1000);
      res.setHeader("Retry-After", String(seconds));
      return res.status(429).json({ error: `That is a lot of submissions from here. Please try again in ${Math.ceil(seconds / 60)} minutes.` });
    }
    entry.n++;
    next();
  };
}
