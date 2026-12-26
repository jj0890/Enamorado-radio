/**
 * The radio desk. A recording carries three separate facts that are never inferred from one
 * another: whether it was approved (status), whether it actually played (airedAt, set only by a
 * person), and whether it is public (archiveEpisodeId and that episode's status).
 */
import fs from "fs";
import path from "path";
import multer from "multer";
import type { Express, Request, Response } from "express";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import {
  admins, episodes, episodeSubmissions, residents, schedule, showHosts, shows, type EpisodeSubmission,
} from "../../shared/schema";
import type { StaffSession } from "../adminAuth";
import { publicFilesDir, resolveStoredFile, submissionsDir } from "../filePaths";
import { notify } from "../notifications/inbox";
import { isProducer, requireProducer, requireRadio } from "./access";
import { sendToStation, slugify, TransferBusy } from "./transfer";
import { stationSettings } from "../station/config";

const AUDIO = [".mp3", ".m4a", ".aac", ".flac", ".wav", ".ogg"];
const IMAGES = [".jpg", ".jpeg", ".png", ".webp"];
const DESK = "/admin/radio";

const text = (max: number) => z.string().trim().max(max).nullish().transform(v => (v === undefined ? undefined : v || null));
const link = text(2000).refine(v => !v || /^(https?:\/\/|\/(?!\/))/i.test(v), "Use a link starting with https://");
const when = z.coerce.date({ invalid_type_error: "Enter a date and time" });

const programme = z.object({
  title: z.string().trim().min(1, "Name the programme").max(100),
  description: text(1000), genre: text(60), artworkUrl: link,
});
const slot = z.object({
  showId: z.number().int().positive(),
  startsAt: when,
  durationMinutes: z.number().int().min(5).max(720).default(60),
  format: z.enum(["prerecorded", "live"]).default("prerecorded"),
});
const details = z.object({
  title: z.string().trim().min(1, "Give the episode a title").max(200),
  description: text(2000),
  broadcastDate: when.nullable().optional(),
  guests: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  tracklist: z.array(z.object({
    time: z.string().trim().max(9).regex(/^(\d{1,2}:)?\d{1,2}:\d{2}$|^$/, "Write times as 12:30 or 1:02:30").optional(),
    artist: z.string().trim().max(200),
    title: z.string().trim().min(1).max(200),
  })).max(200).optional(),
  artworkCredit: text(200),
  coverArtUrl: link,
  rightsNotes: text(3000),
  rightsConfirmed: z.boolean().optional(),
  duration: z.number().int().min(0).max(43200).optional(), // seconds, read from the file by the browser
});
const started = details.extend({
  showId: z.number().int().positive(),
  slotId: z.number().int().positive().nullable().optional(),
  format: z.enum(["prerecorded", "live"]).default("prerecorded"),
});

class Refused extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const me = (req: Request) => (req as any).admin as StaffSession;
const id = (req: Request) => Number(req.params.id) || 0;
function parse<S extends z.ZodTypeAny>(shape: S, body: unknown): z.output<S> {
  const result = shape.safeParse(body);
  if (!result.success) throw new Refused(400, result.error.issues[0].message);
  return result.data;
}
/** Answers a Refused with its message; anything else is a fault worth logging. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof Refused) return res.status(error.status).json({ error: error.message });
    console.error("[radio]", error);
    res.status(500).json({ error: "Something went wrong. Nothing was changed." });
  }
};

const hostedShows = async (adminId: number) =>
  (await db.select().from(showHosts).where(eq(showHosts.adminId, adminId))).map(h => h.showId);

/**
 * The resident profile this account signs in for, while that profile is switched on. Work sent
 * from the old resident pages carries only the profile's id.
 */
async function residentOf(account: StaffSession) {
  if (!account.residentId) return null;
  const [profile] = await db.select().from(residents).where(eq(residents.id, account.residentId));
  return profile && profile.isActive !== false ? profile : null;
}

/** A DJ reaches a recording through a programme they currently host, or their resident profile. */
async function reachable(req: Request): Promise<EpisodeSubmission> {
  const [row] = await db.select().from(episodeSubmissions).where(eq(episodeSubmissions.id, id(req)));
  const account = me(req);
  const allowed = row && (isProducer(account)
    || (row.showId !== null && (await hostedShows(account.id)).includes(row.showId))
    || (row.residentId !== null && row.residentId === (await residentOf(account))?.id));
  // The same answer for "not yours" and "does not exist"
  if (!allowed) throw new Refused(404, "Recording not found");
  return row;
}

/** Hosts change their recording until they send it, and again if asked to. */
function assertEditable(req: Request, row: EpisodeSubmission) {
  if (!isProducer(me(req)) && !["draft", "changes-requested"].includes(row.status)) {
    throw new Refused(423, "This recording is with the producers and can't be changed right now");
  }
}

/** Moves a recording on only if nobody else has moved it since it was read. */
async function move(row: EpisodeSubmission, changes: Partial<EpisodeSubmission>) {
  const [updated] = await db.update(episodeSubmissions).set({ ...changes, updatedAt: new Date() })
    .where(and(eq(episodeSubmissions.id, row.id), eq(episodeSubmissions.status, row.status))).returning();
  if (!updated) throw new Refused(409, "Someone else just changed this recording. Reload and try again.");
  return updated;
}

/** The server's file locations never leave it; private notes stay with producers. */
/** The episode page reads seconds; hosts type "12:30". */
function publicTracklist(tracks: unknown): string | null {
  if (!Array.isArray(tracks) || !tracks.length) return null;
  return JSON.stringify(tracks.map(({ time, artist, title }) => ({
    artist, title, ...(time ? { timestamp: String(time).split(":").reduce((total, part) => total * 60 + Number(part), 0) } : {}),
  })));
}

export function submissionView(row: EpisodeSubmission, producer: boolean) {
  const { audioFilePath, coverArtPath, azuracastMediaPath, azuracastFileId, azuracastPlaylistId, adminNotes, transferError, ...rest } = row;
  return { ...rest, hasAudio: !!audioFilePath, ...(producer ? { adminNotes, transferError, onStation: !!azuracastMediaPath } : {}) };
}

const slotFor = async (submissionId: number) =>
  (await db.select().from(schedule).where(eq(schedule.submissionId, submissionId)))[0];

/** Who to tell about a recording: whoever sent it, or the account of the resident who did. */
async function submitterId(row: EpisodeSubmission) {
  if (row.submittedBy || !row.residentId) return row.submittedBy;
  const [account] = await db.select().from(admins).where(and(eq(admins.residentId, row.residentId), eq(admins.active, true)));
  return account?.id ?? null;
}

function uploader(kinds: string[], destination: string, megabytes: number) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, done) => { fs.mkdirSync(destination, { recursive: true }); done(null, destination); },
      filename: (_req, file, done) =>
        done(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: megabytes * 1024 * 1024 },
    fileFilter: (_req, file, done) => done(null, kinds.includes(path.extname(file.originalname).toLowerCase())),
  }).single("file");
}
/** Runs after the permission checks, so nothing is written for someone who may not upload. */
const receive = (upload: ReturnType<typeof uploader>, req: Request, res: Response) =>
  new Promise<Express.Multer.File>((resolve, reject) => upload(req, res, (error: any) => {
    if (error) return reject(new Refused(400, error.code === "LIMIT_FILE_SIZE" ? "That file is too large" : "The upload failed"));
    if (!req.file) return reject(new Refused(400, "That file type isn't accepted"));
    resolve(req.file);
  }));

const audioUpload = uploader(AUDIO, submissionsDir, 500);
const artworkUpload = uploader(IMAGES, path.join(publicFilesDir, "artwork"), 10);

export function registerRadioDesk(app: Express) {
  app.get("/api/studio", requireRadio, handle(async (req, res) => {
    const account = me(req);
    const producer = isProducer(account);
    const mine = producer ? null : await hostedShows(account.id);
    const profile = await residentOf(account);
    const own = (column: typeof shows.id | typeof episodeSubmissions.showId | typeof schedule.showId) =>
      mine === null ? undefined : inArray(column, mine.concat(0));
    const ownWork = (table: typeof episodeSubmissions | typeof schedule) =>
      mine === null || !profile ? own(table.showId) : or(own(table.showId), eq(table.residentId, profile.id));

    const [programmes, links, people, slots, submissions] = await Promise.all([
      db.select().from(shows).where(own(shows.id)).orderBy(asc(shows.title)),
      db.select().from(showHosts),
      db.select().from(admins),
      db.select().from(schedule).where(and(ownWork(schedule), mine === null ? undefined : or(eq(schedule.status, "scheduled"), eq(schedule.status, "completed"))))
        .orderBy(asc(schedule.scheduledAt)),
      db.select().from(episodeSubmissions).where(ownWork(episodeSubmissions)).orderBy(desc(episodeSubmissions.id)).limit(200),
    ]);
    const archived = submissions.map(s => s.archiveEpisodeId).filter((v): v is number => v !== null);
    const public_ = new Set(archived.length
      ? (await db.select().from(episodes).where(inArray(episodes.id, archived))).filter(e => e.status === "published").map(e => e.id)
      : []);
    const name = (a: typeof people[number]) => a.displayName || a.username;

    res.json({
      me: { id: account.id, producer },
      station: { mode: stationSettings().mode, refusal: stationSettings().refusal },
      programmes: programmes.map(show => ({
        ...show,
        hosts: links.filter(l => l.showId === show.id)
          .map(l => people.find(p => p.id === l.adminId)).filter(p => !!p)
          .map(p => ({ id: p!.id, name: name(p!), active: p!.active })),
      })),
      slots,
      submissions: submissions.map(s => ({ ...submissionView(s, producer), published: public_.has(s.archiveEpisodeId!) })),
      people: producer
        ? people.filter(p => p.active && (p.radioRole || p.role === "admin")).map(p => ({ id: p.id, name: name(p), radioRole: p.radioRole }))
        : [],
      // Their own live-streaming details, and nobody else's
      streaming: profile && {
        username: profile.azuracastUsername, password: profile.azuracastPassword,
        mountPoint: profile.mountPoint, canGoLive: profile.canGoLive !== false,
      },
    });
  }));

  // ── Programmes and the timetable ──────────────────────────────────────────
  app.post("/api/studio/programmes", requireProducer, handle(async (req, res) => {
    const input = parse(programme, req.body);
    const base = slugify(input.title);
    const taken = new Set((await db.select({ slug: shows.slug }).from(shows)).map(s => s.slug));
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    const [show] = await db.insert(shows).values({ ...input, slug }).returning();
    res.status(201).json(show);
  }));

  // A host may describe their own programme; only producers rename or retire one
  app.patch("/api/studio/programmes/:id", requireRadio, handle(async (req, res) => {
    const producer = isProducer(me(req));
    if (!producer && !(await hostedShows(me(req).id)).includes(id(req))) throw new Refused(404, "Programme not found");
    const allowed = producer
      ? programme.partial().extend({ status: z.enum(["active", "archived"]).optional() })
      : programme.pick({ description: true, genre: true, artworkUrl: true });
    const [show] = await db.update(shows).set({ ...parse(allowed, req.body), updatedAt: new Date() })
      .where(eq(shows.id, id(req))).returning();
    if (!show) throw new Refused(404, "Programme not found");
    res.json(show);
  }));

  app.put("/api/studio/programmes/:id/hosts", requireProducer, handle(async (req, res) => {
    const { adminIds } = parse(z.object({ adminIds: z.array(z.number().int().positive()).max(10) }), req.body);
    const [show] = await db.select().from(shows).where(eq(shows.id, id(req)));
    if (!show) throw new Refused(404, "Programme not found");
    const chosen = adminIds.length
      ? await db.select().from(admins).where(and(inArray(admins.id, adminIds), eq(admins.active, true)))
      : [];
    if (chosen.length !== new Set(adminIds).size || chosen.some(a => !a.radioRole && a.role !== "admin")) {
      throw new Refused(400, "Hosts need an active account with a radio role");
    }
    const before = (await db.select().from(showHosts).where(eq(showHosts.showId, show.id))).map(h => h.adminId);
    await db.delete(showHosts).where(eq(showHosts.showId, show.id));
    if (chosen.length) {
      await db.insert(showHosts).values(chosen.map(a => ({ showId: show.id, adminId: a.id })));
      await db.update(shows).set({ hostName: chosen.map(a => a.displayName || a.username).join(" & ") }).where(eq(shows.id, show.id));
    }
    await notify(db, {
      to: chosen.map(a => a.id).filter(a => !before.includes(a)), actorId: me(req).id, type: "assigned",
      message: `You're now hosting "${show.title}"`, link: DESK,
    });
    res.json({ ok: true });
  }));

  app.post("/api/studio/slots", requireProducer, handle(async (req, res) => {
    const input = parse(slot, req.body);
    if (input.startsAt <= new Date()) throw new Refused(400, "Choose a time in the future");
    const [show] = await db.select().from(shows).where(eq(shows.id, input.showId));
    if (!show) throw new Refused(404, "Programme not found");
    const [created] = await db.insert(schedule).values({
      title: show.title, hostName: show.hostName || "Enamorado Radio", showId: show.id,
      scheduledAt: input.startsAt, duration: input.durationMinutes, format: input.format,
    }).returning();
    const assigned = await db.select().from(showHosts).where(eq(showHosts.showId, show.id));
    await notify(db, {
      to: assigned.map(h => h.adminId), actorId: me(req).id, type: "assigned",
      message: `"${show.title}" has a ${input.format} broadcast on ${input.startsAt.toLocaleDateString("en-US", { dateStyle: "medium" })}`, link: DESK,
    });
    res.status(201).json(created);
  }));

  app.delete("/api/studio/slots/:id", requireProducer, handle(async (req, res) => {
    const [row] = await db.select().from(schedule).where(eq(schedule.id, id(req)));
    if (!row) throw new Refused(404, "Broadcast not found");
    if (row.status === "completed") throw new Refused(409, "That broadcast already happened");
    await db.update(schedule).set({ status: "cancelled" }).where(eq(schedule.id, row.id));
    res.json({ ok: true });
  }));

  // ── Recordings ────────────────────────────────────────────────────────────
  app.post("/api/studio/submissions", requireRadio, handle(async (req, res) => {
    const account = me(req);
    const { slotId, ...input } = parse(started, req.body);
    if (!isProducer(account) && !(await hostedShows(account.id)).includes(input.showId)) throw new Refused(404, "Programme not found");
    const [show] = await db.select().from(shows).where(eq(shows.id, input.showId));
    if (!show) throw new Refused(404, "Programme not found");

    let chosen: typeof schedule.$inferSelect | undefined;
    if (slotId) {
      [chosen] = await db.select().from(schedule).where(and(eq(schedule.id, slotId), eq(schedule.showId, show.id)));
      if (!chosen || chosen.status !== "scheduled") throw new Refused(400, "That broadcast isn't open for this programme");
      if (chosen.submissionId) throw new Refused(409, "That broadcast already has a submission");
    }
    const [created] = await db.insert(episodeSubmissions).values({
      ...input,
      format: (chosen?.format as string) ?? input.format,
      broadcastDate: input.broadcastDate ?? chosen?.scheduledAt ?? null,
      showId: show.id, seriesTitle: show.title, genre: show.genre || "Radio",
      residentName: account.displayName, submittedBy: account.id, residentId: (await residentOf(account))?.id ?? null, status: "draft",
    }).returning();
    if (chosen) await db.update(schedule).set({ submissionId: created.id }).where(eq(schedule.id, chosen.id));
    res.status(201).json(submissionView(created, isProducer(account)));
  }));

  app.patch("/api/studio/submissions/:id", requireRadio, handle(async (req, res) => {
    const row = await reachable(req);
    assertEditable(req, row);
    const updated = await move(row, parse(details.partial(), req.body));
    res.json(submissionView(updated, isProducer(me(req))));
  }));

  app.post("/api/studio/submissions/:id/audio", requireRadio, handle(async (req, res) => {
    const row = await reachable(req);
    // A live show's recording arrives after it has been approved or has already played
    const liveRecording = row.format === "live" && !row.archiveEpisodeId && ["approved", "aired"].includes(row.status);
    if (!liveRecording) assertEditable(req, row);
    if (row.status === "scheduled") throw new Refused(409, "Take it off the timetable before replacing the recording");
    const file = await receive(audioUpload, req, res);
    const updated = await move(row, {
      audioFilePath: file.path, audioFileName: path.basename(file.originalname), audioFileSize: file.size,
      // A new recording has to be sent to the station afresh
      azuracastMediaPath: null, azuracastFileId: null, azuracastPlaylistId: null, uploadedToAzuracastAt: null, transferError: null,
    });
    res.json(submissionView(updated, isProducer(me(req))));
  }));

  app.post("/api/studio/submissions/:id/artwork", requireRadio, handle(async (req, res) => {
    const row = await reachable(req);
    assertEditable(req, row);
    const file = await receive(artworkUpload, req, res);
    const updated = await move(row, { coverArtUrl: `/artwork/${file.filename}` });
    res.json(submissionView(updated, isProducer(me(req))));
  }));

  app.get("/api/studio/submissions/:id/audio", requireRadio, handle(async (req, res) => {
    const row = await reachable(req);
    const file = row.audioFilePath && resolveStoredFile(row.audioFilePath);
    if (!file || !fs.existsSync(file)) throw new Refused(404, "No recording has been uploaded");
    res.sendFile(path.resolve(file), { headers: { "Cache-Control": "private, no-store" } });
  }));

  app.post("/api/studio/submissions/:id/submit", requireRadio, handle(async (req, res) => {
    const row = await reachable(req);
    if (!["draft", "changes-requested"].includes(row.status)) throw new Refused(409, "This has already been sent to the producers");
    const missing = [
      !row.broadcastDate && "a broadcast date",
      !row.description && "a description",
      row.format !== "live" && !row.audioFilePath && "the recording",
      !row.rightsConfirmed && "your confirmation that you have the permissions you need",
    ].filter(Boolean);
    if (missing.length) throw new Refused(400, `Before sending, add ${missing.join(", ")}`);
    const updated = await move(row, { status: "pending", submittedAt: new Date() });
    await notify(db, {
      to: "producers", actorId: me(req).id, type: "review",
      message: `${me(req).displayName} sent "${row.title}" for approval`, link: DESK,
    });
    res.json(submissionView(updated, isProducer(me(req))));
  }));

  app.post("/api/studio/submissions/:id/review", requireProducer, handle(async (req, res) => {
    const row = await reachable(req);
    const { decision, feedback } = parse(z.object({
      decision: z.enum(["approve", "changes", "reject"]), feedback: text(2000),
    }), req.body);
    if (row.status !== "pending") throw new Refused(409, "Only a recording waiting for approval can be reviewed");
    if (decision !== "approve" && !feedback) throw new Refused(400, "Say what needs to change");
    // The older resident page can't reopen a submission, so a change request would strand it
    if (decision === "changes" && !(await submitterId(row))) throw new Refused(409, "Sent from the resident page: approve it, or decline it with a reason");
    const status = { approve: "approved", changes: "changes-requested", reject: "rejected" }[decision];
    const updated = await move(row, {
      status, feedback: decision === "approve" ? null : feedback,
      rejectionReason: decision === "reject" ? feedback : null,
      reviewedAt: new Date(), reviewedBy: me(req).user,
    });
    const outcome = { approve: "was approved", changes: "needs changes", reject: "was not accepted" }[decision];
    await notify(db, { to: [await submitterId(row)], actorId: me(req).id, type: "feedback", message: `"${row.title}" ${outcome}`, link: DESK });
    res.json(submissionView(updated, true));
  }));

  // Sends an approved recording to the station. Safe to press again after a failure.
  app.post("/api/studio/submissions/:id/schedule", requireProducer, handle(async (req, res) => {
    const row = await reachable(req);
    if (row.status !== "approved") throw new Refused(409, "Only an approved recording can be scheduled");
    if (row.format === "live") throw new Refused(409, "A live show isn't sent to the station in advance");
    const booked = await slotFor(row.id);
    const input = parse(z.object({ airDate: when.optional(), durationMinutes: z.number().int().min(5).max(720).optional() }), req.body ?? {});
    const airDate = input.airDate ?? booked?.scheduledAt;
    if (!airDate || airDate <= new Date()) throw new Refused(400, "Choose an air time in the future");
    const minutes = input.durationMinutes ?? booked?.duration ?? 60;
    const { refusal } = stationSettings();
    if (refusal) throw new Refused(503, refusal);

    try {
      const updated = await sendToStation(row, airDate, minutes * 60);
      if (booked) {
        await db.update(schedule).set({ scheduledAt: airDate, duration: minutes, status: "scheduled" }).where(eq(schedule.id, booked.id));
      } else {
        await db.insert(schedule).values({
          title: row.seriesTitle || row.title, hostName: row.residentName, showId: row.showId, submissionId: row.id,
          scheduledAt: airDate, duration: minutes, format: row.format,
        });
      }
      res.json(submissionView(updated, true));
    } catch (error) {
      if (error instanceof TransferBusy) throw new Refused(409, error.message);
      throw new Refused(502, `The station didn't accept it: ${(error as Error).message.replace(/\.$/, "")}. Nothing was marked as scheduled.`);
    }
  }));

  // Only a person can say a show went out
  app.post("/api/studio/submissions/:id/confirm-aired", requireProducer, handle(async (req, res) => {
    const row = await reachable(req);
    const booked = await slotFor(row.id);
    const ready = row.format === "live" ? "approved" : "scheduled";
    if (row.status !== ready) throw new Refused(409, `Only a ${ready} ${row.format} show can be confirmed as aired`);
    const startsAt = booked?.scheduledAt ?? row.scheduledAirDate;
    if (!startsAt || startsAt > new Date()) throw new Refused(409, "Its air time hasn't arrived yet");
    const updated = await move(row, { status: "aired", airedAt: startsAt, scheduledAirDate: startsAt, airedConfirmedBy: me(req).user });
    if (booked) await db.update(schedule).set({ status: "completed", liveStatus: "completed" }).where(eq(schedule.id, booked.id));
    await notify(db, { to: [await submitterId(row)], actorId: me(req).id, type: "published", message: `"${row.title}" was confirmed as aired`, link: DESK });
    res.json(submissionView(updated, true));
  }));

  app.post("/api/studio/submissions/:id/did-not-air", requireProducer, handle(async (req, res) => {
    const row = await reachable(req);
    if (row.status !== "scheduled") throw new Refused(409, "Only a scheduled show can be marked as not aired");
    // The file stays on the station, so choosing a new time doesn't upload it again
    const updated = await move(row, { status: "approved", scheduledAirDate: null });
    res.json(submissionView(updated, true));
  }));

  app.post("/api/studio/submissions/:id/publish", requireProducer, handle(async (req, res) => {
    const row = await reachable(req);
    if (row.status !== "aired") throw new Refused(409, "Confirm it aired before publishing it to the archive");
    if (!row.audioFilePath) throw new Refused(409, "Upload the recording first");
    if (!row.rightsConfirmed) throw new Refused(409, "The host hasn't confirmed the permissions for this recording");
    const show = row.showId ? (await db.select().from(shows).where(eq(shows.id, row.showId)))[0] : undefined;
    const fields = {
      title: row.title, description: row.description, hostName: row.residentName, hostId: await submitterId(row),
      seriesTitle: show?.title ?? row.seriesTitle, showId: row.showId, guests: row.guests,
      airDate: row.airedAt!, duration: row.duration ?? 0, genre: row.genre, tags: row.tags,
      artworkUrl: row.coverArtUrl ?? show?.artworkUrl, artworkCredit: row.artworkCredit,
      tracklist: publicTracklist(row.tracklist), status: "published",
    };
    // One episode per recording, however many times this is pressed
    let episodeId = row.archiveEpisodeId;
    if (episodeId) {
      await db.update(episodes).set(fields).where(eq(episodes.id, episodeId));
    } else {
      const [made] = await db.insert(episodes).values({ ...fields, audioUrl: "" }).returning();
      episodeId = made.id;
      await db.update(episodes).set({ audioUrl: `/api/episodes/${made.id}/audio` }).where(eq(episodes.id, made.id));
      await move(row, { archiveEpisodeId: made.id });
    }
    await notify(db, { to: [await submitterId(row)], actorId: me(req).id, type: "published", message: `"${row.title}" is in the archive`, link: `/episode/${episodeId}` });
    res.json({ episodeId });
  }));

  app.post("/api/studio/submissions/:id/unpublish", requireProducer, handle(async (req, res) => {
    const row = await reachable(req);
    if (row.archiveEpisodeId) await db.update(episodes).set({ status: "draft" }).where(eq(episodes.id, row.archiveEpisodeId));
    res.json({ ok: true });
  }));

  // Archive audio, served only while its episode is public
  app.get("/api/episodes/:id/audio", handle(async (req, res) => {
    const [found] = await db.select({ file: episodeSubmissions.audioFilePath, status: episodes.status })
      .from(episodeSubmissions).innerJoin(episodes, eq(episodes.id, episodeSubmissions.archiveEpisodeId))
      .where(eq(episodes.id, id(req)));
    const file = found?.file && resolveStoredFile(found.file);
    if (!file || found.status !== "published" || !fs.existsSync(file)) throw new Refused(404, "Not found");
    res.sendFile(path.resolve(file));
  }));
}
