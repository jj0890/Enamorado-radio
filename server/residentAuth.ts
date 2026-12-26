import { Request, Response, NextFunction } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { IStorage } from './storage';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { admins } from '../shared/schema';
import { NO_PASSWORD } from './staff/passwords';

const RESIDENT_COOKIE = 'radio_resident';
const SESSION_SECRET = process.env.SESSION_SECRET || 'change-me-in-production';

// Create secure session token for resident
function createSessionToken(residentId: number, username: string): string {
  const payload = JSON.stringify({
    residentId,
    username,
    exp: Date.now() + (24 * 60 * 60 * 1000) // 24 hours
  });
  const signature = createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64');
  return Buffer.from(JSON.stringify({ payload, signature })).toString('base64');
}

// Verify session token
function verifySessionToken(token: string): { residentId: number; username: string; exp: number } | null {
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
 * The separate resident sign-in is retired: residents are invited to staff accounts instead.
 * RESIDENT_LEGACY_LOGIN=on reopens it while people move over. Even then it stays shut for
 * anyone who has already set up their new account.
 */
export const legacyLoginEnabled = () => process.env.RESIDENT_LEGACY_LOGIN === 'on';

export const RETIRED = 'Resident sign-in has moved. Ask an administrator for an invitation, then sign in at /admin.';

async function hasMoved(residentId: number) {
  const [account] = await db.select().from(admins).where(eq(admins.residentId, residentId));
  return !!account && account.password !== NO_PASSWORD;
}

// Resident authentication middleware
export async function requireResident(req: Request, res: Response, next: NextFunction) {
  if (!legacyLoginEnabled()) {
    res.clearCookie(RESIDENT_COOKIE);
    return res.status(410).json({ error: RETIRED });
  }
  const token = req.cookies?.[RESIDENT_COOKIE];
  
  if (!token) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  
  const session = verifySessionToken(token);
  if (!session) {
    res.clearCookie(RESIDENT_COOKIE);
    return res.status(401).json({ error: 'unauthorized' });
  }
  
  if (await hasMoved(session.residentId)) {
    res.clearCookie(RESIDENT_COOKIE);
    return res.status(410).json({ error: RETIRED });
  }
  (req as any).resident = session;
  next();
}

// Login endpoint
export function loginResident(storage: IStorage) {
  return async (req: Request, res: Response) => {
    if (!legacyLoginEnabled()) return res.status(410).json({ error: RETIRED });
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: 'missing credentials' });
    }
    
    // Find resident by username
    const resident = await storage.getResidentByUsername(username.trim());
    
    if (!resident) {
      return res.status(401).json({ error: 'invalid credentials' });
    }
    
    // Check if resident is active
    if (!resident.isActive) {
      return res.status(403).json({ error: 'account disabled' });
    }
    
    // Old passwords are stored as typed, which is why this door is shut by default
    const digest = (value: string) => createHmac('sha256', SESSION_SECRET).update(value).digest();
    if (resident.password === NO_PASSWORD || !timingSafeEqual(digest(resident.password), digest(password.trim()))) {
      return res.status(401).json({ error: 'invalid credentials' });
    }
    if (await hasMoved(resident.id)) return res.status(410).json({ error: RETIRED });
    
    const token = createSessionToken(resident.id, resident.username);
    res.cookie(RESIDENT_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    });
    
    res.json({ ok: true });
  };
}

// Logout endpoint
export function logoutResident(_req: Request, res: Response) {
  res.clearCookie(RESIDENT_COOKIE);
  res.json({ ok: true });
}

// Check if resident is already authenticated
export function checkResidentAuth(storage: IStorage) {
  return async (req: Request, res: Response) => {
    if (!legacyLoginEnabled()) return res.json({ authenticated: false, retired: true });
    const token = req.cookies?.[RESIDENT_COOKIE];
    
    if (!token) {
      return res.json({ authenticated: false });
    }
    
    const session = verifySessionToken(token);
    if (!session) {
      res.clearCookie(RESIDENT_COOKIE);
      return res.json({ authenticated: false });
    }
    
    // Verify resident still exists and is active
    const resident = await storage.getResidentById(session.residentId);
    if (!resident || !resident.isActive || await hasMoved(resident.id)) {
      res.clearCookie(RESIDENT_COOKIE);
      return res.json({ authenticated: false });
    }
    
    res.json({ 
      authenticated: true, 
      residentId: resident.id,
      username: resident.username,
      displayName: resident.displayName,
      showTitle: resident.showTitle
    });
  };
}
