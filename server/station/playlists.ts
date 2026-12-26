import type { Express } from "express";
import { requireAdmin } from "../adminAuth";
import { stationSettings } from "./config";
import { StationUnavailable, stationJson } from "./client";

/** Read-only list of the station's playlists, for the admin screens. */
export function registerStationPlaylists(app: Express) {
  app.get("/api/azuracast/playlists", requireAdmin, async (_req, res) => {
    try {
      const playlists = await stationJson<unknown[]>(`/api/station/${stationSettings().stationId}/playlists`);
      res.json(playlists);
    } catch (error) {
      const off = error instanceof StationUnavailable;
      if (!off) console.error("Error fetching station playlists:", (error as Error).message);
      res.status(off ? 503 : 502).json({ error: off ? (error as Error).message : "The station did not answer" });
    }
  });
}
