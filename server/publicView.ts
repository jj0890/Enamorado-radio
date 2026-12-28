/** What someone who is not signed in as staff may see. */
import type { Request } from "express";
import { currentAccount } from "./adminAuth";

/** Contact details, review notes and server locations. They stay between staff. */
const PRIVATE = new Set([
  "email", "curatorEmail", "claimToken", "notes", "editorNotes", "moderatorNotes", "reviewedBy", "updatedBy",
  "filePath", "fileName", "radioFilePath", "radio_file_path", "targetPlaylist", "azuraFilePath", "azuraPlaylistId",
  "rightsStatus", "rights_status",
]);

export function publicView<T extends object>(row: T): T {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !PRIVATE.has(key))) as T;
}

/** A submission the public may see once an editor has accepted it. */
export const isAccepted = (item: { status?: string | null }) => item.status === "approved" || item.status === "featured";

/** An episode or guide that has been published. */
export const isPublished = (item: { status?: string | null }) => item.status === "published" || item.status === "featured";

export async function isEditor(req: Request): Promise<boolean> {
  const account = await currentAccount(req);
  return account?.role === "admin" || account?.role === "editor";
}
