import type { Express, Request, Response, NextFunction } from "express";
import { notify } from "./notifications/inbox";
import { requireRole } from "./roleAuth";
import { db } from "./db";
import {
  editorialProjects,
  editorialRevisions,
  editorialMedia,
  contentMapping,
  magazineSubmissions,
  magazineContent,
  contributors,
} from "../shared/schema";
import { and, eq, desc, sql } from "drizzle-orm";
// @ts-ignore
import fetch from "node-fetch";
import multer from "multer";
import path from "path";
import { uploadsDir } from "./filePaths";
import { uploadToR2, isR2Configured } from "./storage/r2";
import { notifyMediaUpload, notifyStatusChange } from "./notifications/discord";
import { prepareArticleHtml, readingStats } from "../shared/sanitizeHtml";
import { publishProjectNow, PublishBlockedError } from "./editorial/publishing";
import { resolveScrapeTarget, BlockedUrlError } from "./editorial/scrapeTarget";
import { toPublicProject } from "./editorial/publicProject";
import { isEditor, isOwner, canSee, viewFor, pick, assignmentFor, WRITER_FIELDS } from "./editorial/access";
import { syncMagazineCopy } from "./editorial/magazineCopy";
import { isLive, isStatus, transitionError, writerCanEdit, type WorkflowStatus } from "../shared/workflow";
import type { StaffSession } from "./adminAuth";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";

// Fields that only dedicated endpoints or the server itself may set
const SERVER_OWNED_FIELDS = [
  "id", "status", "publishedAt", "createdAt", "updatedAt", "viewCount", "magazineContentId", "wordCount", "readingTime",
  "version", "submittedAt", "reviewFeedback", "copyEditedBy", "copyEditedAt",
];
const DATE_FIELDS = ["dueDate", "scheduledAt"];
const STALE = "Someone else saved this article after you opened it";

const actorOf = (req: Request) => (req as any).admin as StaffSession;

/** Loads a project the person is allowed to see; answers 404 otherwise, so drafts aren't confirmed to exist. */
async function visibleProject(req: Request, res: Response) {
  const [project] = await db.select().from(editorialProjects).where(eq(editorialProjects.id, parseInt(req.params.id) || 0));
  if (project && canSee(actorOf(req), project)) return project;
  res.status(404).json({ error: "Project not found" });
  return null;
}

/** Writes only if nobody else has written since `version` was read. */
async function writeVersion(id: number, version: number, by: string, changes: Record<string, unknown>) {
  const [updated] = await db.update(editorialProjects)
    .set({ ...changes, updatedBy: by, version: version + 1, updatedAt: new Date() })
    .where(and(eq(editorialProjects.id, id), eq(editorialProjects.version, version)))
    .returning();
  return updated;
}

async function staleResponse(req: Request, res: Response) {
  const current = await visibleProject(req, res);
  if (!current) return;
  return res.status(409).json({ error: STALE, savedBy: current.updatedBy, current: viewFor(actorOf(req), current) });
}

// Use memory storage — files go to R2, never touch disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB — full-res editorial photos
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|gif|webp/;
    if (allowed.test(path.extname(file.originalname).toLowerCase()) && allowed.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

const hasBody = (content: string | null) => {
  const prepared = prepareArticleHtml(content);
  return prepared.ok && (/<img\s/i.test(prepared.html) || readingStats(prepared.html).wordCount! > 0);
};

// Inbox notices for the article's writer and its editors
const openArticle = (id: number) => `/admin/editorial/projects/${id}`;
const tellAssignee = (req: Request, project: { id: number; assigneeId: number | null; title: string }, type: string, message: string) =>
  notify(db, { to: [project.assigneeId], actorId: actorOf(req).id, type, message, link: openArticle(project.id) });

export function registerEditorialRoutes(app: Express) {
  // =============================
  // EDITORIAL PROJECTS ENDPOINTS
  // =============================

  // GET /api/editorial/projects - Editors see everything; contributors see their own work.
  app.get("/api/editorial/projects", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const { assignedTo, status } = req.query as { assignedTo?: string; status?: string };
      const actor = actorOf(req);

      const all = await db.select().from(editorialProjects).orderBy(desc(editorialProjects.updatedAt));
      res.json(all
        .filter(p => canSee(actor, p))
        .filter(p => !assignedTo || p.assignedTo === assignedTo)
        .filter(p => !status || p.status === status)
        .map(p => viewFor(actor, p)));
    } catch (error) {
      console.error("Error fetching editorial projects:", error);
      res.status(500).json({ error: "Failed to fetch projects" });
    }
  });

  // GET /api/editorial/projects/:id - One project, drafts included, for its writer or an editor.
  // Public pages use /content/:id instead.
  app.get("/api/editorial/projects/:id", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const project = await visibleProject(req, res);
      if (project) res.json(viewFor(actorOf(req), project));
    } catch (error) {
      console.error("Error fetching project:", error);
      res.status(500).json({ error: "Failed to fetch project" });
    }
  });

  // POST /api/editorial/projects - Create new project
  app.post("/api/editorial/projects", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const actor = actorOf(req);
      let data: Record<string, any> = isEditor(actor) ? { ...req.body } : pick(req.body, [...WRITER_FIELDS, "type"]);
      for (const f of SERVER_OWNED_FIELDS) delete data[f];
      data.status = "planning";
      for (const f of DATE_FIELDS) if (f in data) data[f] = data[f] ? new Date(data[f]) : null;

      if (!data.title?.trim()) return res.status(400).json({ error: "A title is required" });
      data.type ||= "essay";

      // A writer's own draft is theirs; an editor may hand a new piece to anyone
      const assigneeId = isEditor(actor) ? Number(data.assigneeId) || null : actor.id;
      if (assigneeId) {
        const assignment = await assignmentFor(db, assigneeId);
        if (!assignment) return res.status(400).json({ error: "That account can't be assigned work" });
        data = { ...data, ...assignment.fields, ...(data.author ? {} : assignment.byline) };
      } else {
        data.assigneeId = null;
      }

      if (data.content !== undefined && data.content !== null) {
        const prepared = prepareArticleHtml(data.content);
        if (!prepared.ok) return res.status(400).json({ error: prepared.error });
        data.content = prepared.html;
        Object.assign(data, readingStats(prepared.html));
      }

      const [newProject] = await db.insert(editorialProjects).values(data as any).returning();
      await tellAssignee(req, newProject, "assigned", `${actor.displayName} assigned you "${newProject.title}"`);
      res.status(201).json(viewFor(actor, newProject));
    } catch (error) {
      console.error("Error creating project:", error);
      res.status(500).json({ error: "Failed to create project" });
    }
  });

  // PATCH /api/editorial/projects/:id - Save. The body must carry the version it was edited from.
  app.patch("/api/editorial/projects/:id", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const actor = actorOf(req);
      const stored = await visibleProject(req, res);
      if (!stored) return;

      const version = Number(req.body?.version);
      if (!Number.isInteger(version)) return res.status(428).json({ error: "Reload this article before saving" });
      if (!isEditor(actor) && !writerCanEdit(stored.status)) {
        return res.status(423).json({ error: "This article is with the editors and can't be changed right now" });
      }

      let updates: Record<string, any> = isEditor(actor) ? { ...req.body } : pick(req.body, WRITER_FIELDS);
      for (const f of SERVER_OWNED_FIELDS) delete updates[f];
      for (const f of DATE_FIELDS) if (f in updates) updates[f] = updates[f] ? new Date(updates[f]) : null;

      // Assignment: the account is authoritative. Free text from before accounts is left alone.
      const { assigneeId, assignedTo } = updates;
      delete updates.assigneeId;
      delete updates.assignedTo;
      if (assigneeId !== undefined && assigneeId !== stored.assigneeId) {
        if (assigneeId === null) {
          Object.assign(updates, { assigneeId: null, assignedTo: null });
        } else {
          const assignment = await assignmentFor(db, Number(assigneeId));
          if (!assignment) return res.status(400).json({ error: "That account can't be assigned work" });
          Object.assign(updates, assignment.fields);
          if (!(updates.author ?? stored.author)) Object.assign(updates, assignment.byline);
        }
      } else if (assignedTo === "" && stored.assigneeId === null) {
        updates.assignedTo = null;
      }

      if (updates.title !== undefined && !String(updates.title).trim()) {
        return res.status(400).json({ error: "A title is required" });
      }
      if (!updates.slug && !stored.slug) {
        updates.slug = String(updates.title ?? stored.title)
          .toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-").slice(0, 80);
      } else if (!updates.slug) {
        delete updates.slug;
      }

      // Sanitize and normalize the body server-side. A body identical to what is
      // stored is left untouched so unreadable legacy drafts are never rewritten.
      if (typeof updates.content === "string") {
        if (stored.content === updates.content) {
          delete updates.content;
        } else {
          const prepared = prepareArticleHtml(updates.content);
          if (!prepared.ok) return res.status(400).json({ error: prepared.error });
          updates.content = prepared.html;
          Object.assign(updates, readingStats(prepared.html));
        }
      }

      const updated = await writeVersion(stored.id, version, actor.user, updates);
      if (!updated) {
        // Keep what was rejected, so no writing is lost whatever happens in the browser
        if (typeof req.body.content === "string") {
          await db.insert(editorialRevisions).values({
            projectId: stored.id, label: "Unsaved copy (someone else saved first)",
            content: req.body.content, formSnapshot: updates, savedBy: actor.user,
          });
        }
        return staleResponse(req, res);
      }

      await db.insert(editorialRevisions).values({
        projectId: stored.id, label: "Save", content: updated.content, formSnapshot: updates, savedBy: actor.user,
      });
      await syncMagazineCopy(db, updated);
      if (updated.assigneeId !== stored.assigneeId) {
        await tellAssignee(req, updated, "assigned", `${actor.displayName} assigned you "${updated.title}"`);
      }
      res.json(viewFor(actor, updated));
    } catch (error) {
      console.error("Error updating project:", error);
      res.status(500).json({ error: "Failed to update project" });
    }
  });

  // PATCH /api/editorial/projects/:id/status - Move an article along the workflow.
  // Rules live in shared/workflow.ts. `version`, when sent, must be current.
  app.patch("/api/editorial/projects/:id/status", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const actor = actorOf(req);
      const { status, version } = req.body ?? {};
      const feedback = String(req.body?.feedback ?? "").trim().slice(0, 4000);
      if (!status) return res.status(400).json({ error: "Status is required" });
      if (!isStatus(status)) return res.status(400).json({ error: "Unknown status" });

      const project = await visibleProject(req, res);
      if (!project) return;
      const refused = transitionError(actor.role, project.status, status);
      if (refused) return res.status(refused.startsWith("It is already") ? 409 : 403).json({ error: refused });
      if (version !== undefined && version !== project.version) return staleResponse(req, res);
      if (status === "changes-requested" && !feedback) {
        return res.status(400).json({ error: "Say what needs to change" });
      }
      if (status === "in-review" && !project.externalUrl && !hasBody(project.content)) {
        return res.status(400).json({ error: "Write something before sending it for review" });
      }

      const changes: Record<string, unknown> = { status };
      if (status === "in-review") changes.submittedAt = new Date();
      if (feedback) {
        const history = Array.isArray(project.reviewFeedback) ? project.reviewFeedback : [];
        changes.reviewFeedback = [...history, { by: actor.displayName, at: new Date().toISOString(), message: feedback }];
      }
      if (status === "ready" && project.status === "copy-edit") {
        Object.assign(changes, { copyEditedBy: actor.displayName, copyEditedAt: new Date() });
      }
      // A date set for an earlier approval must not publish a later draft by itself
      const leavesApproval = (project.status === "ready" || isLive(project.status)) && status !== "ready" && !isLive(status);
      if (status === "changes-requested" || status === "in-progress" || leavesApproval) {
        changes.scheduledAt = null;
      }

      let updated;
      if (isLive(status) && !isLive(project.status)) {
        // Going live always takes the same path as the Publish button and the scheduler
        const published = await publishProjectNow(db, project.id, actor.user);
        updated = published && status === "featured"
          ? await writeVersion(project.id, published.version, actor.user, { status })
          : published;
        if (updated) await syncMagazineCopy(db, updated);
      } else {
        updated = await writeVersion(project.id, project.version, actor.user, changes);
        if (!updated) return staleResponse(req, res);
        await syncMagazineCopy(db, updated);
      }
      if (!updated) return res.status(404).json({ error: "Project not found" });

      const who = actor.displayName;
      if (status === "in-review") {
        await notify(db, { to: "editors", actorId: actor.id, type: "review", message: `${who} sent "${updated.title}" for review`, link: openArticle(updated.id) });
      } else if (status === "changes-requested") {
        await tellAssignee(req, updated, "feedback", `${who} asked for changes to "${updated.title}"`);
      } else if (isLive(status) && !isLive(project.status)) {
        await tellAssignee(req, updated, "published", `"${updated.title}" was published`);
      }
      notifyStatusChange(updated.title, status, actor.user, updated.id).catch(() => {});
      res.json(viewFor(actor, updated));
    } catch (error) {
      if (error instanceof PublishBlockedError) {
        return res.status(422).json({ error: error.message });
      }
      console.error("Error updating status:", error);
      res.status(500).json({ error: "Failed to update status" });
    }
  });

  // POST /api/editorial/projects/:id/publish - Publish now (editors and administrators)
  // Side-effects for community-spotlight type:
  //   1. Creates a magazineContent record (feeds homepage feature slots)
  //   2. Updates project with magazineContentId back-reference
  //   3. Auto-creates contributor from interviewee data if not already present
  app.post("/api/editorial/projects/:id/publish", requireRole("editor"), async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id);
      const { version } = req.body ?? {};
      if (version !== undefined) {
        const [current] = await db.select({ version: editorialProjects.version }).from(editorialProjects).where(eq(editorialProjects.id, id));
        if (current && current.version !== version) return res.status(409).json({ error: "Someone saved this article just now. Reload it before publishing." });
      }
      const [before] = await db.select({ status: editorialProjects.status }).from(editorialProjects).where(eq(editorialProjects.id, id));
      const published = await publishProjectNow(db, id, actorOf(req).user);
      if (published && before && !isLive(before.status)) {
        await tellAssignee(req, published, "published", `"${published.title}" was published`);
      }
      if (!published) {
        return res.status(404).json({ error: "Project not found" });
      }
      res.json(published);
    } catch (error) {
      if (error instanceof PublishBlockedError) {
        return res.status(422).json({ error: error.message });
      }
      console.error("Error publishing project:", error);
      res.status(500).json({ error: "Failed to publish project" });
    }
  });

  // DELETE /api/editorial/projects/:id - Delete project (admin-only)
  app.delete("/api/editorial/projects/:id", requireRole("editor"), async (req: Request, res: Response) => {
    if (actorOf(req).role !== "admin") {
      return res.status(403).json({ error: "Only admins can delete projects" });
    }
    try {
      const [removed] = await db
        .delete(editorialProjects)
        .where(eq(editorialProjects.id, parseInt(req.params.id)))
        .returning();
      if (removed) await syncMagazineCopy(db, removed, true);

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting project:", error);
      res.status(500).json({ error: "Failed to delete project" });
    }
  });

  // GET /api/editorial/published - Get published projects for content mapper
  app.get("/api/editorial/published", async (req: Request, res: Response) => {
    try {
      const published = await db
        .select({
          id: editorialProjects.id,
          title: editorialProjects.title,
          type: editorialProjects.type,
          coverImage: editorialProjects.coverImage,
          status: editorialProjects.status,
          publishedAt: editorialProjects.publishedAt,
          externalUrl: editorialProjects.externalUrl,
          externalType: editorialProjects.externalType,
        })
        .from(editorialProjects)
        .where(sql`${editorialProjects.status} IN ('published', 'featured')`)
        .orderBy(desc(editorialProjects.publishedAt));

      res.json(published);
    } catch (error) {
      console.error("Error fetching published content:", error);
      res.status(500).json({ error: "Failed to fetch published content" });
    }
  });

  // ============================================================
  // SPOTLIGHT LOOP ENDPOINTS
  // ============================================================

  // POST /api/editorial/projects/from-submission/:submissionId
  // Creates a community-spotlight editorial project pre-populated from
  // a magazine open-call submission. Bridges the submission → editorial gap.
  app.post("/api/editorial/projects/from-submission/:submissionId", requireRole("editor"), async (req: Request, res: Response) => {
    try {
      const submissionId = parseInt(req.params.submissionId);

      const [submission] = await db
        .select()
        .from(magazineSubmissions)
        .where(eq(magazineSubmissions.id, submissionId));

      if (!submission) {
        return res.status(404).json({ error: "Submission not found" });
      }

      // Derive interviewee name from handle (capitalize each word)
      const displayName = submission.submitterHandle
        .replace(/-/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());

      const [project] = await db
        .insert(editorialProjects)
        .values({
          title: `Spotlight: ${displayName}`,
          type: "community-spotlight",
          status: "planning",
          description: submission.description,
          interviewee: displayName,
          intervieweeRole: submission.category ?? undefined,
          externalUrl: submission.externalUrl ?? undefined,
          assignedTo: req.body.assignedTo ?? undefined,
          sourceSubmissionId: submissionId,
        })
        .returning();

      // Mark submission as approved so it doesn't show as pending
      await db
        .update(magazineSubmissions)
        .set({ status: "approved", reviewedAt: new Date() })
        .where(eq(magazineSubmissions.id, submissionId));

      res.status(201).json(project);
    } catch (error) {
      console.error("Error creating project from submission:", error);
      res.status(500).json({ error: "Failed to create project from submission" });
    }
  });

  // GET /api/editorial/spotlights — all published editorial content for the Spotlight archive.
  // Accepts optional ?type= query param to filter by content type
  // (community-spotlight | interview | essay | photoshoot | mix-feature).
  // Without a filter it returns ALL published/featured editorial types — mobility by design.
  app.get("/api/editorial/spotlights", async (req: Request, res: Response) => {
    try {
      const typeFilter = req.query.type as string | undefined;

      const ALL_TYPES = [
        "community-spotlight",
        "interview",
        "essay",
        "photoshoot",
        "mix-feature",
      ];

      const allowedTypes = typeFilter
        ? ALL_TYPES.filter((t) => t === typeFilter)
        : ALL_TYPES;

      // Build a safe IN (...) list from the filtered types
      const typeList = allowedTypes.map((t) => `'${t}'`).join(", ");

      const spotlights = await db
        .select()
        .from(editorialProjects)
        .where(
          sql`${editorialProjects.type} IN (${sql.raw(typeList)})
              AND ${editorialProjects.status} IN ('published', 'featured')`
        )
        .orderBy(desc(editorialProjects.publishedAt));

      res.json(spotlights.map(toPublicProject));
    } catch (error) {
      console.error("Error fetching spotlights:", error);
      res.status(500).json({ error: "Failed to fetch spotlights" });
    }
  });

  // =============================
  // MEDIA LIBRARY ENDPOINTS
  // =============================

  // GET /api/editorial/media - The library. Contributors see their own uploads.
  app.get("/api/editorial/media", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const actor = actorOf(req);
      const media = await db
        .select()
        .from(editorialMedia)
        .orderBy(desc(editorialMedia.uploadedAt));

      res.json(isEditor(actor) ? media : media.filter(m => m.uploadedBy === actor.user));
    } catch (error) {
      console.error("Error fetching media:", error);
      res.status(500).json({ error: "Failed to fetch media" });
    }
  });

  // POST /api/editorial/media/upload - Upload media files
  app.post("/api/editorial/media/upload", requireRole("contributor"), (req: Request, res: Response, next: NextFunction) => {
    // Production must use durable storage; the data-URL fallback is for local development only
    if (process.env.NODE_ENV === "production" && !isR2Configured()) {
      return res.status(503).json({ error: "Media storage is not configured. Uploads are disabled." });
    }
    upload.array("files")(req, res, (err: any) => {
      if (err) {
        const msg = err.code === "LIMIT_FILE_SIZE"
          ? "File too large — max 50MB per image"
          : err.message || "Upload error";
        return res.status(400).json({ error: msg });
      }
      next();
    });
  }, async (req: Request, res: Response) => {
    try {
      const files = req.files as Express.Multer.File[];
      const uploadedBy = (req as any).admin?.user || "admin";

      if (!files || files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" });
      }

      const uploadedMedia = [];

      for (const file of files) {
        let url: string;

        if (isR2Configured() && file.buffer) {
          url = await uploadToR2(file.buffer, {
            folder:      "editorial",
            contentType: file.mimetype,
          });
          await notifyMediaUpload(
            req.params.id ? `project #${req.params.id}` : "editorial",
            file.originalname,
            uploadedBy
          );
        } else {
          // Development without R2 (production refuses above): keep the file on disk.
          // Images inlined into the article body made saves too large to accept.
          const name = `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`;
          await mkdir(path.join(uploadsDir, "editorial"), { recursive: true });
          await writeFile(path.join(uploadsDir, "editorial", name), file.buffer);
          url = `/uploads/editorial/${name}`;
        }

        const [media] = await db
          .insert(editorialMedia)
          .values({
            filename: file.originalname,
            url,
            thumbnailUrl: url,
            type: "image",
            size: file.size,
            uploadedBy,
          })
          .returning();

        uploadedMedia.push(media);
      }

      res.status(201).json({ uploaded: uploadedMedia });
    } catch (error) {
      console.error("Error uploading media:", error);
      res.status(500).json({ error: "Failed to upload media" });
    }
  });

  // DELETE /api/editorial/media/:id - Delete media
  app.delete("/api/editorial/media/:id", requireRole("editor"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params;

      // Get the media record to delete the file
      const [media] = await db
        .select()
        .from(editorialMedia)
        .where(eq(editorialMedia.id, parseInt(id)));

      if (media?.url?.startsWith("http")) {
        const { deleteFromR2 } = await import("./storage/r2");
        await deleteFromR2(media.url).catch(() => {});
      }

      // Delete from database
      await db
        .delete(editorialMedia)
        .where(eq(editorialMedia.id, parseInt(id)));

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting media:", error);
      res.status(500).json({ error: "Failed to delete media" });
    }
  });

  // =============================
  // CONTENT MAPPING ENDPOINTS
  // =============================

  // GET /api/editorial/content-mapping - Get current mapping
  app.get("/api/editorial/content-mapping", requireRole("editor"), async (req: Request, res: Response) => {
    try {
      const mappings = await db
        .select()
        .from(contentMapping);

      res.json({ slots: mappings });
    } catch (error) {
      console.error("Error fetching content mapping:", error);
      res.status(500).json({ error: "Failed to fetch content mapping" });
    }
  });

  // POST /api/editorial/content-mapping - Save mapping
  app.post("/api/editorial/content-mapping", requireRole("editor"), async (req: Request, res: Response) => {
    try {
      const { slots } = req.body;
      const updatedBy = "admin"; // TODO: Get from session

      if (!slots || !Array.isArray(slots)) {
        return res.status(400).json({ error: "Invalid slots data" });
      }

      // Update or insert each slot
      for (const slot of slots) {
        // Check if slot exists
        const [existing] = await db
          .select()
          .from(contentMapping)
          .where(eq(contentMapping.slotId, slot.id));

        if (existing) {
          // Update existing
          await db
            .update(contentMapping)
            .set({
              contentType: slot.contentType,
              contentId: slot.contentId,
              updatedAt: new Date(),
              updatedBy,
            })
            .where(eq(contentMapping.slotId, slot.id));
        } else {
          // Insert new
          await db
            .insert(contentMapping)
            .values({
              slotId: slot.id,
              contentType: slot.contentType,
              contentId: slot.contentId,
              updatedBy,
            });
        }
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Error saving content mapping:", error);
      res.status(500).json({ error: "Failed to save content mapping" });
    }
  });

  // =============================
  // PUBLIC CONTENT ENDPOINT
  // =============================

  // GET /api/editorial/content/:id - Get published content for display
  app.get("/api/editorial/content/:id", async (req: Request, res: Response) => {
    try {
      const { id } = req.params;

      const [content] = await db
        .select()
        .from(editorialProjects)
        .where(
          sql`${editorialProjects.id} = ${parseInt(id)} AND ${editorialProjects.status} IN ('published', 'featured')`
        );

      if (!content) {
        return res.status(404).json({ error: "Content not found" });
      }

      res.json(toPublicProject(content));
    } catch (error) {
      console.error("Error fetching content:", error);
      res.status(500).json({ error: "Failed to fetch content" });
    }
  });

  // ==========================================
  // REVISION HISTORY
  // ==========================================

  // GET /api/editorial/projects/:id/revisions
  app.get("/api/editorial/projects/:id/revisions", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const project = await visibleProject(req, res);
      if (!project) return;
      const revisions = await db
        .select()
        .from(editorialRevisions)
        .where(eq(editorialRevisions.projectId, project.id))
        .orderBy(desc(editorialRevisions.id))
        .limit(50);
      // The snapshot can hold newsroom notes
      res.json(isEditor(actorOf(req)) ? revisions : revisions.map(({ formSnapshot, ...r }) => r));
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch revisions" });
    }
  });

  // POST /api/editorial/projects/:id/revisions - Save named revision
  app.post("/api/editorial/projects/:id/revisions", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const project = await visibleProject(req, res);
      if (!project) return;

      const [revision] = await db.insert(editorialRevisions).values({
        projectId: project.id,
        label: String(req.body?.label || "Manual save").slice(0, 120),
        content: project.content,
        formSnapshot: project as any,
        savedBy: actorOf(req).user,
      }).returning();

      const { formSnapshot, ...safe } = revision;
      res.status(201).json(isEditor(actorOf(req)) ? revision : safe);
    } catch (error) {
      res.status(500).json({ error: "Failed to save revision" });
    }
  });

  // POST /api/editorial/projects/:id/restore/:revisionId - Restore a revision
  app.post("/api/editorial/projects/:id/restore/:revisionId", requireRole("contributor"), async (req: Request, res: Response) => {
    try {
      const actor = actorOf(req);
      const current = await visibleProject(req, res);
      if (!current) return;
      if (!isEditor(actor) && !writerCanEdit(current.status)) {
        return res.status(423).json({ error: "This article is with the editors and can't be changed right now" });
      }

      const [revision] = await db.select().from(editorialRevisions)
        .where(eq(editorialRevisions.id, parseInt(req.params.revisionId) || 0));
      if (!revision || revision.projectId !== current.id) {
        return res.status(404).json({ error: "Revision not found" });
      }

      // Revisions may hold HTML or October JSON; restore either as sanitized HTML
      const restoredBody = prepareArticleHtml(revision.content);
      if (!restoredBody.ok) {
        return res.status(422).json({ error: "This revision's body is unreadable and cannot be restored." });
      }

      // Save current state as a revision before restoring
      await db.insert(editorialRevisions).values({
        projectId: current.id,
        label: "Before restore",
        content: current.content,
        formSnapshot: current as any,
        savedBy: actor.user,
      });

      const restored = await writeVersion(current.id, current.version, actor.user,
        { content: restoredBody.html, ...readingStats(restoredBody.html) });
      if (!restored) return staleResponse(req, res);
      await syncMagazineCopy(db, restored);

      res.json(viewFor(actor, restored));
    } catch (error) {
      res.status(500).json({ error: "Failed to restore revision" });
    }
  });

  // ==========================================
  // VIEW COUNT
  // ==========================================

  // POST /api/editorial/projects/:id/view - Increment view count
  app.post("/api/editorial/projects/:id/view", async (req: Request, res: Response) => {
    try {
      const projectId = parseInt(req.params.id);
      await db
        .update(editorialProjects)
        .set({ viewCount: sql`COALESCE(${editorialProjects.viewCount}, 0) + 1` })
        .where(eq(editorialProjects.id, projectId));
      res.json({ ok: true });
    } catch {
      res.json({ ok: false }); // non-critical, don't surface error
    }
  });

  // ==========================================
  // CONTENT CALENDAR
  // ==========================================

  // GET /api/editorial/calendar?month=2026-09 - Projects for calendar view
  app.get("/api/editorial/calendar", requireRole("editor"), async (req: Request, res: Response) => {
    try {
      const { month } = req.query as { month?: string };
      let rangeStart: Date;
      let rangeEnd: Date;

      if (month && /^\d{4}-\d{2}$/.test(month)) {
        rangeStart = new Date(`${month}-01T00:00:00Z`);
        rangeEnd = new Date(rangeStart);
        rangeEnd.setMonth(rangeEnd.getMonth() + 1);
      } else {
        // Default: current month ± 1
        const now = new Date();
        rangeStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        rangeEnd = new Date(now.getFullYear(), now.getMonth() + 2, 1);
      }

      const projects = await db
        .select({
          id: editorialProjects.id,
          title: editorialProjects.title,
          type: editorialProjects.type,
          status: editorialProjects.status,
          assignedTo: editorialProjects.assignedTo,
          dueDate: editorialProjects.dueDate,
          scheduledAt: editorialProjects.scheduledAt,
          publishedAt: editorialProjects.publishedAt,
          coverImage: editorialProjects.coverImage,
          tags: editorialProjects.tags,
        })
        .from(editorialProjects)
        .orderBy(desc(editorialProjects.updatedAt));

      res.json(projects);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch calendar" });
    }
  });

  // ==========================================
  // SCHEDULE
  // ==========================================

  // PATCH /api/editorial/projects/:id/schedule - Set scheduledAt
  app.patch("/api/editorial/projects/:id/schedule", requireRole("editor"), async (req: Request, res: Response) => {
    try {
      const projectId = parseInt(req.params.id);
      const { scheduledAt } = req.body;

      const [updated] = await db
        .update(editorialProjects)
        .set({
          scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
          version: sql`${editorialProjects.version} + 1`,
          updatedBy: actorOf(req).user,
          updatedAt: new Date(),
        })
        .where(eq(editorialProjects.id, projectId))
        .returning();

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to set schedule" });
    }
  });

  // ==========================================
  // WEBSCRAPER PROXY
  // Proxies to the user's local webscraper at localhost:8080
  // Used to enrich external URLs, embed links, and auto-fill OG metadata
  // ==========================================

  app.post("/api/editorial/scrape-url", requireRole("editor"), async (req: Request, res: Response) => {
    const { url, mode = "metadata" } = req.body;
    if (!url || typeof url !== "string") return res.status(400).json({ error: "url required" });

    const SCRAPER_URL = process.env.SCRAPER_URL || "http://localhost:8080";

    try {
      const target = await resolveScrapeTarget(url);

      // Quick metadata-only scan — faster than full deep-scan
      const scraperRes = await fetch(`${SCRAPER_URL}/api/deep-scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: target,
          analysis_mode: "single",
          options: { extract_metadata: true, extract_styles: false, extract_layout: false },
        }),
        // @ts-ignore node-fetch signal
        signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
      } as any);

      if (!scraperRes.ok) throw new Error(`Scraper returned ${scraperRes.status}`);
      const raw: any = await scraperRes.json();

      // Normalise the scraper output into a clean editorial metadata shape
      const meta = raw?.evidence?.metadata || raw?.metadata || {};
      const og = raw?.evidence?.open_graph || raw?.open_graph || {};

      const result = {
        title: og.title || meta.title || "",
        description: og.description || meta.description || "",
        ogImage: og.image || meta.image || "",
        author: meta.author || og.author || "",
        siteName: og.site_name || meta.site_name || "",
        canonical: meta.canonical || url,
        scraped: true,
      };

      res.json(result);
    } catch (err: any) {
      if (err instanceof BlockedUrlError) {
        return res.status(400).json({ error: err.message, scraped: false });
      }
      const isMissing = err?.code === "ECONNREFUSED";
      res.status(isMissing ? 503 : 500).json({
        error: isMissing
          ? "Webscraper is not running — start it at localhost:8080 to use this feature"
          : "Scrape failed",
        scraped: false,
      });
    }
  });
}
