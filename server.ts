import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  addArtworkToDbCollection,
  artworkExists,
  checkHealth,
  computeTasteTestForGuest,
  createDbCollection,
  deleteDbCollection,
  getArtworkDetail,
  getDbUserArchive,
  getDbUserLikedIds,
  getDbUserRecommendations,
  getDbUserRecord,
  getDbUserTaste,
  getEnvStatus,
  getFilters,
  getGuestArchive,
  getGuestUserRecommendations,
  getGuestUserTaste,
  getPublicCollectionDetail,
  getPublicCollections,
  getTasteTestSteps,
  migrateGuestDataToDbUser,
  queryArtworks,
  registerDbUser,
  removeArtworkFromDbCollection,
  setDbCollectionVisibility,
  setDbUserLike,
  submitTasteTestForDbUser,
  toggleDbCollectionLike,
  updateDbCollection,
  validateExistingArtworkIds,
} from './server/db.ts';
import {
  createGuestSessionRecord,
  findAuthCredentialByEmail,
  getOrCreateGuestSession,
  hashPasscode,
  issueTasteTestToken,
  saveAuthCredential,
  saveGuestSession,
  signSessionToken,
  verifyPasscode,
  verifySessionToken,
  verifyTasteTestToken,
  type VerifiedSession,
} from './server/sessionStore.ts';
import type { CollectionBrief, MeStateResponse } from './src/types/artchive.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_COOKIE_NAME = 'artchive_sid';
const COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

function parseCookies(rawCookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawCookieHeader) return out;
  for (const part of rawCookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto.split(',')[0].trim() === 'https';
}

function setSessionCookie(req: Request, res: Response, session: VerifiedSession): void {
  const signed = signSessionToken(session);
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(signed)}`,
    'Path=/',
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function verifySameOriginAndCsrf(req: Request): boolean {
  const origin = req.headers.origin;
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }
  const hasXhr = req.headers['x-requested-with'] === 'XMLHttpRequest';
  const hasBearer =
    typeof req.headers.authorization === 'string' &&
    req.headers.authorization.startsWith('Bearer ');
  return hasXhr || hasBearer;
}

async function resolveCallerSession(
  req: Request,
  res: Response,
  autoCreateGuest: boolean
): Promise<VerifiedSession | null> {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  const parsed = verifySessionToken(cookieToken);

  if (parsed) {
    if (parsed.mode === 'user') {
      const dbUser = await getDbUserRecord(parsed.userId);
      if (dbUser) {
        return parsed;
      }
    } else {
      getOrCreateGuestSession(parsed.sid);
      return parsed;
    }
  }

  if (!autoCreateGuest) return null;

  const guest = createGuestSessionRecord();
  const session: VerifiedSession = {
    mode: 'guest',
    sid: guest.sessionId,
    userId: null,
  };
  setSessionCookie(req, res, session);
  return session;
}

async function buildMeState(session: VerifiedSession): Promise<MeStateResponse> {
  if (session.mode === 'user') {
    const [record, likedIds, archive] = await Promise.all([
      getDbUserRecord(session.userId),
      getDbUserLikedIds(session.userId),
      getDbUserArchive(session.userId),
    ]);
    if (!record) {
      throw new Error('이용자 계정을 찾을 수 없습니다.');
    }
    const collections: CollectionBrief[] = archive.collections.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      isPublic: c.isPublic,
      likeCount: c.likeCount,
      artworkCount: c.artworkCount,
      artworkIds: c.artworks.map((a) => a.id),
      coverImages: c.coverImages,
    }));
    return {
      mode: 'user',
      user: record.user,
      email: record.email,
      savedToDb: true,
      persistenceNotice: `인증된 계정(${record.user.username})으로 TiDB에 저장됩니다.`,
      hasCompletedTasteTest: likedIds.length >= 3,
      likedArtworkIds: likedIds,
      collections,
    };
  }

  const guest = getOrCreateGuestSession(session.sid);
  const archive = await getGuestArchive(guest.collections);
  const collections: CollectionBrief[] = archive.collections.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    isPublic: c.isPublic,
    likeCount: c.likeCount,
    artworkCount: c.artworkCount,
    artworkIds: c.artworks.map((a) => a.id),
    coverImages: c.coverImages,
  }));
  return {
    mode: 'guest',
    user: archive.user,
    email: null,
    savedToDb: false,
    persistenceNotice:
      '비인증 시연용 세션으로 동작 중입니다. 취향과 컬렉션은 현재 세션에 유지되며 TiDB에는 저장되지 않습니다.',
    hasCompletedTasteTest: guest.hasCompletedTasteTest || guest.likedArtworkIds.length >= 3,
    likedArtworkIds: guest.likedArtworkIds,
    collections,
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Health & DB Diagnostics
  app.get('/api/health', async (_req, res) => {
    const health = await checkHealth();
    res.json(health);
  });

  // Public Catalog Endpoints (Read-Only)
  app.get('/api/filters', async (_req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const filters = await getFilters();
      res.json(filters);
    } catch (err) {
      console.error('[/api/filters] error:', err);
      res.status(500).json({ error: '필터 목록을 불러오는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/artworks', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : undefined;
      const museumId =
        typeof req.query.museumId === 'string' && req.query.museumId.trim()
          ? req.query.museumId.trim().slice(0, 64)
          : undefined;
      const styleId =
        typeof req.query.styleId === 'string' && req.query.styleId.trim()
          ? req.query.styleId.trim().slice(0, 64)
          : undefined;
      const emotionId =
        typeof req.query.emotionId === 'string' && req.query.emotionId.trim()
          ? req.query.emotionId.trim().slice(0, 64)
          : undefined;
      const emotionMinRaw =
        typeof req.query.emotionMinRatio === 'string'
          ? Number.parseFloat(req.query.emotionMinRatio)
          : 0.2;
      const emotionMinRatio =
        Number.isFinite(emotionMinRaw) && emotionMinRaw >= 0 && emotionMinRaw <= 1
          ? emotionMinRaw
          : 0.2;
      const colorFamily =
        typeof req.query.colorFamily === 'string' && req.query.colorFamily.trim()
          ? req.query.colorFamily.trim().slice(0, 32)
          : undefined;
      const onlyVerifiedRaw =
        typeof req.query.onlyVerified === 'string'
          ? req.query.onlyVerified.trim().toLowerCase()
          : undefined;
      const viewModeRaw =
        typeof req.query.viewMode === 'string'
          ? req.query.viewMode.trim().toLowerCase()
          : undefined;
      const onlyVerified =
        onlyVerifiedRaw === 'false' || onlyVerifiedRaw === '0' || viewModeRaw === 'all'
          ? false
          : true;
      const pageRaw = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
      const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 25;

      const result = await queryArtworks({
        q,
        museumId,
        styleId,
        emotionId,
        emotionMinRatio,
        colorFamily,
        onlyVerified,
        page: Number.isFinite(pageRaw) ? pageRaw : 1,
        limit: Number.isFinite(limitRaw) ? limitRaw : 25,
      });
      res.json(result);
    } catch (err) {
      console.error('[/api/artworks] error:', err);
      res.status(500).json({ error: '작품 목록을 조회하는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/artworks/:id', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const id = req.params.id?.trim();
    if (!id || id.length > 64) {
      res.status(400).json({ error: '유효하지 않은 작품 식별자입니다.' });
      return;
    }
    try {
      const detail = await getArtworkDetail(id);
      if (!detail) {
        res.status(404).json({ error: '요청한 작품을 찾을 수 없습니다.' });
        return;
      }
      res.json(detail);
    } catch (err) {
      console.error('[/api/artworks/:id] error:', err);
      res.status(500).json({ error: '작품 상세 정보를 불러오는 중 오류가 발생했습니다.' });
    }
  });

  // Session & Authentication Routes
  app.get('/api/me/state', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(500).json({ error: '세션을 초기화할 수 없습니다.' });
        return;
      }
      const state = await buildMeState(session);
      res.json(state);
    } catch (err) {
      console.error('[/api/me/state] error:', err);
      res.status(500).json({ error: '이용자 세션 상태를 불러오는 중 오류가 발생했습니다.' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }

    const nickname = typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const migrateGuestData = req.body?.migrateGuestData !== false;

    if (nickname.length < 2 || nickname.length > 40) {
      res.status(400).json({ error: '닉네임은 2~40자 이내로 입력해 주세요.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
      res.status(400).json({ error: '유효한 이메일 주소를 입력해 주세요.' });
      return;
    }
    if (passcode.length < 6 || passcode.length > 72) {
      res.status(400).json({ error: '비밀번호는 6~72자 이내로 입력해 주세요.' });
      return;
    }

    try {
      const currentSession = await resolveCallerSession(req, res, false);
      const reg = await registerDbUser(nickname, email);
      if (!reg.ok) {
        if (reg.reason === 'EMAIL_EXISTS') {
          res.status(409).json({ error: '이미 등록된 이메일 주소입니다. 로그인해 주세요.' });
          return;
        }
        res.status(403).json({
          error:
            '현재 데이터베이스 계정에 쓰기 권한이 없어 DB 계정을 생성할 수 없습니다. 시연 세션으로 계속 이용해 주세요.',
        });
        return;
      }

      const userId = reg.userId!;
      const { salt, passwordHash } = hashPasscode(passcode);
      saveAuthCredential({
        userId,
        email,
        nickname,
        salt,
        passwordHash,
        createdAt: Date.now(),
      });

      if (migrateGuestData && currentSession?.mode === 'guest') {
        const guest = getOrCreateGuestSession(currentSession.sid);
        if (guest.likedArtworkIds.length > 0 || guest.collections.length > 0) {
          await migrateGuestDataToDbUser(userId, guest.likedArtworkIds, guest.collections);
        }
      }

      const nextSession: VerifiedSession = {
        mode: 'user',
        sid: `user_${userId}_${crypto.randomUUID()}`,
        userId,
      };
      setSessionCookie(req, res, nextSession);
      const state = await buildMeState(nextSession);
      res.status(201).json({ ok: true, state });
    } catch (err) {
      console.error('[/api/auth/register] error:', err);
      res.status(500).json({ error: '개인 계정 등록 중 오류가 발생했습니다.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!email || !passcode) {
      res.status(400).json({ error: '이메일과 비밀번호를 모두 입력해 주세요.' });
      return;
    }

    try {
      const cred = findAuthCredentialByEmail(email);
      if (!cred || !verifyPasscode(passcode, cred.salt, cred.passwordHash)) {
        res.status(401).json({ error: '이메일 또는 비밀번호가 일치하지 않습니다.' });
        return;
      }

      const record = await getDbUserRecord(cred.userId);
      if (!record) {
        res.status(401).json({ error: '계정 정보를 찾을 수 없습니다.' });
        return;
      }

      const nextSession: VerifiedSession = {
        mode: 'user',
        sid: `user_${cred.userId}_${crypto.randomUUID()}`,
        userId: cred.userId,
      };
      setSessionCookie(req, res, nextSession);
      const state = await buildMeState(nextSession);
      res.json({ ok: true, state });
    } catch (err) {
      console.error('[/api/auth/login] error:', err);
      res.status(500).json({ error: '로그인 처리 중 오류가 발생했습니다.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    try {
      const guest = createGuestSessionRecord();
      const nextSession: VerifiedSession = {
        mode: 'guest',
        sid: guest.sessionId,
        userId: null,
      };
      setSessionCookie(req, res, nextSession);
      const state = await buildMeState(nextSession);
      res.json({ ok: true, state });
    } catch (err) {
      console.error('[/api/auth/logout] error:', err);
      res.status(500).json({ error: '로그아웃 처리 중 오류가 발생했습니다.' });
    }
  });

  // Strict Cross-User Isolation on legacy /api/users/:userId/* paths
  app.get('/api/users/:userId/taste', async (req, res) => {
    const session = await resolveCallerSession(req, res, false);
    if (!session || session.mode !== 'user') {
      res.status(401).json({ error: '인증된 이용자만 조회할 수 있습니다.' });
      return;
    }
    const targetId = Number.parseInt(req.params.userId, 10);
    if (!Number.isInteger(targetId) || targetId !== session.userId) {
      res.status(403).json({ error: '다른 이용자의 취향 데이터에는 접근할 수 없습니다.' });
      return;
    }
    try {
      const taste = await getDbUserTaste(session.userId);
      res.json(taste);
    } catch (err) {
      console.error('[/api/users/:userId/taste] error:', err);
      res.status(500).json({ error: '취향 데이터를 조회하는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/users/:userId/recommendations', async (req, res) => {
    const session = await resolveCallerSession(req, res, false);
    if (!session || session.mode !== 'user') {
      res.status(401).json({ error: '인증된 이용자만 조회할 수 있습니다.' });
      return;
    }
    const targetId = Number.parseInt(req.params.userId, 10);
    if (!Number.isInteger(targetId) || targetId !== session.userId) {
      res.status(403).json({ error: '다른 이용자의 추천 데이터에는 접근할 수 없습니다.' });
      return;
    }
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 30;
    try {
      const result = await getDbUserRecommendations(
        session.userId,
        Number.isFinite(limitRaw) ? limitRaw : 30
      );
      res.json(result);
    } catch (err) {
      console.error('[/api/users/:userId/recommendations] error:', err);
      res.status(500).json({ error: '맞춤 추천을 계산하는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/users/:userId/archive', async (req, res) => {
    const session = await resolveCallerSession(req, res, false);
    if (!session || session.mode !== 'user') {
      res.status(401).json({ error: '인증된 이용자만 조회할 수 있습니다.' });
      return;
    }
    const targetId = Number.parseInt(req.params.userId, 10);
    if (!Number.isInteger(targetId) || targetId !== session.userId) {
      res.status(403).json({ error: '다른 이용자의 컬렉션에는 접근할 수 없습니다.' });
      return;
    }
    try {
      const archive = await getDbUserArchive(session.userId);
      res.json(archive);
    } catch (err) {
      console.error('[/api/users/:userId/archive] error:', err);
      res.status(500).json({ error: '아카이브를 불러오는 중 오류가 발생했습니다.' });
    }
  });

  // Scoped /api/me/* Endpoints (Strict Per-Session / Per-User Isolation)
  app.get('/api/me/taste', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '유효한 세션을 확인할 수 없습니다.' });
        return;
      }
      if (session.mode === 'user') {
        const taste = await getDbUserTaste(session.userId);
        res.json(taste);
      } else {
        const guest = getOrCreateGuestSession(session.sid);
        const taste = await getGuestUserTaste(guest.likedArtworkIds);
        res.json(taste);
      }
    } catch (err) {
      console.error('[/api/me/taste] error:', err);
      res.status(500).json({ error: '나의 취향을 불러오는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/me/recommendations', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 30;
    const limit = Number.isFinite(limitRaw) ? limitRaw : 30;
    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '유효한 세션을 확인할 수 없습니다.' });
        return;
      }
      if (session.mode === 'user') {
        const recs = await getDbUserRecommendations(session.userId, limit);
        res.json(recs);
      } else {
        const guest = getOrCreateGuestSession(session.sid);
        const recs = await getGuestUserRecommendations(guest.likedArtworkIds, limit);
        res.json(recs);
      }
    } catch (err) {
      console.error('[/api/me/recommendations] error:', err);
      res.status(500).json({ error: '맞춤 추천을 계산하는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/me/archive', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '유효한 세션을 확인할 수 없습니다.' });
        return;
      }
      if (session.mode === 'user') {
        const archive = await getDbUserArchive(session.userId);
        res.json(archive);
      } else {
        const guest = getOrCreateGuestSession(session.sid);
        const archive = await getGuestArchive(guest.collections);
        res.json(archive);
      }
    } catch (err) {
      console.error('[/api/me/archive] error:', err);
      res.status(500).json({ error: '아카이브를 불러오는 중 오류가 발생했습니다.' });
    }
  });

  // Likes (Heart Button)
  app.put('/api/me/likes/:artworkId', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const artworkId = req.params.artworkId?.trim();
    if (!artworkId || artworkId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 작품 ID입니다.' });
      return;
    }
    try {
      const exists = await artworkExists(artworkId);
      if (!exists) {
        res.status(404).json({ error: '존재하지 않는 작품입니다.' });
        return;
      }
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '세션을 확인할 수 없습니다.' });
        return;
      }

      if (session.mode === 'user') {
        const dbRes = await setDbUserLike(session.userId, artworkId, true);
        if (!dbRes.savedToDb) {
          res.status(403).json({
            error: '데이터베이스 쓰기 권한이 없어 좋아요를 저장하지 못했습니다.',
            savedToDb: false,
          });
          return;
        }
        const state = await buildMeState(session);
        res.json({ ok: true, liked: true, savedToDb: true, state });
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      if (!guest.likedArtworkIds.includes(artworkId)) {
        guest.likedArtworkIds.push(artworkId);
        saveGuestSession(guest);
      }
      const state = await buildMeState(session);
      res.json({ ok: true, liked: true, savedToDb: false, state });
    } catch (err) {
      console.error('[PUT /api/me/likes/:artworkId] error:', err);
      res.status(500).json({ error: '좋아요 상태를 저장하지 못했습니다.' });
    }
  });

  app.delete('/api/me/likes/:artworkId', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const artworkId = req.params.artworkId?.trim();
    if (!artworkId || artworkId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 작품 ID입니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '세션을 확인할 수 없습니다.' });
        return;
      }

      if (session.mode === 'user') {
        const dbRes = await setDbUserLike(session.userId, artworkId, false);
        if (!dbRes.savedToDb) {
          res.status(403).json({
            error: '데이터베이스 쓰기 권한이 없어 좋아요를 취소하지 못했습니다.',
            savedToDb: false,
          });
          return;
        }
        const state = await buildMeState(session);
        res.json({ ok: true, liked: false, savedToDb: true, state });
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      guest.likedArtworkIds = guest.likedArtworkIds.filter((id) => id !== artworkId);
      saveGuestSession(guest);
      const state = await buildMeState(session);
      res.json({ ok: true, liked: false, savedToDb: false, state });
    } catch (err) {
      console.error('[DELETE /api/me/likes/:artworkId] error:', err);
      res.status(500).json({ error: '좋아요 취소에 실패했습니다.' });
    }
  });

  // Personal Collections (Create, Update, Delete, Save Artwork, Remove Artwork)
  app.post('/api/me/collections', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const descRaw = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const description = descRaw ? descRaw.slice(0, 300) : null;
    if (!name || name.length > 80) {
      res.status(400).json({ error: '컬렉션 이름은 1~80자 이내로 입력해 주세요.' });
      return;
    }

    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '세션을 확인할 수 없습니다.' });
        return;
      }

      if (session.mode === 'user') {
        const created = await createDbCollection(session.userId, name, description);
        if (!created.savedToDb || !created.collectionId) {
          res.status(403).json({
            error: '데이터베이스 쓰기 권한이 없어 컬렉션을 생성하지 못했습니다.',
            savedToDb: false,
          });
          return;
        }
        const state = await buildMeState(session);
        res.status(201).json({
          ok: true,
          savedToDb: true,
          collectionId: created.collectionId,
          state,
        });
        return;
      }

      if (req.body?.isPublic === true) {
        res.status(403).json({
          error: '비회원 세션의 임시 컬렉션은 공개로 설정할 수 없습니다. 개인 DB 계정으로 로그인해 주세요.',
        });
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      const collectionId = `gcol_${crypto.randomUUID().slice(0, 10)}`;
      guest.collections.push({
        id: collectionId,
        name,
        description,
        artworkIds: [],
        createdAt: Date.now(),
      });
      saveGuestSession(guest);
      const state = await buildMeState(session);
      res.status(201).json({ ok: true, savedToDb: false, collectionId, state });
    } catch (err) {
      console.error('[POST /api/me/collections] error:', err);
      res.status(500).json({ error: '컬렉션 생성에 실패했습니다.' });
    }
  });

  app.patch('/api/me/collections/:collectionId', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const collectionId = req.params.collectionId?.trim();
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const descRaw = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const description = descRaw ? descRaw.slice(0, 300) : null;
    const isPublicParam =
      typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : undefined;
    if (!collectionId || collectionId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 컬렉션 ID입니다.' });
      return;
    }
    if (!name || name.length > 80) {
      res.status(400).json({ error: '컬렉션 이름은 1~80자 이내로 입력해 주세요.' });
      return;
    }

    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '세션을 확인할 수 없습니다.' });
        return;
      }

      if (session.mode === 'user') {
        const updated = await updateDbCollection(
          session.userId,
          collectionId,
          name,
          description,
          isPublicParam
        );
        if (!updated.savedToDb) {
          res.status(403).json({
            error: '데이터베이스 쓰기 권한이 없어 컬렉션을 수정하지 못했습니다.',
            savedToDb: false,
          });
          return;
        }
        if (!updated.found) {
          res.status(404).json({ error: '수정할 컬렉션을 찾을 수 없습니다.' });
          return;
        }
        const state = await buildMeState(session);
        res.json({ ok: true, savedToDb: true, state });
        return;
      }

      if (isPublicParam === true) {
        res.status(403).json({
          error: '비회원 세션의 임시 컬렉션은 공개로 설정할 수 없습니다. 개인 DB 계정으로 로그인해 주세요.',
        });
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      const target = guest.collections.find((c) => c.id === collectionId);
      if (!target) {
        res.status(404).json({ error: '수정할 컬렉션을 찾을 수 없습니다.' });
        return;
      }
      target.name = name;
      target.description = description;
      saveGuestSession(guest);
      const state = await buildMeState(session);
      res.json({ ok: true, savedToDb: false, state });
    } catch (err) {
      console.error('[PATCH /api/me/collections/:collectionId] error:', err);
      res.status(500).json({ error: '컬렉션 수정에 실패했습니다.' });
    }
  });

  app.patch('/api/me/collections/:collectionId/visibility', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const collectionId = req.params.collectionId?.trim();
    if (!collectionId || collectionId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 컬렉션 ID입니다.' });
      return;
    }
    if (typeof req.body?.isPublic !== 'boolean') {
      res.status(400).json({ error: '공개 여부(isPublic) 값이 올바르지 않습니다.' });
      return;
    }

    try {
      const session = await resolveCallerSession(req, res, false);
      if (!session || session.mode !== 'user') {
        res.status(403).json({
          error: '비회원 세션의 임시 컬렉션은 공개할 수 없습니다. 개인 DB 계정으로 로그인한 소유자만 공개 설정을 변경할 수 있습니다.',
        });
        return;
      }

      const nextPublic = req.body.isPublic;
      const updated = await setDbCollectionVisibility(session.userId, collectionId, nextPublic);
      if (!updated.savedToDb) {
        res.status(403).json({
          error: '데이터베이스 쓰기 권한이 없어 공개 설정을 저장하지 못했습니다.',
          savedToDb: false,
        });
        return;
      }
      if (!updated.found) {
        res.status(404).json({ error: '공개 설정을 변경할 컬렉션을 찾을 수 없거나 권한이 없습니다.' });
        return;
      }
      const state = await buildMeState(session);
      res.json({ ok: true, savedToDb: true, isPublic: nextPublic, state });
    } catch (err) {
      console.error('[PATCH /api/me/collections/:collectionId/visibility] error:', err);
      res.status(500).json({ error: '컬렉션 공개 설정 변경에 실패했습니다.' });
    }
  });

  app.delete('/api/me/collections/:collectionId', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const collectionId = req.params.collectionId?.trim();
    if (!collectionId || collectionId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 컬렉션 ID입니다.' });
      return;
    }

    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '세션을 확인할 수 없습니다.' });
        return;
      }

      if (session.mode === 'user') {
        const deleted = await deleteDbCollection(session.userId, collectionId);
        if (!deleted.savedToDb) {
          res.status(403).json({
            error: '데이터베이스 쓰기 권한이 없어 컬렉션을 삭제하지 못했습니다.',
            savedToDb: false,
          });
          return;
        }
        if (!deleted.found) {
          res.status(404).json({ error: '삭제할 컬렉션을 찾을 수 없습니다.' });
          return;
        }
        const state = await buildMeState(session);
        res.json({ ok: true, savedToDb: true, state });
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      const idx = guest.collections.findIndex((c) => c.id === collectionId);
      if (idx === -1) {
        res.status(404).json({ error: '삭제할 컬렉션을 찾을 수 없습니다.' });
        return;
      }
      guest.collections.splice(idx, 1);
      saveGuestSession(guest);
      const state = await buildMeState(session);
      res.json({ ok: true, savedToDb: false, state });
    } catch (err) {
      console.error('[DELETE /api/me/collections/:collectionId] error:', err);
      res.status(500).json({ error: '컬렉션 삭제에 실패했습니다.' });
    }
  });

  app.put('/api/me/collections/:collectionId/artworks/:artworkId', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const collectionId = req.params.collectionId?.trim();
    const artworkId = req.params.artworkId?.trim();
    if (!collectionId || collectionId.length > 64 || !artworkId || artworkId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 컬렉션 또는 작품 ID입니다.' });
      return;
    }

    try {
      const exists = await artworkExists(artworkId);
      if (!exists) {
        res.status(404).json({ error: '존재하지 않는 작품입니다.' });
        return;
      }
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '세션을 확인할 수 없습니다.' });
        return;
      }

      if (session.mode === 'user') {
        const added = await addArtworkToDbCollection(session.userId, collectionId, artworkId);
        if (!added.savedToDb) {
          res.status(403).json({
            error: '데이터베이스 쓰기 권한이 없어 작품을 컬렉션에 저장하지 못했습니다.',
            savedToDb: false,
          });
          return;
        }
        if (!added.found) {
          res.status(404).json({ error: '해당 컬렉션을 찾을 수 없습니다.' });
          return;
        }
        const state = await buildMeState(session);
        res.json({ ok: true, savedToDb: true, state });
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      const target = guest.collections.find((c) => c.id === collectionId);
      if (!target) {
        res.status(404).json({ error: '해당 컬렉션을 찾을 수 없습니다.' });
        return;
      }
      if (!target.artworkIds.includes(artworkId)) {
        target.artworkIds.push(artworkId);
        saveGuestSession(guest);
      }
      const state = await buildMeState(session);
      res.json({ ok: true, savedToDb: false, state });
    } catch (err) {
      console.error('[PUT /api/me/collections/:collectionId/artworks/:artworkId] error:', err);
      res.status(500).json({ error: '컬렉션에 작품을 저장하지 못했습니다.' });
    }
  });

  app.delete('/api/me/collections/:collectionId/artworks/:artworkId', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const collectionId = req.params.collectionId?.trim();
    const artworkId = req.params.artworkId?.trim();
    if (!collectionId || collectionId.length > 64 || !artworkId || artworkId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 컬렉션 또는 작품 ID입니다.' });
      return;
    }

    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(401).json({ error: '세션을 확인할 수 없습니다.' });
        return;
      }

      if (session.mode === 'user') {
        const removed = await removeArtworkFromDbCollection(
          session.userId,
          collectionId,
          artworkId
        );
        if (!removed.savedToDb) {
          res.status(403).json({
            error: '데이터베이스 쓰기 권한이 없어 컬렉션에서 작품을 제거하지 못했습니다.',
            savedToDb: false,
          });
          return;
        }
        if (!removed.found) {
          res.status(404).json({ error: '해당 컬렉션을 찾을 수 없습니다.' });
          return;
        }
        const state = await buildMeState(session);
        res.json({ ok: true, savedToDb: true, state });
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      const target = guest.collections.find((c) => c.id === collectionId);
      if (!target) {
        res.status(404).json({ error: '해당 컬렉션을 찾을 수 없습니다.' });
        return;
      }
      target.artworkIds = target.artworkIds.filter((id) => id !== artworkId);
      saveGuestSession(guest);
      const state = await buildMeState(session);
      res.json({ ok: true, savedToDb: false, state });
    } catch (err) {
      console.error('[DELETE /api/me/collections/:collectionId/artworks/:artworkId] error:', err);
      res.status(500).json({ error: '컬렉션에서 작품을 삭제하지 못했습니다.' });
    }
  });

  // Public Community Collections & Collection Likes
  app.get('/api/collections/public', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, false);
      const callerUserId = session?.mode === 'user' ? session.userId : null;
      const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : undefined;
      const result = await getPublicCollections({ callerUserId, sort });
      res.json(result);
    } catch (err) {
      console.error('[GET /api/collections/public] error:', err);
      res.status(500).json({ error: '공개 컬렉션 목록을 불러오는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/collections/:collectionId', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const collectionId = req.params.collectionId?.trim();
    if (!collectionId || collectionId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 컬렉션 ID입니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, false);
      const callerUserId = session?.mode === 'user' ? session.userId : null;
      const detailRes = await getPublicCollectionDetail(collectionId, callerUserId);
      if (detailRes.status === 'not_found') {
        res.status(404).json({ error: '요청한 컬렉션을 찾을 수 없습니다.' });
        return;
      }
      if (detailRes.status === 'forbidden') {
        res.status(403).json({ error: '비공개 컬렉션은 소유자만 열람할 수 있습니다.' });
        return;
      }
      res.json(detailRes.collection);
    } catch (err) {
      console.error('[GET /api/collections/:collectionId] error:', err);
      res.status(500).json({ error: '컬렉션 상세 정보를 불러오는 중 오류가 발생했습니다.' });
    }
  });

  const handleCollectionLikeToggle = async (req: Request, res: Response, liked: boolean) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const collectionId = req.params.collectionId?.trim();
    if (!collectionId || collectionId.length > 64) {
      res.status(400).json({ error: '유효하지 않은 컬렉션 ID입니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, false);
      if (!session || session.mode !== 'user') {
        res.status(401).json({
          error: '컬렉션 좋아요는 개인 DB 계정으로 로그인한 이용자만 사용할 수 있습니다.',
        });
        return;
      }

      const result = await toggleDbCollectionLike(session.userId, collectionId, liked);
      if (result.status === 'not_found') {
        res.status(404).json({ error: '존재하지 않는 컬렉션입니다.' });
        return;
      }
      if (result.status === 'forbidden_private') {
        res.status(403).json({ error: '비공개 컬렉션에는 좋아요를 누를 수 없습니다.' });
        return;
      }
      if (result.status === 'self_like_not_allowed') {
        res.status(400).json({ error: '내가 만든 컬렉션에는 좋아요를 누를 수 없습니다.' });
        return;
      }
      if (result.status === 'write_denied') {
        res.status(403).json({
          error: '데이터베이스 쓰기 권한이 없어 컬렉션 좋아요를 저장하지 못했습니다.',
          savedToDb: false,
        });
        return;
      }
      res.json({
        ok: true,
        savedToDb: true,
        collectionId,
        isLikedByMe: result.isLikedByMe ?? liked,
        likeCount: result.likeCount ?? 0,
      });
    } catch (err) {
      console.error(`[${liked ? 'PUT' : 'DELETE'} /api/collections/:collectionId/like] error:`, err);
      res.status(500).json({ error: '컬렉션 좋아요 처리 중 오류가 발생했습니다.' });
    }
  };

  app.put('/api/collections/:collectionId/like', (req, res) =>
    handleCollectionLikeToggle(req, res, true)
  );
  app.delete('/api/collections/:collectionId/like', (req, res) =>
    handleCollectionLikeToggle(req, res, false)
  );

  // Onboarding Taste Test (Bound to caller session & presented artwork IDs)
  app.get('/api/taste-test/questions', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const session = await resolveCallerSession(req, res, true);
      if (!session) {
        res.status(500).json({ error: '테스트 세션을 생성할 수 없습니다.' });
        return;
      }

      const seedRaw =
        typeof req.query.seed === 'string' ? Number.parseInt(req.query.seed, 10) : undefined;
      const excludeRaw =
        typeof req.query.exclude === 'string'
          ? req.query.exclude
              .split(',')
              .map((s) => s.trim())
              .filter((s) => s.length > 0 && s.length <= 64)
              .slice(0, 40)
          : [];

      const steps = await getTasteTestSteps({
        seed: Number.isFinite(seedRaw) ? seedRaw : undefined,
        excludeIds: excludeRaw,
      });

      const presentedArtworkIds = steps.flatMap((step) => step.artworks.map((a) => a.id));
      const sessionToken = issueTasteTestToken(session.sid, presentedArtworkIds);

      res.json({
        sessionToken,
        steps,
        minSelections: 3,
      });
    } catch (err) {
      console.error('[/api/taste-test/questions] error:', err);
      res.status(500).json({ error: '취향 테스트 작품을 구성하는 중 오류가 발생했습니다.' });
    }
  });

  app.post('/api/taste-test/submit', async (req, res) => {
    if (!verifySameOriginAndCsrf(req)) {
      res.status(403).json({ error: '요청 출처가 확인되지 않았습니다.' });
      return;
    }
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }

    const session = await resolveCallerSession(req, res, false);
    if (!session) {
      res.status(401).json({
        error: '유효한 이용자 세션이 없습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    const rawTestToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';

    const tokenCheck = verifyTasteTestToken(rawTestToken, session.sid);
    if (!tokenCheck.valid) {
      res.status(401).json({
        error: '취향 테스트 토큰이 유효하지 않거나 만료되었습니다. 테스트를 다시 시작해 주세요.',
      });
      return;
    }

    const rawIds: unknown = req.body?.artworkIds;
    if (!Array.isArray(rawIds)) {
      res.status(400).json({ error: '선택한 작품 목록(artworkIds)이 올바르지 않습니다.' });
      return;
    }

    const cleanedIds = Array.from(
      new Set(
        rawIds
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && item.length <= 64)
      )
    );

    if (cleanedIds.length < 3) {
      res.status(400).json({ error: '최소 3개 이상의 작품을 선택해야 취향을 분석할 수 있습니다.' });
      return;
    }
    if (cleanedIds.length > 20) {
      res.status(400).json({ error: '한 번에 최대 20개 작품까지만 선택할 수 있습니다.' });
      return;
    }

    // Strict validation: every submitted artwork ID must belong to the presented set in the signed test token
    const allPresented = cleanedIds.every((id) => tokenCheck.presentedSet.has(id));
    if (!allPresented) {
      res.status(400).json({
        error: '제출된 작품 중 현재 테스트 단계에서 제시되지 않은 작품 ID가 포함되어 있습니다.',
      });
      return;
    }

    try {
      const validIds = await validateExistingArtworkIds(cleanedIds);
      if (validIds.length < 3) {
        res.status(400).json({ error: '유효한 작품이 최소 3개 이상 선택되어야 합니다.' });
        return;
      }

      if (session.mode === 'user') {
        const result = await submitTasteTestForDbUser(session.userId, validIds);
        res.json(result);
        return;
      }

      const guest = getOrCreateGuestSession(session.sid);
      const mergedLiked = Array.from(new Set([...guest.likedArtworkIds, ...validIds]));
      guest.likedArtworkIds = mergedLiked;
      guest.hasCompletedTasteTest = true;
      saveGuestSession(guest);

      const result = await computeTasteTestForGuest(validIds, mergedLiked);
      res.json(result);
    } catch (err) {
      console.error('[/api/taste-test/submit] error:', err);
      res.status(500).json({ error: '취향 테스트 결과를 생성하는 중 오류가 발생했습니다.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`ARTCHIVE server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ARTCHIVE server:', err);
  process.exit(1);
});
