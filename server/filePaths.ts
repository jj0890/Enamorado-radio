/**
 * Where uploaded files live. Production must set FILES_DIR to a persistent volume so uploads
 * survive restarts and redeployments. In development, unset keeps files in the app folder.
 */
import fs from "fs";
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

/** Why production must not start with these settings, or null. */
export function storageProblem(env: NodeJS.ProcessEnv = process.env, appDir = process.cwd()): string | null {
  if (env.NODE_ENV !== "production") return null;
  const dir = env.FILES_DIR;
  if (!dir) return "FILES_DIR is not set, so uploads would be lost at the next deployment. Set it to a folder on a persistent volume.";
  if (!path.isAbsolute(dir)) return `FILES_DIR must be a full path, not "${dir}".`;
  if (path.resolve(dir) === path.resolve(appDir)) return "FILES_DIR is the app folder itself, which is replaced at each deployment.";
  try {
    // It has to exist already: creating it here could hide a volume that was never attached
    if (!fs.statSync(dir).isDirectory()) return `FILES_DIR (${dir}) is not a folder.`;
    fs.accessSync(dir, fs.constants.W_OK);
  } catch {
    return `FILES_DIR (${dir}) does not exist or can't be written to. Is the volume attached?`;
  }
  return null;
}

/** A path saved in the database, found again when the files now sit under another folder. */
export function resolveStoredFile(stored: string): string {
  if (fs.existsSync(stored)) return stored;
  const match = stored.match(/^(?:.*\/)?(submissions|uploads)\/(.+)$/);
  if (!match) return stored;
  const base = path.resolve(match[1] === "uploads" ? uploadsDir : submissionsDir);
  const moved = path.resolve(base, match[2]);
  return moved.startsWith(base + path.sep) && fs.existsSync(moved) ? moved : stored;
}
