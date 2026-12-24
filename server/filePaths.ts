/**
 * Where uploaded files live. In production set FILES_DIR to a persistent volume so uploads
 * survive restarts and redeployments. Unset, files stay in the app folder as before.
 */
import path from "path";

const root = process.env.FILES_DIR || "";

/** Served at /uploads. */
export const uploadsDir = path.join(root, "uploads");
/** Artwork and avatars, served from the site root. */
export const publicFilesDir = path.join(root, "public");
/** Resident audio awaiting review. Deliberately not served. */
export const submissionsDir = path.join(root, "submissions");
/** Avatar uploads before they are moved into place; same volume so the move works. */
export const incomingDir = path.join(root, "incoming");
/** True when files are kept outside the app folder. */
export const usesExternalFiles = root !== "";
