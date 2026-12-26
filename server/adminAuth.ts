import { Request, Response, NextFunction } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { storage } from './storage';
import type { Admin } from '@shared/schema';
import { hashPassword, verifyPassword } from './staff/passwords';

const ADMIN_COOKIE = 'radio_admin';
const SESSION_SECRET = process.env.SESSION_SECRET || 'change-me-in-production';

const SESSION_HOURS = 24;

export interface StaffSession {
  id: number;
  user: string;
  role: string;
  radioRole: string | null;
  /** Set for a DJ whose account signs in for a resident profile. */
  residentId?: number | null;
  displayName: string;
}

// Create the first administrator from the environment. No other account is created automatically.
export async function validateAdminCredentials() {
  const production = process.env.NODE_ENV === 'production';
  if (production && !process.env.SESSION_SECRET) {
    console.error('SESSION_SECRET must be set in production: without it anyone could forge a staff session.');
    process.exit(1);
  }

  const envUser = (process.env.ADMIN_USER || 'admin').trim();
  if (await storage.getAdminByUsername(envUser)) {
    console.log(`✅ Admin system initialized for user: ${envUser}`);
    return;
  }

  const envPass = (process.env.ADMIN_PASS || '').trim();
  if (!envPass && production) {
    console.warn('⚠️  No administrator created: set ADMIN_USER and ADMIN_PASS, then restart.');
    return;
  }
  if (!envPass) console.warn("⚠️  Using the default development password. Set ADMIN_PASS.");
  await storage.createAdmin({ username: envUser, password: await hashPassword(envPass || 'change-me'), role: 'admin' });
  console.log(`✅ Created default admin user: ${envUser}`);
}

// Create secure session token
export function createSessionToken(account: Pick<Admin, 'username' | 'role' | 'sessionVersion'>): string {
  const payload = JSON.stringify({
    user: account.username,
    role: account.role,
    v: account.sessionVersion ?? 0,
    exp: Date.now() + SESSION_HOURS * 60 * 60 * 1000,
  });
  const signature = createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64');
  return Buffer.from(JSON.stringify({ payload, signature })).toString('base64');
}

// Verify session token
function verifySessionToken(token: string): { user: string; v?: number; exp: number } | null {
  try {
    const { payload, signature } = JSON.parse(Buffer.from(token, 'base64').toString());
    const expectedSignature = createHmac('sha256', SESSION_SECRET)
      .update(payload)
      .digest('base64');
    
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
      return null;
    }
    
    const data = JSON.parse(payload);
    if (Date.now() > data.exp) {
      return null; // Expired
    }
    
    return data;
  } catch {
    return null;
  }
}

/**
 * The signed-in account as it is now, not as it was at sign-in: a deactivation,
 * role change or password reset takes effect on the next request.
 */
export async function currentAccount(req: Request): Promise<StaffSession | null> {
  const token = req.cookies?.[ADMIN_COOKIE];
  const session = token ? verifySessionToken(token) : null;
  if (!session) return null;

  const account = await storage.getAdminByUsername(session.user);
  if (!account || account.active === false || (session.v ?? 0) !== (account.sessionVersion ?? 0)) return null;

  return { id: account.id, user: account.username, role: account.role, radioRole: account.radioRole ?? null, residentId: account.residentId ?? null, displayName: account.displayName || account.username };
}

export function setSessionCookie(res: Response, account: Pick<Admin, 'username' | 'role' | 'sessionVersion'>) {
  res.cookie(ADMIN_COOKIE, createSessionToken(account), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: SESSION_HOURS * 60 * 60 * 1000,
  });
}

// Validate credentials
export async function validateCredentials(username: string, password: string): Promise<Admin | null> {
  if (typeof username !== 'string' || typeof password !== 'string') return null;
  const admin = await storage.getAdminByUsername(username.trim());
  if (!admin || admin.active === false) return null;
  return (await verifyPassword(password, admin.password)) ? admin : null;
}

/** Any active staff account, contributors included. Pair it with requireRole. */
export async function requireSignedIn(req: Request, res: Response, next: NextFunction) {
  const account = await currentAccount(req);
  if (!account) {
    if (req.cookies?.[ADMIN_COOKIE]) res.clearCookie(ADMIN_COOKIE);
    return res.status(401).json({ error: 'unauthorized' });
  }
  (req as any).admin = account;
  next();
}

/**
 * Editors and administrators. Anything a contributor may reach has to say so
 * with requireRole('contributor'), so new staff routes are closed to them by default.
 */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  await requireSignedIn(req, res, () => {
    const { role } = (req as any).admin as StaffSession;
    if (role !== 'editor' && role !== 'admin') {
      return res.status(403).json({ error: 'Insufficient permissions', required: 'editor', current: role });
    }
    next();
  });
}

// Login endpoint
export async function loginAdmin(req: Request, res: Response) {
  const { username, password } = req.body;
  
  const admin = await validateCredentials(username, password);
  if (!admin) {
    return res.status(401).json({ error: 'invalid credentials' });
  }
  
  setSessionCookie(res, admin);
  res.json({ ok: true, role: admin.role });
}

// Logout endpoint
export function logoutAdmin(_req: Request, res: Response) {
  res.clearCookie(ADMIN_COOKIE);
  res.json({ ok: true });
}

// Check if user is already authenticated
export async function checkAuth(req: Request, res: Response) {
  const account = await currentAccount(req);
  if (!account) {
    if (req.cookies?.[ADMIN_COOKIE]) res.clearCookie(ADMIN_COOKIE);
    return res.json({ authenticated: false });
  }

  res.json({ authenticated: true, user: account.user, role: account.role, radioRole: account.radioRole, displayName: account.displayName });
}

// Whoami endpoint — returns { isAdmin, role } shape expected by magazine admin pages
// These pages check: data?.isAdmin || data?.role === "editor"
export async function whoamiHandler(req: Request, res: Response) {
  const account = await currentAccount(req);
  if (!account) {
    if (req.cookies?.[ADMIN_COOKIE]) res.clearCookie(ADMIN_COOKIE);
    return res.json({ isAdmin: false, role: null });
  }

  res.json({
    isAdmin: account.role === 'admin',
    id: account.id,
    role: account.role,
    radioRole: account.radioRole,
    user: account.user,
    displayName: account.displayName,
  });
}
