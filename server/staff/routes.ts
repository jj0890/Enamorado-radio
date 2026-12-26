import { createHash, randomBytes } from "crypto";
import type { Express, Request, Response } from "express";
import { and, asc, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { admins, residents, showHosts, shows, staffNotifications, staffTokens, type Admin } from "../../shared/schema";
import { slugify } from "../radio/transfer";
import { requireRole } from "../roleAuth";
import { limitAttempts } from "../loginLimit";
import { setSessionCookie, type StaffSession } from "../adminAuth";
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH, NO_PASSWORD } from "./passwords";

const LINK_HOURS = { invite: 72, reset: 2 } as const;
const STAFF_ROLES = ["admin", "editor", "contributor", "viewer"] as const; // viewer: no editorial access
const radioRole = z.enum(["producer", "dj"]).nullable().optional();

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform(v => (v === undefined ? undefined : v || null));
const webAddress = optionalText(2000).refine(v => !v || /^(https?:\/\/|\/(?!\/))/i.test(v), "Use a link starting with https://");

const profileFields = {
  displayName: z.string().trim().min(1, "Enter a name").max(80).optional(),
  email: optionalText(200).refine(v => !v || v.includes("@"), "Enter a valid email address"),
};
const newStaff = z.object({
  username: z.string().trim().regex(/^[A-Za-z0-9._-]{3,32}$/, "Usernames are 3–32 letters, numbers, dots, dashes or underscores"),
  role: z.enum(STAFF_ROLES),
  radioRole,
  ...profileFields,
  displayName: z.string().trim().min(1, "Enter a name").max(80),
});
const staffChanges = z.object({
  role: z.enum(STAFF_ROLES).optional(), radioRole, active: z.boolean().optional(),
  residentId: z.number().int().positive().nullable().optional(), ...profileFields,
});
const residentInvite = z.object({ username: newStaff.shape.username.optional() });
const ownProfile = z.object({ ...profileFields, bio: optionalText(600), avatarUrl: webAddress });
const newPassword = z.string().trim()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`).max(200);

function parse<S extends z.ZodTypeAny>(schema: S, body: unknown, res: Response): z.output<S> | null {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  res.status(400).json({ error: result.error.issues[0].message });
  return null;
}

/** What an administrator sees. The stored password never leaves the server. */
function accountView(a: Admin) {
  return {
    id: a.id,
    username: a.username,
    displayName: a.displayName || a.username,
    email: a.email,
    role: a.role,
    radioRole: a.radioRole,
    residentId: a.residentId,
    status: !a.active ? "deactivated" : a.password === NO_PASSWORD ? "invited" : "active",
    createdAt: a.createdAt,
  };
}

/** Replaces any unused link for the account with a new single-use one. */
async function issueLink(account: Admin) {
  const purpose = account.password === NO_PASSWORD ? "invite" : "reset";
  const token = randomBytes(32).toString("base64url");
  await db.delete(staffTokens).where(and(eq(staffTokens.adminId, account.id), isNull(staffTokens.usedAt)));
  await db.insert(staffTokens).values({
    adminId: account.id,
    tokenHash: hashToken(token),
    purpose,
    expiresAt: new Date(Date.now() + LINK_HOURS[purpose] * 3600_000),
  });
  // The secret sits after "#", so browsers never send it in a request line or a referrer
  return { path: `/staff/setup#token=${token}`, purpose, expiresInHours: LINK_HOURS[purpose] };
}

const usableToken = (token: string) => and(
  eq(staffTokens.tokenHash, hashToken(token)), isNull(staffTokens.usedAt), gt(staffTokens.expiresAt, new Date()));

const findAccount = async (id: number) => (await db.select().from(admins).where(eq(admins.id, id)))[0];
const EXPIRED = "This link has expired or was already used. Ask an administrator for a new one.";

export function registerStaffRoutes(app: Express) {
  // ── Own profile and password ──────────────────────────────────────────────
  const me = (req: Request) => (req as any).admin as StaffSession;
  const profileView = (a: Admin) => ({ ...accountView(a), bio: a.bio, avatarUrl: a.avatarUrl });

  app.get("/api/staff/me", requireRole("viewer"), async (req, res) => {
    res.json(profileView(await findAccount(me(req).id)));
  });

  app.patch("/api/staff/me", requireRole("viewer"), async (req, res) => {
    const changes = parse(ownProfile, req.body, res);
    if (!changes) return;
    const [updated] = await db.update(admins).set(changes).where(eq(admins.id, me(req).id)).returning();
    res.json(profileView(updated));
  });

  app.post("/api/staff/me/password", requireRole("viewer"), limitAttempts("password", req => (req as any).admin?.id), async (req, res) => {
    const password = parse(newPassword, req.body?.newPassword, res);
    if (!password) return;
    const account = await findAccount(me(req).id);
    if (!(await verifyPassword(String(req.body?.currentPassword ?? ""), account.password))) {
      return res.status(400).json({ error: "Your current password is not right" });
    }
    const [updated] = await db.update(admins)
      .set({ password: await hashPassword(password), sessionVersion: account.sessionVersion + 1 })
      .where(eq(admins.id, account.id)).returning();
    setSessionCookie(res, updated); // stay signed in here; every other session ends
    res.json({ ok: true });
  });

  // ── Own notifications ─────────────────────────────────────────────────────
  app.get("/api/staff/notifications", requireRole("viewer"), async (req, res) => {
    const mine = eq(staffNotifications.adminId, me(req).id);
    const items = await db.select().from(staffNotifications).where(mine).orderBy(desc(staffNotifications.id)).limit(30);
    const [{ unread }] = await db.select({ unread: sql<number>`count(*)::int` }).from(staffNotifications)
      .where(and(mine, isNull(staffNotifications.readAt)));
    res.json({ unread, items });
  });

  app.post("/api/staff/notifications/read", requireRole("viewer"), async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    await db.update(staffNotifications).set({ readAt: new Date() }).where(and(
      eq(staffNotifications.adminId, me(req).id), isNull(staffNotifications.readAt),
      ids ? inArray(staffNotifications.id, ids.concat(0)) : undefined));
    res.json({ ok: true });
  });

  // ── Choosing a password from a one-time link (no sign-in) ─────────────────
  app.post("/api/staff/setup/check", limitAttempts("setup-check"), async (req, res) => {
    const [row] = await db.select({ username: admins.username, purpose: staffTokens.purpose })
      .from(staffTokens).innerJoin(admins, eq(admins.id, staffTokens.adminId))
      .where(and(usableToken(String(req.body?.token ?? "")), eq(admins.active, true)));
    if (!row) return res.status(410).json({ error: EXPIRED });
    res.json(row);
  });

  app.post("/api/staff/setup", limitAttempts("setup"), async (req, res) => {
    const password = parse(newPassword, req.body?.password, res);
    if (!password) return;
    const hashed = await hashPassword(password);
    // Claiming the link and using it are one statement, so it works exactly once
    const [claimed] = await db.update(staffTokens).set({ usedAt: new Date() })
      .where(usableToken(String(req.body?.token ?? ""))).returning();
    const account = claimed && await findAccount(claimed.adminId);
    if (!account || !account.active) return res.status(410).json({ error: EXPIRED });
    await db.update(admins)
      .set({ password: hashed, sessionVersion: account.sessionVersion + 1 })
      .where(eq(admins.id, account.id));
    res.json({ username: account.username });
  });

  // ── Names an editor can assign work to. No private details. ───────────────
  app.get("/api/staff/assignable", requireRole("editor"), async (_req, res) => {
    const rows = await db.select().from(admins).where(eq(admins.active, true)).orderBy(asc(admins.username));
    res.json(rows.filter(a => a.role !== "viewer").map(a => ({
      id: a.id, username: a.username, displayName: a.displayName || a.username, role: a.role,
    })));
  });

  // ── Managing accounts (administrators) ────────────────────────────────────
  app.get("/api/staff", requireRole("admin"), async (_req, res) => {
    const rows = await db.select().from(admins).orderBy(asc(admins.id));
    res.json(rows.map(accountView));
  });

  app.post("/api/staff", requireRole("admin"), async (req, res) => {
    const input = parse(newStaff, req.body, res);
    if (!input) return;
    const everyone = await db.select({ username: admins.username }).from(admins);
    if (everyone.some(a => a.username.toLowerCase() === input.username.toLowerCase())) {
      return res.status(409).json({ error: "That username is taken" });
    }
    const [account] = await db.insert(admins).values({ ...input, password: NO_PASSWORD }).returning();
    res.status(201).json({ account: accountView(account), link: await issueLink(account) });
  });

  // ── Moving residents onto staff accounts ──────────────────────────────────
  app.get("/api/staff/residents", requireRole("admin"), async (_req, res) => {
    const [profiles, accounts] = await Promise.all([
      db.select().from(residents).orderBy(asc(residents.id)),
      db.select().from(admins),
    ]);
    res.json(profiles.map(p => {
      const account = accounts.find(a => a.residentId === p.id);
      // Named fields only: the profile also holds passwords
      return {
        id: p.id, username: p.username, displayName: p.displayName, showTitle: p.showTitle,
        isActive: p.isActive !== false, account: account ? accountView(account) : null,
      };
    }));
  });

  app.post("/api/staff/residents/:id/invite", requireRole("admin"), async (req, res) => {
    const input = parse(residentInvite, req.body ?? {}, res);
    if (!input) return;
    const [profile] = await db.select().from(residents).where(eq(residents.id, Number(req.params.id) || 0));
    if (!profile) return res.status(404).json({ error: "Resident profile not found" });
    if (profile.isActive === false) return res.status(400).json({ error: "This resident profile is switched off" });

    const everyone = await db.select().from(admins);
    if (everyone.some(a => a.residentId === profile.id)) return res.status(409).json({ error: "This resident already has an account" });
    const username = input.username ?? profile.username;
    if (!newStaff.shape.username.safeParse(username).success) {
      return res.status(400).json({ error: "Choose a username: 3–32 letters, numbers, dots, dashes or underscores" });
    }
    if (everyone.some(a => a.username.toLowerCase() === username.toLowerCase())) {
      return res.status(409).json({ error: `"${username}" is taken. Choose another username, or link the existing account.` });
    }

    const account = await db.transaction(async tx => {
      const [made] = await tx.insert(admins).values({
        username, password: NO_PASSWORD, role: "viewer", radioRole: "dj", residentId: profile.id,
        displayName: profile.displayName, email: profile.email,
      }).returning();
      // Their show becomes a programme they host, so they can keep submitting to it
      const title = profile.showTitle?.trim();
      if (title) {
        const all = await tx.select().from(shows);
        let show = all.find(x => x.title.toLowerCase() === title.toLowerCase());
        if (!show) {
          const slug = all.some(x => x.slug === slugify(title)) ? `${slugify(title)}-${profile.id}` : slugify(title);
          [show] = await tx.insert(shows).values({ title, slug, description: profile.showDescription }).returning();
        }
        await tx.insert(showHosts).values({ showId: show.id, adminId: made.id });
      }
      return made;
    });
    res.status(201).json({ account: accountView(account), link: await issueLink(account) });
  });

  app.patch("/api/staff/:id", requireRole("admin"), async (req, res) => {
    const changes = parse(staffChanges, req.body, res);
    if (!changes) return;
    const account = await findAccount(Number(req.params.id) || 0);
    if (!account) return res.status(404).json({ error: "Account not found" });

    if (changes.residentId) {
      const [profile] = await db.select({ id: residents.id }).from(residents).where(eq(residents.id, changes.residentId));
      if (!profile) return res.status(404).json({ error: "Resident profile not found" });
      const [taken] = await db.select({ id: admins.id }).from(admins)
        .where(and(eq(admins.residentId, changes.residentId), ne(admins.id, account.id)));
      if (taken) return res.status(409).json({ error: "That resident already has an account" });
    }

    const accessChanges =
      (changes.role !== undefined && changes.role !== account.role) ||
      (changes.active !== undefined && changes.active !== account.active);
    if (accessChanges) {
      if (account.id === me(req).id) {
        return res.status(400).json({ error: "Ask another administrator to change your own role or access" });
      }
      const losesAdmin = account.role === "admin" && (changes.active === false || (changes.role && changes.role !== "admin"));
      if (losesAdmin) {
        const others = await db.select({ id: admins.id }).from(admins)
          .where(and(eq(admins.role, "admin"), eq(admins.active, true), ne(admins.id, account.id)));
        if (!others.length) return res.status(400).json({ error: "There must be at least one active administrator" });
      }
    }

    const [updated] = await db.update(admins)
      .set({ ...changes, ...(accessChanges ? { sessionVersion: account.sessionVersion + 1 } : {}) })
      .where(eq(admins.id, account.id)).returning();
    if (changes.active === false) await db.delete(staffTokens).where(eq(staffTokens.adminId, account.id));
    res.json(accountView(updated));
  });

  app.post("/api/staff/:id/link", requireRole("admin"), async (req, res) => {
    const account = await findAccount(Number(req.params.id) || 0);
    if (!account) return res.status(404).json({ error: "Account not found" });
    if (!account.active) return res.status(400).json({ error: "Reactivate this account first" });
    res.json(await issueLink(account));
  });
}
