import { eq } from "drizzle-orm";
import { editorialProjects, magazineContent } from "../../shared/schema";
import { prepareArticleHtml } from "../../shared/sanitizeHtml";
import { isLive } from "../../shared/workflow";
import type { Database } from "./publishing";

type Project = typeof editorialProjects.$inferSelect;

/**
 * Interviews and spotlights also exist as a magazine entry. Keep it matching the
 * article, so a correction shows everywhere and unpublishing really takes it down.
 */
export async function syncMagazineCopy(database: Database, project: Project, removed = false) {
  if (!project.magazineContentId) return;
  const prepared = prepareArticleHtml(project.content);
  const byline = project.interviewee || project.author;
  await database.update(magazineContent).set(
    !removed && isLive(project.status)
      ? {
          status: "published",
          title: project.title,
          excerpt: project.description,
          ...(prepared.ok ? { body: prepared.html } : {}),
          coverImageUrl: project.coverImage,
          authors: byline ? [byline] : [],
        }
      : { status: "draft" },
  ).where(eq(magazineContent.id, project.magazineContentId));
}
