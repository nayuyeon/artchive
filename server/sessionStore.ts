import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface GuestCollectionRecord {
  id: string;
  name: string;
  description: string | null;
  artworkIds: string[];
  createdAt: number;
}

export interface GuestSessionData {
  sessionId: string;
  likedArtworkIds: string[];
  hasCompletedTasteTest: boolean;
  collections: GuestCollectionRecord[];
  updatedAt: number;
}

export interface AuthCredentialRecord {
  userId: number;
  email: string;
  nickname: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

export type VerifiedSession =
  | {
      mode: 'guest';
      sid: string;
      userId: null;
    }
  | {
      mode: 'user';
      sid: string;
      userId: number;
    };

const GUEST_STORE_PATH = path.resolve('/tmp', 'artchive-guest-sessions.json');
const AUTH_STORE_PATH = path.resolve('/tmp', 'artchive-auth-credentials.json');

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GUEST_MAX_ENTRIES = 500;

let guestSessionsCache: Record<string, GuestSessionData> | null = null;
let authCredentialsCache: Record<string, AuthCredentialRecord> | null = null;

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as T;
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonFileAtomic(filePath: string, data: unknown): void {
  try {
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal in ephemeral containers; in-memory cache still holds state
  }
}

function getGuestStore(): Record<string, GuestSessionData> {
  if (!guestSessionsCache) {
    guestSessionsCache = readJsonFile<Record<string, GuestSessionData>>(GUEST_STORE_PATH, {});
  }
  return guestSessionsCache;
}

function persistGuestStore(): void {
  const store = getGuestStore();
  const keys = Object.keys(store);
  if (keys.length > GUEST_MAX_ENTRIES) {
    keys
      .sort((a, b) => (store[a]?.updatedAt ?? 0) - (store[b]?.updatedAt ?? 0))
      .slice(0, keys.length - GUEST_MAX_ENTRIES)
      .forEach((k) => {
        delete store[k];
      });
  }
  writeJsonFileAtomic(GUEST_STORE_PATH, store);
}

function getAuthStore(): Record<string, AuthCredentialRecord> {
  if (!authCredentialsCache) {
    authCredentialsCache = readJsonFile<Record<string, AuthCredentialRecord>>(AUTH_STORE_PATH, {});
  }
  return authCredentialsCache;
}

function persistAuthStore(): void {
  writeJsonFileAtomic(AUTH_STORE_PATH, getAuthStore());
}

export function createGuestSessionRecord(): GuestSessionData {
  const sessionId = `guest_${crypto.randomUUID()}`;
  const store = getGuestStore();
  const record: GuestSessionData = {
    sessionId,
    likedArtworkIds: [],
    hasCompletedTasteTest: false,
    collections: [],
    updatedAt: Date.now(),
  };
  store[sessionId] = record;
  persistGuestStore();
  return record;
}

export function getOrCreateGuestSession(sessionId: string): GuestSessionData {
  const store = getGuestStore();
  const existing = store[sessionId];
  if (existing) {
    return existing;
  }
  const created: GuestSessionData = {
    sessionId,
    likedArtworkIds: [],
    hasCompletedTasteTest: false,
    collections: [],
    updatedAt: Date.now(),
  };
  store[sessionId] = created;
  persistGuestStore();
  return created;
}

export function saveGuestSession(session: GuestSessionData): void {
  const store = getGuestStore();
  session.updatedAt = Date.now();
  store[session.sessionId] = session;
  persistGuestStore();
}

export function hashPasscode(passcode: string): { salt: string; passwordHash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, passwordHash: derived };
}

export function verifyPasscode(passcode: string, salt: string, storedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const storedBuf = Buffer.from(storedHash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function saveAuthCredential(record: AuthCredentialRecord): void {
  const store = getAuthStore();
  store[record.email.trim().toLowerCase()] = record;
  persistAuthStore();
}

export function findAuthCredentialByEmail(email: string): AuthCredentialRecord | null {
  const store = getAuthStore();
  return store[email.trim().toLowerCase()] ?? null;
}

export function findAuthCredentialByUserId(userId: number): AuthCredentialRecord | null {
  const store = getAuthStore();
  for (const rec of Object.values(store)) {
    if (rec.userId === userId) return rec;
  }
  return null;
}

export function signSessionToken(session: VerifiedSession): string {
  const payload = Buffer.from(
    JSON.stringify({
      purpose: 'artchive_session',
      mode: session.mode,
      sid: session.sid,
      userId: session.userId,
      iat: Date.now(),
      exp: Date.now() + SESSION_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): VerifiedSession | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      purpose?: string;
      mode?: string;
      sid?: string;
      userId?: number | null;
      exp?: number;
    };
    if (
      parsed.purpose !== 'artchive_session' ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp ||
      typeof parsed.sid !== 'string' ||
      !parsed.sid
    ) {
      return null;
    }
    if (parsed.mode === 'user') {
      if (typeof parsed.userId !== 'number' || !Number.isInteger(parsed.userId) || parsed.userId <= 3) {
        return null;
      }
      return { mode: 'user', sid: parsed.sid, userId: parsed.userId };
    }
    if (parsed.mode === 'guest') {
      return { mode: 'guest', sid: parsed.sid, userId: null };
    }
    return null;
  } catch {
    return null;
  }
}

export function issueTasteTestToken(sid: string, presentedArtworkIds: string[]): string {
  const payload = Buffer.from(
    JSON.stringify({
      purpose: 'onboarding_taste_test',
      sid,
      presentedArtworkIds,
      iat: Date.now(),
      exp: Date.now() + 2 * 60 * 60 * 1000,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyTasteTestToken(
  token: string | undefined | null,
  expectedSid: string
): { valid: boolean; presentedSet: Set<string> } {
  const empty = { valid: false, presentedSet: new Set<string>() };
  if (!token || typeof token !== 'string') return empty;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return empty;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return empty;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return empty;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      purpose?: string;
      sid?: string;
      presentedArtworkIds?: unknown;
      exp?: number;
    };
    if (
      parsed.purpose !== 'onboarding_taste_test' ||
      parsed.sid !== expectedSid ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp ||
      !Array.isArray(parsed.presentedArtworkIds)
    ) {
      return empty;
    }
    const presentedSet = new Set<string>(
      parsed.presentedArtworkIds.filter((id): id is string => typeof id === 'string')
    );
    if (presentedSet.size === 0) return empty;
    return { valid: true, presentedSet };
  } catch {
    return empty;
  }
}
