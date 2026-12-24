import { db } from "./db";
import {
  shows,
  episodes,
  guides,
  heroBanners,
  mixSubmissions,
  playlistSubmissions,
  schedule,
  residentApplications,
  residents,
  admins,
  settings,
  contributors,
  episodeSubmissions,
  albumSuggestions,
  albumVotes,
  albumPicks,
  albumPickItems,
  albumSuggestionNotes,
  currentPlayback,
  EpisodeSubmission,
  InsertEpisodeSubmission,
  AlbumSuggestion,
  InsertAlbumSuggestion,
  AlbumVote,
  AlbumPick,
  InsertAlbumPick,
  AlbumPickItem,
  InsertAlbumPickItem,
  AlbumSuggestionNote,
  InsertAlbumSuggestionNote,
  CurrentPlayback,
  InsertCurrentPlayback,
  Show,
  Episode,
  Guide,
  HeroBanner,
  MixSubmission,
  PlaylistSubmission,
  Schedule,
  ResidentApplication,
  Resident,
  Admin,
  Settings,
  Contributor,
  InsertShow,
  InsertEpisode,
  InsertGuide,
  InsertHeroBanner,
  InsertMixSubmission,
  InsertPlaylistSubmission,
  InsertSchedule,
  InsertResidentApplication,
  InsertResident,
  InsertAdmin,
  InsertContributor,
} from "../shared/schema";
import { eq, and, desc, asc, or, sql, ilike, getTableColumns, type Table } from "drizzle-orm";
import { FileStorage } from "./persistentStorage";

/**
 * Keeps only real columns (some routes pass the request body straight through), never lets an
 * update change id or createdAt, and turns ISO strings into Dates for timestamp columns.
 */
function columnsOnly<T extends Table>(table: T, updates: object): Record<string, any> {
  const columns = getTableColumns(table) as Record<string, { dataType: string }>;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(updates)) {
    if (key === "id" || key === "createdAt" || value === undefined || !columns[key]) continue;
    out[key] = columns[key].dataType === "date" && typeof value === "string" ? new Date(value) : value;
  }
  return out;
}

export class DrizzleStorage extends FileStorage {
  // ─── Shows ────────────────────────────────────────────────────────────────

  async getShows(filters?: { status?: string; limit?: number }): Promise<Show[]> {
    let query = db.select().from(shows).orderBy(desc(shows.createdAt));
    const conditions: ReturnType<typeof eq>[] = [];

    if (filters?.status) {
      conditions.push(eq(shows.status, filters.status));
    }

    const results = conditions.length
      ? await db.select().from(shows).where(and(...conditions)).orderBy(desc(shows.createdAt))
      : await db.select().from(shows).orderBy(desc(shows.createdAt));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getShowById(id: number): Promise<Show | undefined> {
    const [row] = await db.select().from(shows).where(eq(shows.id, id));
    return row;
  }

  async getShowBySlug(slug: string): Promise<Show | undefined> {
    const [row] = await db.select().from(shows).where(eq(shows.slug, slug));
    return row;
  }

  async createShow(show: InsertShow): Promise<Show> {
    const [row] = await db.insert(shows).values(show).returning();
    return row;
  }

  async updateShow(id: number, updates: Partial<Show>): Promise<Show> {
    const [row] = await db.update(shows).set(updates).where(eq(shows.id, id)).returning();
    if (!row) throw new Error(`Show ${id} not found`);
    return row;
  }

  async deleteShow(id: number): Promise<void> {
    await db.delete(shows).where(eq(shows.id, id));
  }

  // ─── Episodes ─────────────────────────────────────────────────────────────

  async getEpisodes(filters?: { featured?: boolean; genre?: string; limit?: number }): Promise<Episode[]> {
    const conditions: ReturnType<typeof eq | typeof ilike>[] = [];

    if (filters?.featured !== undefined) {
      conditions.push(eq(episodes.isFeatured, filters.featured));
    }
    if (filters?.genre) {
      conditions.push(ilike(episodes.genre, `%${filters.genre}%`));
    }

    const results = conditions.length
      ? await db.select().from(episodes).where(and(...conditions)).orderBy(desc(episodes.airDate))
      : await db.select().from(episodes).orderBy(desc(episodes.airDate));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getEpisodeById(id: number): Promise<Episode | undefined> {
    const [row] = await db.select().from(episodes).where(eq(episodes.id, id));
    return row;
  }

  async createEpisode(episode: InsertEpisode): Promise<Episode> {
    const [row] = await db.insert(episodes).values(episode).returning();
    return row;
  }

  async updateEpisode(id: number, updates: Partial<Episode>): Promise<Episode> {
    const [row] = await db.update(episodes).set(updates).where(eq(episodes.id, id)).returning();
    if (!row) throw new Error(`Episode ${id} not found`);
    return row;
  }

  async deleteEpisode(id: number): Promise<void> {
    await db.delete(episodes).where(eq(episodes.id, id));
  }

  // ─── Guides ───────────────────────────────────────────────────────────────

  async getGuides(filters?: { featured?: boolean; type?: string; limit?: number }): Promise<Guide[]> {
    const conditions: ReturnType<typeof eq>[] = [];

    if (filters?.featured !== undefined) {
      conditions.push(eq(guides.isFeatured, filters.featured));
    }
    if (filters?.type) {
      conditions.push(eq(guides.guideType, filters.type));
    }

    const results = conditions.length
      ? await db.select().from(guides).where(and(...conditions)).orderBy(desc(guides.publishedAt))
      : await db.select().from(guides).orderBy(desc(guides.publishedAt));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getGuideById(id: number): Promise<Guide | undefined> {
    const [row] = await db.select().from(guides).where(eq(guides.id, id));
    return row;
  }

  async getGuideBySlug(slug: string): Promise<Guide | undefined> {
    const [row] = await db.select().from(guides).where(eq(guides.slug, slug));
    return row;
  }

  async createGuide(guide: InsertGuide): Promise<Guide> {
    const [row] = await db.insert(guides).values(guide).returning();
    return row;
  }

  async updateGuide(id: number, updates: Partial<Guide>): Promise<Guide> {
    const [row] = await db
      .update(guides)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(guides.id, id))
      .returning();
    if (!row) throw new Error(`Guide ${id} not found`);
    return row;
  }

  async deleteGuide(id: number): Promise<void> {
    await db.delete(guides).where(eq(guides.id, id));
  }

  // ─── Hero Banners ─────────────────────────────────────────────────────────

  async getHeroBanners(): Promise<HeroBanner[]> {
    return db.select().from(heroBanners).orderBy(asc(heroBanners.displayOrder));
  }

  async getActiveBanner(): Promise<HeroBanner | undefined> {
    const [row] = await db.select().from(heroBanners).where(eq(heroBanners.isActive, true));
    return row;
  }

  async getHeroBannerById(id: number): Promise<HeroBanner | undefined> {
    const [row] = await db.select().from(heroBanners).where(eq(heroBanners.id, id));
    return row;
  }

  async createHeroBanner(banner: InsertHeroBanner): Promise<HeroBanner> {
    const [row] = await db.insert(heroBanners).values(banner).returning();
    return row;
  }

  async updateHeroBanner(id: number, updates: Partial<HeroBanner>): Promise<HeroBanner> {
    const [row] = await db.update(heroBanners).set(updates).where(eq(heroBanners.id, id)).returning();
    if (!row) throw new Error(`HeroBanner ${id} not found`);
    return row;
  }

  async deleteHeroBanner(id: number): Promise<void> {
    await db.delete(heroBanners).where(eq(heroBanners.id, id));
  }

  async setActiveBanner(id: number): Promise<HeroBanner> {
    // Deactivate all banners, then activate the target one
    await db.update(heroBanners).set({ isActive: false });
    const [row] = await db.update(heroBanners).set({ isActive: true }).where(eq(heroBanners.id, id)).returning();
    if (!row) throw new Error(`HeroBanner ${id} not found`);
    return row;
  }

  // ─── Mix Submissions ──────────────────────────────────────────────────────

  async getMixSubmissions(filters?: {
    status?: string;
    genre?: string;
    limit?: number;
    featured?: boolean;
    approved?: boolean;
  }): Promise<MixSubmission[]> {
    const conditions: any[] = [];

    if (filters?.status) {
      conditions.push(eq(mixSubmissions.status, filters.status));
    }
    // For featured filter: check status === 'featured'
    if (filters?.featured !== undefined) {
      if (filters.featured) {
        conditions.push(eq(mixSubmissions.status, "featured"));
      } else {
        conditions.push(
          sql`${mixSubmissions.status} != 'featured'`
        );
      }
    }
    // For approved filter: check status === 'approved' OR status === 'featured'
    if (filters?.approved !== undefined) {
      if (filters.approved) {
        conditions.push(
          or(eq(mixSubmissions.status, "approved"), eq(mixSubmissions.status, "featured"))
        );
      } else {
        conditions.push(
          sql`${mixSubmissions.status} NOT IN ('approved', 'featured')`
        );
      }
    }
    if (filters?.genre) {
      conditions.push(ilike(mixSubmissions.genre, `%${filters.genre}%`));
    }

    const results = conditions.length
      ? await db.select().from(mixSubmissions).where(and(...conditions)).orderBy(desc(mixSubmissions.submittedAt))
      : await db.select().from(mixSubmissions).orderBy(desc(mixSubmissions.submittedAt));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getMixSubmissionById(id: number): Promise<MixSubmission | undefined> {
    const [row] = await db.select().from(mixSubmissions).where(eq(mixSubmissions.id, id));
    return row;
  }

  async getMixSubmission(id: number): Promise<MixSubmission | undefined> {
    return this.getMixSubmissionById(id);
  }

  async createMixSubmission(submission: InsertMixSubmission): Promise<MixSubmission> {
    const [row] = await db.insert(mixSubmissions).values(submission).returning();
    return row;
  }

  async updateMixSubmission(id: number, updates: Partial<MixSubmission>): Promise<MixSubmission> {
    const [row] = await db.update(mixSubmissions).set(updates).where(eq(mixSubmissions.id, id)).returning();
    if (!row) throw new Error(`MixSubmission ${id} not found`);
    return row;
  }

  async updateMixSubmissionStatus(id: number, status: string, notes?: string): Promise<MixSubmission> {
    const updateData: Partial<MixSubmission> = {
      status,
      reviewedAt: new Date(),
      reviewedBy: "Admin",
    };
    if (notes !== undefined) {
      updateData.notes = notes;
    }
    const [row] = await db.update(mixSubmissions).set(updateData).where(eq(mixSubmissions.id, id)).returning();
    if (!row) throw new Error(`MixSubmission ${id} not found`);
    return row;
  }

  async toggleMixFeature(id: number): Promise<MixSubmission> {
    const current = await this.getMixSubmissionById(id);
    if (!current) throw new Error(`MixSubmission ${id} not found`);

    // Toggle: if currently featured, drop back to approved; otherwise promote to featured
    const isFeatured = current.status === "featured";
    const newStatus = isFeatured ? "approved" : "featured";
    const newFeaturedAt = isFeatured ? null : new Date();
    const newFeaturedBool = !isFeatured;

    const [row] = await db
      .update(mixSubmissions)
      .set({
        status: newStatus,
        featured_at: newFeaturedAt,
        featured: newFeaturedBool,
      })
      .where(eq(mixSubmissions.id, id))
      .returning();
    return row;
  }

  async toggleMixApproval(id: number): Promise<MixSubmission> {
    const current = await this.getMixSubmissionById(id);
    if (!current) throw new Error(`MixSubmission ${id} not found`);

    const isApproved = current.status === "approved" || current.status === "featured";
    const newStatus = isApproved ? "pending" : "approved";
    const newApprovedAt = isApproved ? null : new Date();
    const newApprovedBool = !isApproved;

    const [row] = await db
      .update(mixSubmissions)
      .set({
        status: newStatus,
        approved_at: newApprovedAt,
        approved: newApprovedBool,
      })
      .where(eq(mixSubmissions.id, id))
      .returning();
    return row;
  }

  async deleteMixSubmission(id: number): Promise<void> {
    await db.delete(mixSubmissions).where(eq(mixSubmissions.id, id));
  }

  // ─── Playlist Submissions ─────────────────────────────────────────────────

  async getPlaylistSubmissions(filters?: {
    status?: string;
    limit?: number;
    featured?: boolean;
    approved?: boolean;
  }): Promise<PlaylistSubmission[]> {
    const conditions: any[] = [];

    if (filters?.status) {
      conditions.push(eq(playlistSubmissions.status, filters.status));
    }
    if (filters?.featured !== undefined) {
      if (filters.featured) {
        conditions.push(eq(playlistSubmissions.status, "featured"));
      } else {
        conditions.push(sql`${playlistSubmissions.status} != 'featured'`);
      }
    }
    if (filters?.approved !== undefined) {
      if (filters.approved) {
        conditions.push(
          or(eq(playlistSubmissions.status, "approved"), eq(playlistSubmissions.status, "featured"))
        );
      } else {
        conditions.push(
          sql`${playlistSubmissions.status} NOT IN ('approved', 'featured')`
        );
      }
    }

    const results = conditions.length
      ? await db
          .select()
          .from(playlistSubmissions)
          .where(and(...conditions))
          .orderBy(desc(playlistSubmissions.submittedAt))
      : await db.select().from(playlistSubmissions).orderBy(desc(playlistSubmissions.submittedAt));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getPlaylistSubmissionById(id: number): Promise<PlaylistSubmission | undefined> {
    const [row] = await db.select().from(playlistSubmissions).where(eq(playlistSubmissions.id, id));
    return row;
  }

  // Alias used in routes.ts
  async getPlaylistSubmission(id: number): Promise<PlaylistSubmission | undefined> {
    return this.getPlaylistSubmissionById(id);
  }

  async createPlaylistSubmission(submission: InsertPlaylistSubmission): Promise<PlaylistSubmission> {
    const [row] = await db.insert(playlistSubmissions).values(submission).returning();
    return row;
  }

  async updatePlaylistSubmission(id: number, updates: Partial<PlaylistSubmission>): Promise<PlaylistSubmission> {
    const [row] = await db
      .update(playlistSubmissions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(playlistSubmissions.id, id))
      .returning();
    if (!row) throw new Error(`PlaylistSubmission ${id} not found`);
    return row;
  }

  async updatePlaylistSubmissionStatus(id: number, status: string, notes?: string): Promise<PlaylistSubmission> {
    const updateData: Partial<PlaylistSubmission> = {
      status,
      reviewedAt: new Date(),
      reviewedBy: "Admin",
      updatedAt: new Date(),
    };
    if (notes !== undefined) {
      updateData.editorNotes = notes;
    }
    const [row] = await db
      .update(playlistSubmissions)
      .set(updateData)
      .where(eq(playlistSubmissions.id, id))
      .returning();
    if (!row) throw new Error(`PlaylistSubmission ${id} not found`);
    return row;
  }

  async togglePlaylistFeature(id: number): Promise<PlaylistSubmission> {
    const current = await this.getPlaylistSubmissionById(id);
    if (!current) throw new Error(`PlaylistSubmission ${id} not found`);

    const isFeatured = current.status === "featured";
    const newStatus = isFeatured ? "approved" : "featured";
    const newFeaturedAt = isFeatured ? null : new Date();

    const [row] = await db
      .update(playlistSubmissions)
      .set({ status: newStatus, featuredAt: newFeaturedAt, updatedAt: new Date() })
      .where(eq(playlistSubmissions.id, id))
      .returning();
    return row;
  }

  async togglePlaylistApproval(id: number): Promise<PlaylistSubmission> {
    const current = await this.getPlaylistSubmissionById(id);
    if (!current) throw new Error(`PlaylistSubmission ${id} not found`);

    const isApproved = current.status === "approved" || current.status === "featured";
    const newStatus = isApproved ? "pending" : "approved";
    const newApprovedAt = isApproved ? null : new Date();

    const [row] = await db
      .update(playlistSubmissions)
      .set({ status: newStatus, approvedAt: newApprovedAt, updatedAt: new Date() })
      .where(eq(playlistSubmissions.id, id))
      .returning();
    return row;
  }

  async deletePlaylistSubmission(id: number): Promise<void> {
    await db.delete(playlistSubmissions).where(eq(playlistSubmissions.id, id));
  }

  // ─── Contributors ─────────────────────────────────────────────────────────

  async getContributors(): Promise<Contributor[]> {
    return db.select().from(contributors).orderBy(asc(contributors.displayName));
  }

  async getContributorById(id: number): Promise<Contributor | undefined> {
    const [row] = await db.select().from(contributors).where(eq(contributors.id, id));
    return row;
  }

  async getContributorByHandle(handle: string): Promise<Contributor | undefined> {
    // Handle may be stored with or without @; normalise to without
    const normalised = handle.startsWith("@") ? handle.slice(1) : handle;
    const [row] = await db.select().from(contributors).where(eq(contributors.handle, normalised));
    return row;
  }

  async createContributor(contributor: InsertContributor): Promise<Contributor> {
    const [row] = await db.insert(contributors).values(contributor).returning();
    return row;
  }

  async updateContributor(id: number, updates: Partial<Contributor>): Promise<Contributor | undefined> {
    const [row] = await db.update(contributors).set(updates).where(eq(contributors.id, id)).returning();
    return row;
  }

  // ─── Residents ────────────────────────────────────────────────────────────

  async getResidents(filters?: { isActive?: boolean; limit?: number }): Promise<Resident[]> {
    const conditions: ReturnType<typeof eq>[] = [];

    if (filters?.isActive !== undefined) {
      conditions.push(eq(residents.isActive, filters.isActive));
    }

    const results = conditions.length
      ? await db.select().from(residents).where(and(...conditions)).orderBy(asc(residents.displayName))
      : await db.select().from(residents).orderBy(asc(residents.displayName));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getResidentById(id: number): Promise<Resident | undefined> {
    const [row] = await db.select().from(residents).where(eq(residents.id, id));
    return row;
  }

  async getResidentByUsername(username: string): Promise<Resident | undefined> {
    const [row] = await db.select().from(residents).where(eq(residents.username, username));
    return row;
  }

  async createResident(resident: InsertResident): Promise<Resident> {
    const [row] = await db.insert(residents).values(resident).returning();
    return row;
  }

  async updateResident(id: number, updates: Partial<Resident>): Promise<Resident> {
    const [row] = await db
      .update(residents)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(residents.id, id))
      .returning();
    if (!row) throw new Error(`Resident ${id} not found`);
    return row;
  }

  async deleteResident(id: number): Promise<void> {
    await db.delete(residents).where(eq(residents.id, id));
  }

  // ─── Episodes (schedule table) ────────────────────────────────────────────
  // Note: "schedule" is the DB table; IStorage uses getSchedule / getScheduleById etc.

  async getSchedule(filters?: { upcoming?: boolean; date?: Date; limit?: number }): Promise<Schedule[]> {
    const conditions: any[] = [];

    if (filters?.upcoming) {
      conditions.push(sql`${schedule.scheduledAt} > NOW()`);
    }
    if (filters?.date) {
      const d = filters.date;
      const start = new Date(d);
      start.setHours(0, 0, 0, 0);
      const end = new Date(d);
      end.setHours(23, 59, 59, 999);
      conditions.push(
        and(
          sql`${schedule.scheduledAt} >= ${start.toISOString()}`,
          sql`${schedule.scheduledAt} <= ${end.toISOString()}`
        )
      );
    }

    const results = conditions.length
      ? await db.select().from(schedule).where(and(...conditions)).orderBy(asc(schedule.scheduledAt))
      : await db.select().from(schedule).orderBy(asc(schedule.scheduledAt));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getScheduleById(id: number): Promise<Schedule | undefined> {
    const [row] = await db.select().from(schedule).where(eq(schedule.id, id));
    return row;
  }

  async createScheduleItem(item: InsertSchedule): Promise<Schedule> {
    const [row] = await db.insert(schedule).values(item).returning();
    return row;
  }

  async updateScheduleItem(id: number, updates: Partial<Schedule>): Promise<Schedule> {
    const [row] = await db.update(schedule).set(updates).where(eq(schedule.id, id)).returning();
    if (!row) throw new Error(`Schedule item ${id} not found`);
    return row;
  }

  async deleteScheduleItem(id: number): Promise<void> {
    await db.delete(schedule).where(eq(schedule.id, id));
  }

  // ─── Resident Applications ────────────────────────────────────────────────

  async getResidentApplications(filters?: {
    status?: string;
    priority?: string;
    limit?: number;
  }): Promise<ResidentApplication[]> {
    const conditions: ReturnType<typeof eq>[] = [];

    if (filters?.status) {
      conditions.push(eq(residentApplications.status, filters.status));
    }
    if (filters?.priority) {
      conditions.push(eq(residentApplications.priority, filters.priority));
    }

    const results = conditions.length
      ? await db
          .select()
          .from(residentApplications)
          .where(and(...conditions))
          .orderBy(desc(residentApplications.submittedAt))
      : await db.select().from(residentApplications).orderBy(desc(residentApplications.submittedAt));

    return filters?.limit ? results.slice(0, filters.limit) : results;
  }

  async getResidentApplicationById(id: number): Promise<ResidentApplication | undefined> {
    const [row] = await db.select().from(residentApplications).where(eq(residentApplications.id, id));
    return row;
  }

  async createResidentApplication(application: InsertResidentApplication): Promise<ResidentApplication> {
    const [row] = await db.insert(residentApplications).values(application).returning();
    return row;
  }

  async updateResidentApplication(id: number, updates: Partial<ResidentApplication>): Promise<ResidentApplication> {
    const [row] = await db
      .update(residentApplications)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(residentApplications.id, id))
      .returning();
    if (!row) throw new Error(`ResidentApplication ${id} not found`);
    return row;
  }

  async updateResidentApplicationStatus(
    id: number,
    status: string,
    notes?: string
  ): Promise<ResidentApplication> {
    const updateData: Partial<ResidentApplication> = {
      status,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    };
    if (notes !== undefined) {
      updateData.reviewNotes = notes;
    }
    const [row] = await db
      .update(residentApplications)
      .set(updateData)
      .where(eq(residentApplications.id, id))
      .returning();
    if (!row) throw new Error(`ResidentApplication ${id} not found`);
    return row;
  }

  async deleteResidentApplication(id: number): Promise<void> {
    await db.delete(residentApplications).where(eq(residentApplications.id, id));
  }

  // ─── Settings ─────────────────────────────────────────────────────────────

  async getSettings(): Promise<Settings[]> {
    return db.select().from(settings).orderBy(asc(settings.key));
  }

  async getSettingByKey(key: string): Promise<Settings | undefined> {
    const [row] = await db.select().from(settings).where(eq(settings.key, key));
    return row;
  }

  async upsertSetting(
    key: string,
    value: string,
    description?: string,
    isSecret?: boolean
  ): Promise<Settings> {
    const [row] = await db
      .insert(settings)
      .values({
        key,
        value,
        description: description ?? null,
        isSecret: isSecret ?? false,
      })
      .onConflictDoUpdate({
        target: settings.key,
        set: {
          value,
          description: description ?? sql`excluded.description`,
          isSecret: isSecret !== undefined ? isSecret : sql`excluded.is_secret`,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  }

  async deleteSetting(key: string): Promise<void> {
    await db.delete(settings).where(eq(settings.key, key));
  }

  // ─── Admins ───────────────────────────────────────────────────────────────

  async getAdminByUsername(username: string): Promise<Admin | undefined> {
    const [row] = await db.select().from(admins).where(eq(admins.username, username));
    return row;
  }

  async createAdmin(admin: InsertAdmin): Promise<Admin> {
    const [row] = await db.insert(admins).values(admin).returning();
    return row;
  }

  // ─── Alias: updateMixRoutingStatus ────────────────────────────────────────

  async updateMixRoutingStatus(id: number, updates: Partial<MixSubmission>): Promise<MixSubmission> {
    return this.updateMixSubmission(id, updates);
  }

  // ─── Episode submissions ──────────────────────────────────────────────────

  async getEpisodeSubmissions(filters?: { status?: string; residentId?: number; limit?: number }): Promise<EpisodeSubmission[]> {
    const query = db
      .select()
      .from(episodeSubmissions)
      .where(and(
        filters?.status ? eq(episodeSubmissions.status, filters.status) : undefined,
        filters?.residentId ? eq(episodeSubmissions.residentId, filters.residentId) : undefined,
      ))
      .orderBy(desc(episodeSubmissions.submittedAt), desc(episodeSubmissions.id));
    return filters?.limit ? query.limit(filters.limit) : query;
  }

  async getEpisodeSubmissionById(id: number): Promise<EpisodeSubmission | undefined> {
    const [row] = await db.select().from(episodeSubmissions).where(eq(episodeSubmissions.id, id));
    return row;
  }

  async createEpisodeSubmission(submission: InsertEpisodeSubmission): Promise<EpisodeSubmission> {
    const [row] = await db.insert(episodeSubmissions).values(submission).returning();
    return row;
  }

  async updateEpisodeSubmission(id: number, updates: Partial<EpisodeSubmission>): Promise<EpisodeSubmission> {
    const [row] = await db
      .update(episodeSubmissions)
      .set({ ...columnsOnly(episodeSubmissions, updates), updatedAt: new Date() })
      .where(eq(episodeSubmissions.id, id))
      .returning();
    if (!row) throw new Error("Episode submission not found");
    return row;
  }

  async deleteEpisodeSubmission(id: number): Promise<void> {
    const rows = await db.delete(episodeSubmissions).where(eq(episodeSubmissions.id, id)).returning();
    if (!rows.length) throw new Error("Episode submission not found");
  }

  // ─── Album recommendations ────────────────────────────────────────────────

  async getAlbumSuggestions(filters?: { status?: string; limit?: number }): Promise<AlbumSuggestion[]> {
    const query = db
      .select()
      .from(albumSuggestions)
      .where(filters?.status ? eq(albumSuggestions.status, filters.status) : undefined)
      .orderBy(desc(albumSuggestions.createdAt), desc(albumSuggestions.id));
    return filters?.limit ? query.limit(filters.limit) : query;
  }

  async getAlbumSuggestionById(id: number): Promise<AlbumSuggestion | undefined> {
    const [row] = await db.select().from(albumSuggestions).where(eq(albumSuggestions.id, id));
    return row;
  }

  async getAlbumSuggestion(id: number): Promise<AlbumSuggestion | undefined> {
    return this.getAlbumSuggestionById(id);
  }

  async createAlbumSuggestion(
    data: InsertAlbumSuggestion,
    mbData?: { musicbrainzId: string; releaseGroupId: string; coverArtUrl: string | null; artist: string; title: string },
    spotifyUrl?: string,
  ): Promise<AlbumSuggestion> {
    const [row] = await db
      .insert(albumSuggestions)
      .values({
        ...data,
        artist: mbData?.artist || data.artist,
        title: mbData?.title || data.title,
        musicbrainzId: mbData?.musicbrainzId || null,
        releaseGroupId: mbData?.releaseGroupId || null,
        coverArtUrl: mbData?.coverArtUrl || null,
        spotifyUrl: spotifyUrl || null,
        status: "pending",
      })
      .returning();
    return row;
  }

  async updateAlbumSuggestion(id: number, updates: Partial<AlbumSuggestion>): Promise<AlbumSuggestion> {
    const [row] = await db
      .update(albumSuggestions)
      .set(columnsOnly(albumSuggestions, updates))
      .where(eq(albumSuggestions.id, id))
      .returning();
    if (!row) throw new Error("Album suggestion not found");
    return row;
  }

  async deleteAlbumSuggestion(id: number): Promise<void> {
    await db.transaction(async tx => {
      const used = await tx.select({ id: albumPickItems.id }).from(albumPickItems).where(eq(albumPickItems.suggestionId, id));
      if (used.length) throw new Error("This album is on a list. Remove it from the list first.");
      await tx.delete(albumVotes).where(eq(albumVotes.suggestionId, id));
      await tx.delete(albumSuggestionNotes).where(eq(albumSuggestionNotes.suggestionId, id));
      const rows = await tx.delete(albumSuggestions).where(eq(albumSuggestions.id, id)).returning();
      if (!rows.length) throw new Error("Album suggestion not found");
    });
  }

  async voteOnAlbumSuggestion(suggestionId: number, voterUsername: string, value: 1 | -1): Promise<AlbumVote> {
    return db.transaction(async tx => {
      await tx.delete(albumVotes).where(and(eq(albumVotes.suggestionId, suggestionId), eq(albumVotes.voterUsername, voterUsername)));
      const [row] = await tx.insert(albumVotes).values({ suggestionId, voterUsername, value }).returning();
      return row;
    });
  }

  async getAlbumVotesForSuggestion(suggestionId: number): Promise<AlbumVote[]> {
    return db.select().from(albumVotes).where(eq(albumVotes.suggestionId, suggestionId)).orderBy(asc(albumVotes.id));
  }

  async getAlbumSuggestionsWithVotes(): Promise<Array<AlbumSuggestion & { voteCount: number; approvalCount: number; votes: AlbumVote[] }>> {
    const [suggestions, allVotes] = await Promise.all([
      db.select().from(albumSuggestions).orderBy(asc(albumSuggestions.id)),
      db.select().from(albumVotes).orderBy(asc(albumVotes.id)),
    ]);
    return suggestions.map(suggestion => {
      const votes = allVotes.filter(v => v.suggestionId === suggestion.id);
      return {
        ...suggestion,
        voteCount: votes.reduce((sum, v) => sum + v.value, 0),
        approvalCount: votes.filter(v => v.value > 0).length,
        votes,
      };
    });
  }

  async addAlbumSuggestionNote(data: InsertAlbumSuggestionNote): Promise<AlbumSuggestionNote> {
    const [row] = await db.insert(albumSuggestionNotes).values(data).returning();
    return row;
  }

  async getAlbumSuggestionNotes(suggestionId: number): Promise<AlbumSuggestionNote[]> {
    return db
      .select()
      .from(albumSuggestionNotes)
      .where(eq(albumSuggestionNotes.suggestionId, suggestionId))
      .orderBy(asc(albumSuggestionNotes.createdAt), asc(albumSuggestionNotes.id));
  }

  // ─── Album lists ──────────────────────────────────────────────────────────

  async createAlbumPick(data: InsertAlbumPick): Promise<AlbumPick> {
    const [row] = await db
      .insert(albumPicks)
      .values({ ...data, listType: data.listType || "monthly", isPublished: false })
      .returning();
    return row;
  }

  async getAlbumPickByMonth(month: string): Promise<AlbumPick | undefined> {
    const [row] = await db.select().from(albumPicks).where(eq(albumPicks.month, month));
    return row;
  }

  async getAlbumPickById(id: number): Promise<AlbumPick | undefined> {
    const [row] = await db.select().from(albumPicks).where(eq(albumPicks.id, id));
    return row;
  }

  async getPublishedAlbumPicks(): Promise<AlbumPick[]> {
    return db.select().from(albumPicks).where(eq(albumPicks.isPublished, true)).orderBy(desc(albumPicks.publishedAt), desc(albumPicks.id));
  }

  async getDraftAlbumPicks(): Promise<AlbumPick[]> {
    return db
      .select()
      .from(albumPicks)
      .where(sql`${albumPicks.isPublished} is not true`)
      .orderBy(desc(albumPicks.createdAt), desc(albumPicks.id));
  }

  async updateAlbumPick(id: number, updates: Partial<AlbumPick>): Promise<AlbumPick> {
    const [row] = await db.update(albumPicks).set(columnsOnly(albumPicks, updates)).where(eq(albumPicks.id, id)).returning();
    if (!row) throw new Error("Album pick not found");
    return row;
  }

  async publishAlbumPick(pickId: number): Promise<AlbumPick> {
    return this.updateAlbumPick(pickId, { isPublished: true, publishedAt: new Date() });
  }

  async deleteAlbumPick(pickId: number): Promise<void> {
    await db.transaction(async tx => {
      await tx.delete(albumPickItems).where(eq(albumPickItems.pickId, pickId));
      await tx.delete(albumPicks).where(eq(albumPicks.id, pickId));
    });
  }

  async addAlbumToPickDraft(data: InsertAlbumPickItem): Promise<AlbumPickItem> {
    const [row] = await db.insert(albumPickItems).values({ ...data, addedBy: data.addedBy || "" }).returning();
    return row;
  }

  async getAlbumPickItems(pickId: number): Promise<AlbumPickItem[]> {
    return db.select().from(albumPickItems).where(eq(albumPickItems.pickId, pickId)).orderBy(asc(albumPickItems.rank), asc(albumPickItems.id));
  }

  async getAlbumPickItemById(id: number): Promise<AlbumPickItem | undefined> {
    const [row] = await db.select().from(albumPickItems).where(eq(albumPickItems.id, id));
    return row;
  }

  async updateAlbumPickItem(id: number, updates: Partial<AlbumPickItem>): Promise<AlbumPickItem> {
    const [row] = await db
      .update(albumPickItems)
      .set(columnsOnly(albumPickItems, updates))
      .where(eq(albumPickItems.id, id))
      .returning();
    if (!row) throw new Error("Album pick item not found");
    return row;
  }

  async deleteAlbumPickItem(id: number): Promise<void> {
    await db.delete(albumPickItems).where(eq(albumPickItems.id, id));
  }

  async getPublishedAlbumPickWithItems(month: string): Promise<(AlbumPick & { items: Array<AlbumPickItem & { album: AlbumSuggestion }> }) | null> {
    const pick = await this.getAlbumPickByMonth(month);
    if (!pick?.isPublished) return null;
    return { ...pick, items: await this.itemsWithAlbums(pick.id) };
  }

  async getYearEndLists(): Promise<AlbumPick[]> {
    return db.select().from(albumPicks).where(eq(albumPicks.listType, "yearly")).orderBy(desc(albumPicks.createdAt), desc(albumPicks.id));
  }

  async getYearEndListBySlug(slug: string): Promise<AlbumPick | undefined> {
    const [row] = await db.select().from(albumPicks).where(and(eq(albumPicks.slug, slug), eq(albumPicks.listType, "yearly")));
    return row;
  }

  async getYearEndListWithItems(slug: string): Promise<(AlbumPick & { items: Array<AlbumPickItem & { album: AlbumSuggestion }> }) | null> {
    const pick = await this.getYearEndListBySlug(slug);
    if (!pick) return null;
    return { ...pick, items: await this.itemsWithAlbums(pick.id) };
  }

  private async itemsWithAlbums(pickId: number): Promise<Array<AlbumPickItem & { album: AlbumSuggestion }>> {
    const rows = await db
      .select({ item: albumPickItems, album: albumSuggestions })
      .from(albumPickItems)
      .innerJoin(albumSuggestions, eq(albumPickItems.suggestionId, albumSuggestions.id))
      .where(eq(albumPickItems.pickId, pickId))
      .orderBy(asc(albumPickItems.rank), asc(albumPickItems.id));
    return rows.map(r => ({ ...r.item, album: r.album }));
  }

  // ─── Now playing and likes ────────────────────────────────────────────────

  async getCurrentPlayback(): Promise<CurrentPlayback | undefined> {
    const [row] = await db.select().from(currentPlayback).where(eq(currentPlayback.id, 1));
    return row;
  }

  async updateCurrentPlayback(playback: InsertCurrentPlayback): Promise<CurrentPlayback> {
    const values = {
      title: playback.title,
      artist: playback.artist || null,
      artwork: playback.artwork || null,
      episodeId: playback.episodeId || null,
      mixId: playback.mixId || null,
      trackUrl: playback.trackUrl || null,
      isLive: playback.isLive ?? null,
      startTime: new Date(),
    };
    const [row] = await db
      .insert(currentPlayback)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: currentPlayback.id, set: values })
      .returning();
    return row;
  }

  async likePlaylistSubmission(id: number): Promise<PlaylistSubmission> {
    const [row] = await db
      .update(playlistSubmissions)
      .set({ likes: sql`coalesce(${playlistSubmissions.likes}, 0) + 1`, updatedAt: new Date() })
      .where(eq(playlistSubmissions.id, id))
      .returning();
    if (!row) throw new Error("Playlist submission not found");
    return row;
  }
}

export const storage = new DrizzleStorage();
