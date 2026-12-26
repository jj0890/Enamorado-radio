/**
 * Admin actions that reported success without doing what they said, or failed part way.
 * They now refuse before touching anything, and say what to use instead.
 */
import type { Express, RequestHandler } from "express";
import { requireAdmin } from "./adminAuth";
import { requireRole } from "./roleAuth";

const refuse = (status: number, error: string): RequestHandler => (_req, res) => {
  res.status(status).json({ error, message: error });
};

export const BACKUPS_MESSAGE =
  "The app does not back up or restore your data. Use your database provider's restore and your host's disk snapshots (DEPLOYMENT.md, section 9).";
export const RESET_MESSAGE =
  "This reset has been switched off: it did not clear the database, or cleared it without a usable backup.";
export const SCHEDULING_MESSAGE =
  "Adding to a station playlist from this screen does not work yet. Schedule recordings from the Radio desk.";

export function registerUnavailableActions(app: Express) {
  // The old backups copied a few local files that the app no longer reads from
  const backups = refuse(410, BACKUPS_MESSAGE);
  app.get("/api/admin/backups", requireAdmin, backups);
  app.get("/api/admin/backups/:backupId", requireAdmin, backups);
  app.post("/api/admin/backups", requireRole("admin"), backups);
  app.post("/api/admin/backups/:backupId/restore", requireRole("admin"), backups);
  app.delete("/api/admin/backups/:backupId", requireRole("admin"), backups);

  // Some cleared real records after a backup that did not contain them; others did nothing
  for (const action of ["clear-pending-mixes", "reset-approvals", "clear-all-mixes", "clear-sessions", "emergency-reset"]) {
    app.post(`/api/admin/danger/${action}`, requireRole("admin"), refuse(410, RESET_MESSAGE));
  }

  // These uploaded or created a playlist on the station and then failed
  const scheduling = refuse(501, SCHEDULING_MESSAGE);
  app.post("/api/admin/route-to-azuracast", requireRole("editor"), scheduling);
  app.post("/api/mix/publish", requireRole("admin"), scheduling);
  app.post("/api/mix/schedule", requireRole("admin"), scheduling);
}
