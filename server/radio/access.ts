/**
 * Radio permissions, held alongside the editorial role. Administrators can do everything;
 * a producer runs programming; a DJ works on the programmes they host.
 */
import type { NextFunction, Request, Response } from "express";
import { requireSignedIn, type StaffSession } from "../adminAuth";

export const isProducer = (a: Pick<StaffSession, "role" | "radioRole">) => a.role === "admin" || a.radioRole === "producer";
export const usesRadio = (a: Pick<StaffSession, "role" | "radioRole">) => isProducer(a) || a.radioRole === "dj";

const only = (allowed: (a: StaffSession) => boolean, needs: string) =>
  (req: Request, res: Response, next: NextFunction) =>
    requireSignedIn(req, res, () =>
      allowed((req as any).admin) ? next() : res.status(403).json({ error: "Insufficient permissions", required: needs }));

export const requireProducer = only(isProducer, "radio producer");
export const requireRadio = only(usesRadio, "radio producer or DJ");
