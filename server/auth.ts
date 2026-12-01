import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { db } from './db';

export interface SessionPayload {
  id: number | 'admin';
  username: string;
  displayName: string;
  phone?: string;
  role: 'user' | 'admin';
  exp: number;
}

export interface AuthedRequest extends Request {
  authUser?: SessionPayload;
}

const RUNTIME_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  return RUNTIME_SESSION_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function hasEnvAdminPasscode(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function getEnvAdminUsername(): string {
  return (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
}

interface StoredAdminCreds {
  username: string;
  displayName: string;
  passwordHash: string;
  createdAt: number;
}

export function getStoredAdminCredentials(): StoredAdminCreds | null {
  const row = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'admin_credentials'`)
    .get() as { value: string } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as StoredAdminCreds;
    if (parsed && parsed.username && parsed.passwordHash) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function isAdminConfigured(): boolean {
  return hasEnvAdminPasscode() || Boolean(getStoredAdminCredentials());
}

export function claimInitialAdmin(
  username: string,
  password: string,
  displayName?: string
): { ok: true; user: Omit<SessionPayload, 'exp'> } | { ok: false; error: string; status: number } {
  if (hasEnvAdminPasscode()) {
    return {
      ok: false,
      error: 'সিস্টেম অ্যাডমিন পাসকোড ইতিমধ্যেই এনভায়রনমেন্ট সিক্রেটে সেট করা আছে।',
      status: 403,
    };
  }
  const cleanUser = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) {
    return {
      ok: false,
      error: 'অ্যাডমিন ইউজারনেম ৩–৩২ অক্ষরের ইংরেজি অক্ষর/সংখ্যা হতে হবে।',
      status: 400,
    };
  }
  if (password.length < 6) {
    return {
      ok: false,
      error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
      status: 400,
    };
  }

  const creds: StoredAdminCreds = {
    username: cleanUser,
    displayName: (displayName || 'সিস্টেম অ্যাডমিন').trim().slice(0, 60),
    passwordHash: hashPassword(password),
    createdAt: Date.now(),
  };

  // Atomic one-time claim using INSERT OR IGNORE + check changes
  const res = db
    .prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('admin_credentials', ?)`)
    .run(JSON.stringify(creds));

  if (Number(res.changes || 0) === 0) {
    return {
      ok: false,
      error: 'অ্যাডমিন অ্যাকাউন্ট ইতিমধ্যেই সেট করা হয়ে গেছে। অনুগ্রহ করে লগইন করুন।',
      status: 409,
    };
  }

  return {
    ok: true,
    user: {
      id: 'admin',
      username: creds.username,
      displayName: creds.displayName,
      role: 'admin',
    },
  };
}

export function verifyAdminLogin(
  username: string,
  password: string
): Omit<SessionPayload, 'exp'> | null {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser || !password) return null;

  // Configured process.env.ADMIN_PASSCODE always overrides claimed fallback hash
  if (hasEnvAdminPasscode()) {
    const envUser = getEnvAdminUsername();
    const envPass = process.env.ADMIN_PASSCODE!.trim();
    if (timingSafeStringMatch(cleanUser, envUser) && timingSafeStringMatch(password, envPass)) {
      return {
        id: 'admin',
        username: envUser,
        displayName: 'সিস্টেম অ্যাডমিন',
        role: 'admin',
      };
    }
    return null;
  }

  const stored = getStoredAdminCredentials();
  if (!stored) return null;
  if (timingSafeStringMatch(cleanUser, stored.username) && verifyPassword(password, stored.passwordHash)) {
    return {
      id: 'admin',
      username: stored.username,
      displayName: stored.displayName || 'সিস্টেম অ্যাডমিন',
      role: 'admin',
    };
  }
  return null;
}

export function signSessionToken(user: Omit<SessionPayload, 'exp'>): string {
  const payload: SessionPayload = {
    ...user,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringMatch(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (parsed.role !== 'admin' && parsed.role !== 'user') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'অনুগ্রহ করে আগে লগইন করুন।' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'সেশন মেয়াদোত্তীর্ণ হয়েছে, পুনরায় লগইন করুন।' });
    return;
  }
  req.authUser = session;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'এই কাজের জন্য অ্যাডমিন অনুমতি প্রয়োজন।' });
      return;
    }
    next();
  });
}
