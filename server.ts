import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  checkHealth,
  getArtworkDetail,
  getDemoUsers,
  getEnvStatus,
  getFilters,
  getTasteTestSteps,
  getUserArchive,
  getUserRecommendations,
  getUserTaste,
  isReadableDemoUserId,
  queryArtworks,
  submitTasteTest,
} from './server/db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ONBOARDING_TOKEN_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

function issueOnboardingToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      purpose: 'onboarding_taste_test',
      iat: Date.now(),
      exp: Date.now() + 2 * 60 * 60 * 1000,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', ONBOARDING_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOnboardingToken(authHeader: string | undefined): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', ONBOARDING_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      purpose?: string;
      exp?: number;
    };
    return (
      parsed.purpose === 'onboarding_taste_test' &&
      typeof parsed.exp === 'number' &&
      Date.now() <= parsed.exp
    );
  } catch {
    return false;
  }
}

async function resolveReadableDemoUserId(raw: string | undefined): Promise<number | null> {
  if (!raw) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  const readable = await isReadableDemoUserId(parsed);
  return readable ? parsed : null;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = 3000;

  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/api/health', async (_req, res) => {
    const health = await checkHealth();
    res.json(health);
  });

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
      const pageRaw = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
      const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 24;

      const result = await queryArtworks({
        q,
        museumId,
        styleId,
        emotionId,
        emotionMinRatio,
        colorFamily,
        page: Number.isFinite(pageRaw) ? pageRaw : 1,
        limit: Number.isFinite(limitRaw) ? limitRaw : 24,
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

  app.get('/api/users', async (_req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const users = await getDemoUsers();
      res.json({ users });
    } catch (err) {
      console.error('[/api/users] error:', err);
      res.status(500).json({ error: '시연용 이용자 목록을 불러오는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/users/:userId/taste', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const userId = await resolveReadableDemoUserId(req.params.userId);
    if (userId === null) {
      res.status(400).json({ error: '허용된 시연용 이용자만 조회할 수 있습니다.' });
      return;
    }
    try {
      const taste = await getUserTaste(userId);
      res.json(taste);
    } catch (err) {
      console.error('[/api/users/:userId/taste] error:', err);
      res.status(500).json({ error: '이용자 취향 데이터를 조회하는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/users/:userId/recommendations', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const userId = await resolveReadableDemoUserId(req.params.userId);
    if (userId === null) {
      res.status(400).json({ error: '허용된 시연용 이용자만 조회할 수 있습니다.' });
      return;
    }
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 30;
    try {
      const result = await getUserRecommendations(
        userId,
        Number.isFinite(limitRaw) ? limitRaw : 30
      );
      res.json(result);
    } catch (err) {
      console.error('[/api/users/:userId/recommendations] error:', err);
      res.status(500).json({ error: '맞춤 추천 작품을 계산하는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/users/:userId/archive', async (req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    const userId = await resolveReadableDemoUserId(req.params.userId);
    if (userId === null) {
      res.status(400).json({ error: '허용된 시연용 이용자만 조회할 수 있습니다.' });
      return;
    }
    try {
      const archive = await getUserArchive(userId);
      res.json(archive);
    } catch (err) {
      console.error('[/api/users/:userId/archive] error:', err);
      res.status(500).json({ error: '컬렉션 아카이브를 불러오는 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/taste-test/questions', async (_req, res) => {
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }
    try {
      const steps = await getTasteTestSteps();
      const sessionToken = issueOnboardingToken();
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
    const env = getEnvStatus();
    if (!env.configured) {
      res.status(503).json({ error: 'TiDB Cloud 연결 정보가 설정되지 않았습니다.' });
      return;
    }

    const tokenValid = verifyOnboardingToken(req.headers.authorization);
    if (!tokenValid) {
      res.status(401).json({
        error: '취향 테스트 세션 인증이 확인되지 않았습니다. 테스트를 다시 시작해 주세요.',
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

    try {
      const result = await submitTasteTest(cleanedIds, true);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '취향 테스트 결과를 생성하는 중 오류가 발생했습니다.';
      if (msg.includes('최소 3개') || msg.includes('최대 20개') || msg.includes('유효한 작품')) {
        res.status(400).json({ error: msg });
        return;
      }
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
