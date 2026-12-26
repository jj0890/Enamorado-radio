/**
 * Puts an approved recording on the station and sets its time. Every finished step is saved,
 * so trying again after a failure carries on and never uploads the same recording twice.
 */
import { resolveStoredFile } from "../filePaths";
import path from "path";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { episodeSubmissions, shows, type EpisodeSubmission } from "../../shared/schema";
import { azuraCastManager } from "../azuracastManager";

export const slugify = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "show";

const running = new Set<number>();
export class TransferBusy extends Error {
  constructor() { super("This recording is already being sent to the station"); }
}

export async function sendToStation(submission: EpisodeSubmission, airDate: Date, seconds: number): Promise<EpisodeSubmission> {
  const id = submission.id;
  if (running.has(id)) throw new TransferBusy();
  running.add(id);
  const save = async (changes: Partial<EpisodeSubmission>) => {
    const [row] = await db.update(episodeSubmissions).set({ ...changes, updatedAt: new Date() })
      .where(eq(episodeSubmissions.id, id)).returning();
    return row;
  };
  try {
    if (!submission.audioFilePath) throw new Error("There is no recording to send");
    const show = submission.showId ? (await db.select().from(shows).where(eq(shows.id, submission.showId)))[0] : undefined;
    const programme = show?.title ?? submission.seriesTitle ?? submission.residentName;
    let current = submission;

    if (!current.azuracastMediaPath) {
      const extension = path.extname(current.audioFileName ?? "").toLowerCase() || ".mp3";
      const sent = await azuraCastManager.uploadEpisode(id, resolveStoredFile(current.audioFilePath!), {
        title: current.title, showSlug: slugify(programme), artist: current.residentName, album: programme,
        fileName: `submission-${id}${extension}`,
      });
      if (!sent.success || !sent.azuraFilePath) throw new Error(sent.error || "Upload failed");
      current = await save({
        azuracastFileId: sent.azuraFilePath, azuracastMediaPath: sent.mediaPath ?? sent.azuraFilePath,
        uploadedToAzuracastAt: new Date(),
      });
    }

    if (!current.azuracastPlaylistId) {
      // One playlist per broadcast, so the scheduled slot plays this recording and no other
      const playlist = await azuraCastManager.ensurePlaylist(slugify(programme), `${programme} #${id}`, true);
      if (!playlist.playlistId) throw new Error(playlist.error || "Could not create the playlist");
      current = await save({ azuracastPlaylistId: playlist.playlistId });
    }

    const added = await azuraCastManager.addToPlaylist(current.azuracastPlaylistId!, current.azuracastMediaPath!);
    if (!added.success) throw new Error(added.error || "Could not add the recording to the playlist");

    const scheduled = await azuraCastManager.scheduleEpisode(current.azuracastPlaylistId!, airDate, seconds);
    if (!scheduled.success) throw new Error(scheduled.error || "Could not set the air time");

    return await save({ status: "scheduled", scheduledAirDate: airDate, transferError: null });
  } catch (error) {
    await save({ transferError: (error as Error).message });
    throw error;
  } finally {
    running.delete(id);
  }
}
