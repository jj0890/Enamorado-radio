import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import {
  editorialProjects,
  editorialRevisions,
  magazineContent,
  contributors,
} from "../../shared/schema";
import { prepareArticleHtml, readingStats } from "../../shared/sanitizeHtml";
import { notify } from "../notifications/inbox";

export type Database = PgDatabase<any, any, any>;
type Project = typeof editorialProjects.$inferSelect;

export class PublishBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublishBlockedError";
  }
}

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Everything that must happen when a project goes live, shared by manual
 * publishing, the status endpoint and the scheduler: normalize and sanitize the
 * body (keeping the original as a revision), create the magazine entry for
 * interviews and spotlights, and register the interviewee as a contributor.
 */
export async function finalizePublish(
  database: Database,
  project: Project,
): Promise<{ magazineContentId: number | null }> {
  const prepared = prepareArticleHtml(project.content);
  if (!prepared.ok) throw new PublishBlockedError(prepared.error);

  const original = project.content ?? "";
  const contentChanged = prepared.html !== original;
  if (contentChanged && original) {
    await database.insert(editorialRevisions).values({
      projectId: project.id,
      label: "Original before publish",
      content: original,
      savedBy: "system",
    });
  }

  let magazineContentId: number | null = project.magazineContentId ?? null;

  if ((project.type === "community-spotlight" || project.type === "interview") && !magazineContentId) {
    const authors: string[] = [];
    if (project.interviewee) authors.push(project.interviewee);
    else if (project.author) authors.push(project.author);

    const [created] = await database
      .insert(magazineContent)
      .values({
        title: project.title,
        slug: `${slugify(project.title).slice(0, 60)}-${project.id}`,
        status: "published",
        excerpt: project.description ?? undefined,
        body: prepared.html || undefined,
        coverImageUrl: project.coverImage ?? undefined,
        authors: authors.length ? authors : undefined,
        templateType: "interview",
        publishedAt: new Date(),
      } as any)
      .returning();
    magazineContentId = created.id;
  }

  if (project.interviewee) {
    const handle = slugify(project.interviewee).slice(0, 40);
    const [existing] = await database.select().from(contributors).where(eq(contributors.handle, handle));
    if (!existing) {
      await database.insert(contributors).values({
        handle,
        displayName: project.interviewee,
        bio: project.description ?? undefined,
        avatarUrl: project.intervieweeImage ?? undefined,
      });
    }
  }

  await database
    .update(editorialProjects)
    .set({
      content: prepared.html || null,
      ...readingStats(prepared.html),
      ...(magazineContentId ? { magazineContentId } : {}),
    })
    .where(eq(editorialProjects.id, project.id));

  return { magazineContentId };
}

/** Manual publish. Throws PublishBlockedError when the body is unreadable. */
export async function publishProjectNow(database: Database, projectId: number, by?: string, now = new Date()) {
  const [project] = await database.select().from(editorialProjects).where(eq(editorialProjects.id, projectId));
  if (!project) return null;

  const { magazineContentId } = await finalizePublish(database, project);

  const [updated] = await database
    .update(editorialProjects)
    .set({ status: "published", publishedAt: project.publishedAt ?? now, updatedAt: now, version: project.version + 1, updatedBy: by ?? null })
    .where(eq(editorialProjects.id, projectId))
    .returning();

  return { ...updated, magazineContentId };
}

/**
 * Scheduler step. Each due project is claimed by a single UPDATE ... WHERE
 * status = 'ready', so two workers can never both publish (or announce) the same
 * project. A project whose body cannot be published is returned to 'ready'.
 */
export async function publishDueProjects(database: Database, now = new Date()) {
  const claimed = await database
    .update(editorialProjects)
    .set({
      status: "published",
      publishedAt: sql`COALESCE(${editorialProjects.publishedAt}, ${now.toISOString()}::timestamp)`,
      updatedAt: now,
      version: sql`${editorialProjects.version} + 1`,
    })
    .where(
      and(
        eq(editorialProjects.status, "ready"),
        isNotNull(editorialProjects.scheduledAt),
        lte(editorialProjects.scheduledAt, now),
      ),
    )
    .returning();

  const published: Project[] = [];
  const blocked: { project: Project; reason: string }[] = [];

  for (const project of claimed) {
    try {
      await finalizePublish(database, project);
      published.push(project);
      await notify(database, {
        to: [project.assigneeId], type: "published",
        message: `"${project.title}" was published`, link: `/admin/editorial/projects/${project.id}`,
      });
    } catch (err) {
      await database
        .update(editorialProjects)
        .set({ status: "ready", updatedAt: now })
        .where(eq(editorialProjects.id, project.id));
      blocked.push({ project, reason: err instanceof Error ? err.message : "Publish failed" });
    }
  }

  return { published, blocked };
}
