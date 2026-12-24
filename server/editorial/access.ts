import { eq } from "drizzle-orm";
import { admins, editorialProjects } from "../../shared/schema";
import type { StaffSession } from "../adminAuth";
import type { Database } from "./publishing";

type Project = typeof editorialProjects.$inferSelect;

export const isEditor = (actor: StaffSession) => actor.role === "editor" || actor.role === "admin";

/** Assignment follows the account; projects from before accounts are matched by username. */
export const isOwner = (actor: StaffSession, project: Pick<Project, "assigneeId" | "assignedTo">) =>
  project.assigneeId != null ? project.assigneeId === actor.id : project.assignedTo === actor.user;

export const canSee = (actor: StaffSession, project: Project) => isEditor(actor) || isOwner(actor, project);

/** What this person may read of a project they can see. */
export function viewFor(actor: StaffSession, project: Project) {
  if (isEditor(actor)) return project;
  const { editorialNotes, factChecked, legalCleared, ...rest } = project;
  return rest;
}

// Everything a writer may change on their own article. Anything else is ignored.
export const WRITER_FIELDS = [
  "title", "description", "content", "coverImage", "images", "imageCaptions", "credits", "tags",
  "coAuthors", "interviewee", "intervieweeRole", "intervieweeImage", "externalUrl", "externalType", "featuredEmbed",
] as const;

export const pick = <T extends Record<string, any>>(source: T, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(source).filter(([key]) => keys.includes(key))) as Partial<T>;

/** The stored assignee and public byline for an account, or null if it can't be assigned work. */
export async function assignmentFor(database: Database, assigneeId: number) {
  const [account] = await database.select().from(admins).where(eq(admins.id, assigneeId));
  if (!account || !account.active || account.role === "viewer") return null;
  return {
    fields: { assigneeId: account.id, assignedTo: account.username },
    byline: { author: account.displayName || account.username, authorBio: account.bio, authorImage: account.avatarUrl },
  };
}
