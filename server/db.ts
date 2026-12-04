import crypto from 'crypto';
import mysql from 'mysql2/promise';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type {
  ArtworkColor,
  ArtworkColorStats,
  ArtworkDetail,
  ArtworkEmotion,
  ArtworkSummary,
  ArtworksListResponse,
  ColorFamilyKey,
  ColorFamilyOption,
  DemoUser,
  EnvPresence,
  FilterOption,
  FiltersResponse,
  HealthResponse,
  ImageVerificationStatus,
  PreferenceItem,
  PublicCollectionDetail,
  PublicCollectionSort,
  PublicCollectionsResponse,
  PublicCollectionSummary,
  RecommendedArtwork,
  SimilarityMode,
  TasteSimilarityBreakdown,
  TasteTestArtwork,
  TasteTestResultResponse,
  TasteTestStep,
  UserArchiveResponse,
  UserCollection,
  UserRecommendationsResponse,
  UserTasteResponse,
} from '../src/types/artchive.ts';
import type { GuestCollectionRecord } from './sessionStore.ts';

interface TableColumns {
  [columnName: string]: string;
}

interface SchemaRegistry {
  tables: Record<string, TableColumns>;
  autoIncrementCols: Set<string>;
  loadedAt: number;
}

let pool: Pool | null = null;
let poolSignature = '';
let cachedSchema: SchemaRegistry | null = null;
const SCHEMA_TTL_MS = 5 * 60 * 1000;

export const PROTECTED_SEED_USER_IDS = new Set<number>([1, 2, 3]);

const CANONICAL_COLOR_FAMILIES: {
  id: ColorFamilyKey;
  name: string;
  swatchHex: string;
}[] = [
  { id: 'red', name: '빨강 (Red)', swatchHex: '#B83A3A' },
  { id: 'orange', name: '주황 (Orange)', swatchHex: '#D17030' },
  { id: 'yellow', name: '노랑 (Yellow)', swatchHex: '#D4AF37' },
  { id: 'green', name: '초록 (Green)', swatchHex: '#3B7A57' },
  { id: 'cyan', name: '청록 (Cyan)', swatchHex: '#2E8B8B' },
  { id: 'blue', name: '파랑 (Blue)', swatchHex: '#2B547E' },
  { id: 'purple', name: '보라 (Purple)', swatchHex: '#6B4C8C' },
  { id: 'magenta', name: '마젠타 (Magenta)', swatchHex: '#A63A79' },
  { id: 'neutral', name: '무채색 (Neutral)', swatchHex: '#7A766F' },
];

const CANONICAL_COLOR_MAP = new Map(
  CANONICAL_COLOR_FAMILIES.map((item) => [item.id as string, item])
);

const CANONICAL_COLOR_FAMILY_SET = new Set<string>(
  CANONICAL_COLOR_FAMILIES.map((c) => c.id)
);

/**
 * Exact normalized allowlist for unconditional image_license values.
 * Substring matching is intentionally prohibited.
 */
const UNCONDITIONAL_IMAGE_LICENSES = new Set<string>([
  'public domain',
  'cc0',
  'cc0 1.0',
  'cc0 1.0 universal',
  'cc0 universal',
  'open access',
  'no copyright',
  'public domain mark',
  'pdm',
]);

/**
 * ShareAlike / Attribution licenses permitted ONLY when valid image_url,
 * source_url, and artist attribution metadata are all present.
 */
const ATTRIBUTION_SHAREALIKE_LICENSES = new Set<string>([
  'cc by sa 4.0',
  'creative commons attribution sharealike 4.0',
]);

function safeIdent(name: string): string {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    throw new Error('Invalid schema identifier');
  }
  return `\`${name}\``;
}

function normalizeLicense(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
}

function evaluateImageLicense(
  rawLicense: unknown,
  context?: {
    sourceUrl?: string | null;
    artistName?: unknown;
    allowAttributionLicense?: boolean;
  }
): {
  verified: boolean;
  label: string | null;
  requiresAttribution: boolean;
  missingAttribution: boolean;
} {
  if (rawLicense == null) {
    return {
      verified: false,
      label: null,
      requiresAttribution: false,
      missingAttribution: false,
    };
  }
  const rawStr = String(rawLicense).trim();
  if (!rawStr) {
    return {
      verified: false,
      label: null,
      requiresAttribution: false,
      missingAttribution: false,
    };
  }
  const normalized = normalizeLicense(rawStr);
  if (UNCONDITIONAL_IMAGE_LICENSES.has(normalized)) {
    return {
      verified: true,
      label: rawStr,
      requiresAttribution: false,
      missingAttribution: false,
    };
  }
  if (ATTRIBUTION_SHAREALIKE_LICENSES.has(normalized)) {
    if (!context?.allowAttributionLicense) {
      return {
        verified: false,
        label: rawStr,
        requiresAttribution: true,
        missingAttribution: true,
      };
    }
    const hasSource = Boolean(context.sourceUrl);
    const artistStr = context.artistName != null ? String(context.artistName).trim() : '';
    const hasArtist = artistStr.length > 0 && artistStr.toLowerCase() !== 'unknown artist';
    const ok = hasSource && hasArtist;
    return {
      verified: ok,
      label: rawStr,
      requiresAttribution: true,
      missingAttribution: !ok,
    };
  }
  return {
    verified: false,
    label: rawStr,
    requiresAttribution: false,
    missingAttribution: false,
  };
}

function verifiedArtworkSqlCondition(s: ReturnType<typeof resolveSchemaCols>): string {
  if (!s.awLicense) {
    return '0 = 1';
  }
  const imgUrlCol = `a.${safeIdent(s.awImageUrl)}`;
  const rawImgValid = `(${imgUrlCol} IS NOT NULL AND TRIM(${imgUrlCol}) <> '' AND (LOWER(TRIM(${imgUrlCol})) LIKE 'https://%' OR LOWER(TRIM(${imgUrlCol})) LIKE 'http://%'))`;

  const licCol = `a.${safeIdent(s.awLicense)}`;
  const normLic = `LOWER(REPLACE(REPLACE(REPLACE(TRIM(${licCol}), '_', ' '), '-', ' '), '  ', ' '))`;
  const unconditionalList = Array.from(UNCONDITIONAL_IMAGE_LICENSES)
    .map((l) => `'${l}'`)
    .join(', ');
  const unconditionalExpr = `${normLic} IN (${unconditionalList})`;

  let ccBySaExpr = '0 = 1';
  if (s.awSourceUrl) {
    const srcCol = `a.${safeIdent(s.awSourceUrl)}`;
    const validSrc = `(${srcCol} IS NOT NULL AND TRIM(${srcCol}) <> '' AND (LOWER(TRIM(${srcCol})) LIKE 'https://%' OR LOWER(TRIM(${srcCol})) LIKE 'http://%'))`;
    const validArtist = `(ar.${safeIdent(s.artistName)} IS NOT NULL AND TRIM(ar.${safeIdent(s.artistName)}) <> '' AND LOWER(TRIM(ar.${safeIdent(s.artistName)})) <> 'unknown artist')`;
    const saList = Array.from(ATTRIBUTION_SHAREALIKE_LICENSES)
      .map((l) => `'${l}'`)
      .join(', ');
    ccBySaExpr = `(${normLic} IN (${saList}) AND ${validSrc} AND ${validArtist})`;
  }

  return `(${rawImgValid} AND (${unconditionalExpr} OR ${ccBySaExpr}))`;
}

export function getEnvStatus(): {
  configured: boolean;
  missingEnv: string[];
  envStatus: EnvPresence;
} {
  const host = process.env.TIDB_HOST?.trim() || '';
  const port = process.env.TIDB_PORT?.trim() || '';
  const user = process.env.TIDB_USER?.trim() || '';
  const password = process.env.TIDB_PASSWORD ?? '';
  const database = process.env.TIDB_DATABASE?.trim() || '';

  const envStatus: EnvPresence = {
    TIDB_HOST: host.length > 0,
    TIDB_PORT: port.length > 0,
    TIDB_USER: user.length > 0,
    TIDB_PASSWORD: password.length > 0,
    TIDB_DATABASE: database.length > 0,
  };

  const missingEnv: string[] = [];
  if (!envStatus.TIDB_HOST) missingEnv.push('TIDB_HOST');
  if (!envStatus.TIDB_USER) missingEnv.push('TIDB_USER');
  if (!envStatus.TIDB_PASSWORD) missingEnv.push('TIDB_PASSWORD');
  if (!envStatus.TIDB_DATABASE) missingEnv.push('TIDB_DATABASE');

  return {
    configured: missingEnv.length === 0,
    missingEnv,
    envStatus,
  };
}

function getPool(): Pool {
  const host = process.env.TIDB_HOST?.trim() || '';
  const rawPort = Number.parseInt(process.env.TIDB_PORT?.trim() || '4000', 10);
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 4000;
  const user = process.env.TIDB_USER?.trim() || '';
  const password = process.env.TIDB_PASSWORD ?? '';
  const database = process.env.TIDB_DATABASE?.trim() || '';

  const nextSignature = `${host}:${port}:${user}:${database}:${password.length}`;
  if (pool && poolSignature === nextSignature) {
    return pool;
  }

  if (pool) {
    pool.end().catch(() => {});
    pool = null;
    cachedSchema = null;
  }

  poolSignature = nextSignature;
  pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 5,
    connectTimeout: 8000,
    ssl: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
    },
  });

  return pool;
}

async function getSchemaRegistry(dbPool: Pool): Promise<SchemaRegistry> {
  if (cachedSchema && Date.now() - cachedSchema.loadedAt < SCHEMA_TTL_MS) {
    return cachedSchema;
  }

  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT TABLE_NAME, COLUMN_NAME, EXTRA
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()`
  );

  const tables: Record<string, TableColumns> = {};
  const autoIncrementCols = new Set<string>();
  for (const row of rows) {
    const tableName = String(row.TABLE_NAME || '').toLowerCase();
    const colName = String(row.COLUMN_NAME || '');
    const extra = String(row.EXTRA || '').toLowerCase();
    if (!tableName || !colName || !/^[a-zA-Z0-9_]+$/.test(colName)) continue;
    if (!tables[tableName]) {
      tables[tableName] = {};
    }
    tables[tableName][colName.toLowerCase()] = colName;
    if (extra.includes('auto_increment')) {
      autoIncrementCols.add(`${tableName}.${colName.toLowerCase()}`);
    }
  }

  cachedSchema = {
    tables,
    autoIncrementCols,
    loadedAt: Date.now(),
  };
  return cachedSchema;
}

function pickCol(cols: TableColumns | undefined, candidates: string[]): string | null {
  if (!cols) return null;
  for (const candidate of candidates) {
    const found = cols[candidate.toLowerCase()];
    if (found && /^[a-zA-Z0-9_]+$/.test(found)) {
      return found;
    }
  }
  return null;
}

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeDbError(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return '데이터베이스 연결 중 오류가 발생했습니다.';
  }
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return 'TIDB_HOST 주소를 찾을 수 없습니다. 호스트명을 확인해 주세요.';
  }
  if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT') {
    return 'TiDB Cloud 서버에 연결할 수 없습니다. 호스트, 포트(4000), 네트워크 허용 설정을 확인해 주세요.';
  }
  if (code === 'ER_ACCESS_DENIED_ERROR') {
    return 'TiDB Cloud 인증에 실패했습니다. TIDB_USER와 TIDB_PASSWORD를 확인해 주세요.';
  }
  if (code === 'ER_BAD_DB_ERROR') {
    return '지정한 데이터베이스(TIDB_DATABASE)를 찾을 수 없습니다.';
  }
  if (code.includes('CERT') || code.includes('SSL') || code.includes('TLS')) {
    return 'TLS 인증서 검증에 실패했습니다. TiDB Cloud TLS 연결 설정을 확인해 주세요.';
  }
  return code
    ? `데이터베이스 연결 오류 (${code})`
    : '데이터베이스 연결을 확인할 수 없습니다.';
}

function normalizeHex(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toUpperCase()}`;
  return null;
}

function formatYearDisplay(startRaw: unknown, endRaw: unknown): {
  creationYearStart: number | null;
  creationYearEnd: number | null;
  yearDisplay: string | null;
} {
  const start = startRaw != null && Number.isFinite(Number(startRaw)) ? Number(startRaw) : null;
  const end = endRaw != null && Number.isFinite(Number(endRaw)) ? Number(endRaw) : null;

  if (start !== null && end !== null) {
    return {
      creationYearStart: start,
      creationYearEnd: end,
      yearDisplay: start === end ? String(start) : `${start}–${end}`,
    };
  }
  if (start !== null) {
    return { creationYearStart: start, creationYearEnd: null, yearDisplay: String(start) };
  }
  if (end !== null) {
    return { creationYearStart: null, creationYearEnd: end, yearDisplay: String(end) };
  }
  return { creationYearStart: null, creationYearEnd: null, yearDisplay: null };
}

function parseOptionalBool(raw: unknown): boolean | null {
  if (raw === null || raw === undefined) return null;
  if (raw === 1 || raw === true || String(raw).toLowerCase() === 'true' || String(raw) === '1') {
    return true;
  }
  if (raw === 0 || raw === false || String(raw).toLowerCase() === 'false' || String(raw) === '0') {
    return false;
  }
  return null;
}

function resolveSchemaCols(registry: SchemaRegistry) {
  const awCols = registry.tables['artwork'];
  const artistCols = registry.tables['artist'];
  const museumCols = registry.tables['museum'];
  const styleCols = registry.tables['art_style'];
  const emotionCols = registry.tables['emotion'];
  const colorCols = registry.tables['artwork_color'];
  const csCols = registry.tables['artwork_color_stats'];
  const ratioViewCols = registry.tables['artwork_emotion_ratio'];
  const userCols = registry.tables['users'];
  const feedbackCols = registry.tables['user_feedback'];
  const prefCols = registry.tables['user_preference'];
  const collCols = registry.tables['collection'];
  const collAwCols = registry.tables['collection_artwork'];
  const collLikeCols = registry.tables['collection_like'];

  return {
    awId: pickCol(awCols, ['artwork_id', 'id']) || 'artwork_id',
    awTitle: pickCol(awCols, ['title', 'artwork_title', 'name']) || 'title',
    awArtistId: pickCol(awCols, ['artist_id']) || 'artist_id',
    awMuseumId: pickCol(awCols, ['museum_id']) || 'museum_id',
    awStyleId: pickCol(awCols, ['art_style_id', 'style_id']) || 'art_style_id',
    awYearStart: pickCol(awCols, ['creation_year_start', 'year_start']),
    awYearEnd: pickCol(awCols, ['creation_year_end', 'year_end']),
    awImageUrl: pickCol(awCols, ['image_url', 'img_url']) || 'image_url',
    awLicense: pickCol(awCols, ['image_license', 'license', 'rights_status']),
    awSourceUrl: pickCol(awCols, ['source_url', 'official_url', 'museum_url', 'url']),
    awOnView: pickCol(awCols, ['is_on_view']),
    awGallery: pickCol(awCols, ['gallery']),

    artistPk: pickCol(artistCols, ['artist_id', 'id']) || 'artist_id',
    artistName: pickCol(artistCols, ['name', 'artist_name', 'full_name']) || 'name',
    artistNat: pickCol(artistCols, ['nationality']),
    artistBirth: pickCol(artistCols, ['birth_year']),
    artistDeath: pickCol(artistCols, ['death_year']),

    museumPk: pickCol(museumCols, ['museum_id', 'id']) || 'museum_id',
    museumName: pickCol(museumCols, ['name', 'museum_name', 'name_en']) || 'name',
    museumSub: pickCol(museumCols, ['city', 'country', 'location']),

    stylePk: pickCol(styleCols, ['art_style_id', 'style_id', 'id']) || 'art_style_id',
    styleName: pickCol(styleCols, ['name', 'style_name', 'art_style_name', 'name_en']) || 'name',
    styleNameKr: pickCol(styleCols, ['style_name_kr', 'name_kr', 'name_ko']),

    emoPk: pickCol(emotionCols, ['emotion_id', 'id']) || 'emotion_id',
    emoName: pickCol(emotionCols, ['emotion_name', 'name']) || 'emotion_name',
    emoNameKr: pickCol(emotionCols, ['emotion_name_kr', 'name_ko']) || 'emotion_name_kr',

    colAid: pickCol(colorCols, ['artwork_id']) || 'artwork_id',
    colRank: pickCol(colorCols, ['color_rank', 'rank']) || 'color_rank',
    colHex: pickCol(colorCols, ['hex_code', 'hex']) || 'hex_code',
    colHue: pickCol(colorCols, ['hue']),
    colSat: pickCol(colorCols, ['saturation']),
    colLight: pickCol(colorCols, ['lightness']),
    colRatio: pickCol(colorCols, ['color_ratio', 'ratio']) || 'color_ratio',
    colFamily: pickCol(colorCols, ['color_family']) || 'color_family',

    csAid: pickCol(csCols, ['artwork_id']) || 'artwork_id',
    csAvgSat: pickCol(csCols, ['average_saturation']),
    csAvgLight: pickCol(csCols, ['average_lightness']),
    hasCsTable: Boolean(csCols),

    rvAid: pickCol(ratioViewCols, ['artwork_id']) || 'artwork_id',
    rvEid: pickCol(ratioViewCols, ['emotion_id']) || 'emotion_id',
    rvRatio: pickCol(ratioViewCols, ['emotion_ratio', 'ratio']) || 'emotion_ratio',

    userIdCol: pickCol(userCols, ['user_id', 'id']) || 'user_id',
    userUsernameCol: pickCol(userCols, ['username', 'user_name', 'name', 'nickname']),
    userDisplayCol: pickCol(userCols, ['display_name', 'nickname', 'name', 'username']),

    fbUserId: pickCol(feedbackCols, ['user_id']) || 'user_id',
    fbArtworkId: pickCol(feedbackCols, ['artwork_id']) || 'artwork_id',
    fbType: pickCol(feedbackCols, ['feedback_type', 'type', 'action', 'reaction']),
    fbIsLiked: pickCol(feedbackCols, ['is_liked', 'liked']),
    fbScore: pickCol(feedbackCols, ['rating', 'score', 'value']),
    fbCreated: pickCol(feedbackCols, ['created_at', 'updated_at', 'feedback_id', 'id']),

    prefUserId: pickCol(prefCols, ['user_id']) || 'user_id',
    prefType: pickCol(prefCols, ['preference_type']) || 'preference_type',
    prefValue: pickCol(prefCols, ['preference_value']) || 'preference_value',
    prefScore: pickCol(prefCols, ['preference_score']) || 'preference_score',

    collId: pickCol(collCols, ['collection_id', 'id']) || 'collection_id',
    collUserId: pickCol(collCols, ['user_id']) || 'user_id',
    collName: pickCol(collCols, ['collection_name', 'name', 'title']) || 'name',
    collDesc: pickCol(collCols, ['description', 'memo', 'note']),
    collIsPublic: pickCol(collCols, ['is_public']),
    collCreated: pickCol(collCols, ['created_at', 'updated_at']),

    caCollId: pickCol(collAwCols, ['collection_id']) || 'collection_id',
    caArtworkId: pickCol(collAwCols, ['artwork_id']) || 'artwork_id',
    caOrder: pickCol(collAwCols, ['added_at', 'created_at', 'sort_order', 'id']),

    hasCollLikeTable: Boolean(collLikeCols),
    clUserId: pickCol(collLikeCols, ['user_id']) || 'user_id',
    clCollId: pickCol(collLikeCols, ['collection_id']) || 'collection_id',
    clCreated: pickCol(collLikeCols, ['created_at']),
  };
}

export async function checkHealth(): Promise<HealthResponse> {
  const env = getEnvStatus();
  if (!env.configured) {
    return {
      status: 'unconfigured',
      configured: false,
      connected: false,
      tlsVerified: true,
      missingEnv: env.missingEnv,
      envStatus: env.envStatus,
      counts: null,
      error: null,
    };
  }

  try {
    const dbPool = getPool();
    await dbPool.query('SELECT 1 AS ping');

    const [
      [artworkRows],
      [artistRows],
      [museumRows],
      [styleRows],
      [emotionRows],
      [colorRows],
    ] = await Promise.all([
      dbPool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM artwork'),
      dbPool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM artist'),
      dbPool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM museum'),
      dbPool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM art_style'),
      dbPool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM artwork_emotion'),
      dbPool.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM artwork_color'),
    ]);

    return {
      status: 'ok',
      configured: true,
      connected: true,
      tlsVerified: true,
      missingEnv: [],
      envStatus: env.envStatus,
      counts: {
        artworks: Number(artworkRows[0]?.cnt ?? 0),
        artists: Number(artistRows[0]?.cnt ?? 0),
        museums: Number(museumRows[0]?.cnt ?? 0),
        styles: Number(styleRows[0]?.cnt ?? 0),
        emotions: Number(emotionRows[0]?.cnt ?? 0),
        colors: Number(colorRows[0]?.cnt ?? 0),
      },
      error: null,
    };
  } catch (err) {
    return {
      status: 'error',
      configured: true,
      connected: false,
      tlsVerified: true,
      missingEnv: [],
      envStatus: env.envStatus,
      counts: null,
      error: sanitizeDbError(err),
    };
  }
}

export async function getFilters(): Promise<FiltersResponse> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const [[museumRows], [styleRows], [emotionRows], [familyRows]] = await Promise.all([
    dbPool.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.museumPk)} AS id, ${safeIdent(s.museumName)} AS name${
        s.museumSub ? `, ${safeIdent(s.museumSub)} AS subLabel` : `, NULL AS subLabel`
      }
       FROM museum
       ORDER BY ${safeIdent(s.museumName)} ASC`
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.stylePk)} AS id, ${safeIdent(s.styleName)} AS name${
        s.styleNameKr ? `, ${safeIdent(s.styleNameKr)} AS name_kr` : ', NULL AS name_kr'
      }
       FROM art_style
       ORDER BY ${
         s.styleNameKr
           ? `COALESCE(NULLIF(TRIM(${safeIdent(s.styleNameKr)}), ''), ${safeIdent(s.styleName)})`
           : safeIdent(s.styleName)
       } ASC`
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.emoPk)} AS id, ${safeIdent(s.emoNameKr)} AS name, ${safeIdent(s.emoName)} AS subLabel
       FROM emotion
       ORDER BY ${safeIdent(s.emoPk)} ASC`
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT DISTINCT LOWER(TRIM(${safeIdent(s.colFamily)})) AS family
       FROM artwork_color
       WHERE ${safeIdent(s.colFamily)} IS NOT NULL AND TRIM(${safeIdent(s.colFamily)}) <> ''`
    ),
  ]);

  const presentFamilies = new Set<string>(
    familyRows.map((r) => String(r.family)).filter((f) => CANONICAL_COLOR_FAMILY_SET.has(f))
  );

  const colorFamilies: ColorFamilyOption[] = CANONICAL_COLOR_FAMILIES.filter((item) =>
    presentFamilies.has(item.id)
  );

  const museums: FilterOption[] = museumRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    subLabel: r.subLabel ? String(r.subLabel) : null,
  }));

  const styles: FilterOption[] = styleRows.map((r) => {
    const enName = String(r.name);
    const krName =
      r.name_kr != null && String(r.name_kr).trim() ? String(r.name_kr).trim() : null;
    return {
      id: String(r.id),
      name: enName,
      nameKr: krName,
      subLabel: krName ? enName : null,
    };
  });

  const emotions: FilterOption[] = emotionRows.map((r) => ({
    id: String(r.id),
    name: String(r.name || r.subLabel || ''),
    subLabel: r.subLabel ? String(r.subLabel) : null,
  }));

  return { museums, styles, emotions, colorFamilies };
}

async function fetchColorsForArtworks(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  artworkIds: string[]
): Promise<Map<string, ArtworkColor[]>> {
  const map = new Map<string, ArtworkColor[]>();
  if (artworkIds.length === 0) return map;

  const placeholders = artworkIds.map(() => '?').join(', ');
  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       ${safeIdent(s.colAid)} AS artwork_id,
       ${safeIdent(s.colRank)} AS color_rank,
       ${safeIdent(s.colHex)} AS hex_code,
       ${s.colHue ? `${safeIdent(s.colHue)} AS hue` : 'NULL AS hue'},
       ${s.colSat ? `${safeIdent(s.colSat)} AS saturation` : 'NULL AS saturation'},
       ${s.colLight ? `${safeIdent(s.colLight)} AS lightness` : 'NULL AS lightness'},
       ${safeIdent(s.colRatio)} AS color_ratio,
       ${safeIdent(s.colFamily)} AS color_family
     FROM artwork_color
     WHERE ${safeIdent(s.colAid)} IN (${placeholders})
     ORDER BY ${safeIdent(s.colAid)} ASC, ${safeIdent(s.colRank)} ASC`,
    artworkIds
  );

  for (const row of rows) {
    const aid = String(row.artwork_id);
    const list = map.get(aid) ?? [];
    if (list.length >= 5) continue;

    const hex = normalizeHex(row.hex_code);
    if (!hex) continue;

    const ratio = Number(row.color_ratio);
    list.push({
      rank: Number(row.color_rank ?? list.length + 1),
      hex,
      hue: row.hue != null ? Number(row.hue) : null,
      saturation: row.saturation != null ? Number(row.saturation) : null,
      lightness: row.lightness != null ? Number(row.lightness) : null,
      ratio: Number.isFinite(ratio) ? ratio : 0,
      colorFamily: row.color_family ? String(row.color_family) : null,
    });
    map.set(aid, list);
  }

  return map;
}

async function fetchTopEmotionsForArtworks(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  artworkIds: string[]
): Promise<Map<string, ArtworkEmotion>> {
  const map = new Map<string, ArtworkEmotion>();
  if (artworkIds.length === 0) return map;

  const placeholders = artworkIds.map(() => '?').join(', ');
  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       aer.${safeIdent(s.rvAid)} AS artwork_id,
       aer.${safeIdent(s.rvEid)} AS emotion_id,
       aer.${safeIdent(s.rvRatio)} AS emotion_ratio,
       e.${safeIdent(s.emoName)} AS emotion_name,
       e.${safeIdent(s.emoNameKr)} AS emotion_name_kr
     FROM artwork_emotion_ratio aer
     INNER JOIN emotion e ON aer.${safeIdent(s.rvEid)} = e.${safeIdent(s.emoPk)}
     WHERE aer.${safeIdent(s.rvAid)} IN (${placeholders})
     ORDER BY aer.${safeIdent(s.rvAid)} ASC, aer.${safeIdent(s.rvRatio)} DESC, aer.${safeIdent(s.rvEid)} ASC`,
    artworkIds
  );

  for (const r of rows) {
    const aid = String(r.artwork_id);
    if (map.has(aid)) continue;
    const ratio = Number(r.emotion_ratio ?? 0);
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    map.set(aid, {
      emotionId: String(r.emotion_id),
      name: String(r.emotion_name ?? ''),
      nameKr: String(r.emotion_name_kr || r.emotion_name || ''),
      ratio,
    });
  }

  return map;
}

async function fetchEmotionsForArtwork(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  artworkId: string
): Promise<ArtworkEmotion[]> {
  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       e.${safeIdent(s.emoPk)} AS emotion_id,
       e.${safeIdent(s.emoName)} AS emotion_name,
       e.${safeIdent(s.emoNameKr)} AS emotion_name_kr,
       COALESCE(aer.${safeIdent(s.rvRatio)}, 0) AS emotion_ratio
     FROM emotion e
     LEFT JOIN artwork_emotion_ratio aer
       ON aer.${safeIdent(s.rvEid)} = e.${safeIdent(s.emoPk)} AND aer.${safeIdent(s.rvAid)} = ?
     ORDER BY emotion_ratio DESC, e.${safeIdent(s.emoPk)} ASC`,
    [artworkId]
  );

  const hasAnyRatio = rows.some((r) => Number(r.emotion_ratio) > 0);
  if (!hasAnyRatio) return [];

  return rows.map((r) => ({
    emotionId: String(r.emotion_id),
    name: String(r.emotion_name ?? ''),
    nameKr: String(r.emotion_name_kr || r.emotion_name || ''),
    ratio: Number(r.emotion_ratio ?? 0),
  }));
}

function mapRowToArtworkSummary(
  row: RowDataPacket,
  colorsMap: Map<string, ArtworkColor[]>,
  emotionsMap: Map<string, ArtworkEmotion>
): ArtworkSummary {
  const id = String(row.artwork_id);
  const rawImg = sanitizeHttpUrl(row.image_url);
  const sourceUrl = sanitizeHttpUrl(row.source_url);
  const license = evaluateImageLicense(row.image_license, {
    sourceUrl,
    artistName: row.artist_name,
    allowAttributionLicense: true,
  });
  const years = formatYearDisplay(row.creation_year_start, row.creation_year_end);

  let imageStatus: ImageVerificationStatus;
  if (license.verified && rawImg !== null) {
    imageStatus = 'verified';
  } else if (license.missingAttribution) {
    imageStatus = 'missing_attribution';
  } else if (license.verified && rawImg === null) {
    imageStatus = 'missing_url';
  } else {
    imageStatus = 'license_unverified';
  }

  return {
    id,
    title: String(row.title ?? 'Untitled'),
    artistName: row.artist_name ? String(row.artist_name) : 'Unknown Artist',
    creationYearStart: years.creationYearStart,
    creationYearEnd: years.creationYearEnd,
    yearDisplay: years.yearDisplay,
    museumId: row.museum_id != null ? String(row.museum_id) : null,
    museumName: row.museum_name ? String(row.museum_name) : null,
    styleId: row.art_style_id != null ? String(row.art_style_id) : null,
    styleName: row.style_name ? String(row.style_name) : null,
    styleNameKr:
      row.style_name_kr != null && String(row.style_name_kr).trim()
        ? String(row.style_name_kr).trim()
        : null,
    imageUrl: imageStatus === 'verified' ? rawImg : null,
    sourceUrl,
    rightsVerified: imageStatus === 'verified',
    imageLicense: license.label,
    imageStatus,
    requiresAttribution: license.requiresAttribution,
    isOnView: parseOptionalBool(row.is_on_view),
    gallery: row.gallery != null && String(row.gallery).trim() ? String(row.gallery).trim() : null,
    colors: colorsMap.get(id) ?? [],
    topEmotion: emotionsMap.get(id) ?? null,
  };
}

function artworkSelectColumns(s: ReturnType<typeof resolveSchemaCols>): string {
  return `
    a.${safeIdent(s.awId)} AS artwork_id,
    a.${safeIdent(s.awTitle)} AS title,
    a.${safeIdent(s.awArtistId)} AS artist_id,
    a.${safeIdent(s.awMuseumId)} AS museum_id,
    a.${safeIdent(s.awStyleId)} AS art_style_id,
    ${s.awYearStart ? `a.${safeIdent(s.awYearStart)} AS creation_year_start` : 'NULL AS creation_year_start'},
    ${s.awYearEnd ? `a.${safeIdent(s.awYearEnd)} AS creation_year_end` : 'NULL AS creation_year_end'},
    a.${safeIdent(s.awImageUrl)} AS image_url,
    ${s.awLicense ? `a.${safeIdent(s.awLicense)} AS image_license` : 'NULL AS image_license'},
    ${s.awSourceUrl ? `a.${safeIdent(s.awSourceUrl)} AS source_url` : 'NULL AS source_url'},
    ${s.awOnView ? `a.${safeIdent(s.awOnView)} AS is_on_view` : 'NULL AS is_on_view'},
    ${s.awGallery ? `a.${safeIdent(s.awGallery)} AS gallery` : 'NULL AS gallery'},
    ar.${safeIdent(s.artistName)} AS artist_name,
    m.${safeIdent(s.museumName)} AS museum_name,
    st.${safeIdent(s.styleName)} AS style_name,
    ${s.styleNameKr ? `st.${safeIdent(s.styleNameKr)} AS style_name_kr` : 'NULL AS style_name_kr'}
  `;
}

function artworkJoins(s: ReturnType<typeof resolveSchemaCols>): string {
  return `
    LEFT JOIN artist ar ON a.${safeIdent(s.awArtistId)} = ar.${safeIdent(s.artistPk)}
    LEFT JOIN museum m ON a.${safeIdent(s.awMuseumId)} = m.${safeIdent(s.museumPk)}
    LEFT JOIN art_style st ON a.${safeIdent(s.awStyleId)} = st.${safeIdent(s.stylePk)}
  `;
}

export interface ArtworkQueryOptions {
  q?: string;
  museumId?: string;
  styleId?: string;
  emotionId?: string;
  emotionMinRatio?: number;
  colorFamily?: string;
  onlyVerified?: boolean;
  page?: number;
  limit?: number;
}

export async function queryArtworks(options: ArtworkQueryOptions): Promise<ArtworksListResponse> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const onlyVerified = options.onlyVerified !== false;
  const whereParts: string[] = [];
  const params: (string | number)[] = [];

  if (onlyVerified) {
    whereParts.push(verifiedArtworkSqlCondition(s));
  }

  const q = options.q?.trim();
  if (q) {
    const likeTerm = `%${q}%`;
    whereParts.push(`(a.${safeIdent(s.awTitle)} LIKE ? OR ar.${safeIdent(s.artistName)} LIKE ?)`);
    params.push(likeTerm, likeTerm);
  }

  if (options.museumId) {
    whereParts.push(`a.${safeIdent(s.awMuseumId)} = ?`);
    params.push(options.museumId);
  }

  if (options.styleId) {
    whereParts.push(`a.${safeIdent(s.awStyleId)} = ?`);
    params.push(options.styleId);
  }

  if (options.colorFamily) {
    const family = options.colorFamily.trim().toLowerCase();
    if (CANONICAL_COLOR_FAMILY_SET.has(family)) {
      whereParts.push(
        `EXISTS (
          SELECT 1
          FROM artwork_color ac
          WHERE ac.${safeIdent(s.colAid)} = a.${safeIdent(s.awId)}
            AND LOWER(TRIM(ac.${safeIdent(s.colFamily)})) = ?
          GROUP BY ac.${safeIdent(s.colAid)}
          HAVING SUM(ac.${safeIdent(s.colRatio)}) >= ?
        )`
      );
      params.push(family, 0.2);
    }
  }

  if (options.emotionId) {
    const minRatio =
      options.emotionMinRatio !== undefined &&
      Number.isFinite(options.emotionMinRatio) &&
      options.emotionMinRatio >= 0 &&
      options.emotionMinRatio <= 1
        ? options.emotionMinRatio
        : 0.2;

    whereParts.push(
      `EXISTS (
        SELECT 1
        FROM artwork_emotion_ratio aer
        WHERE aer.${safeIdent(s.rvAid)} = a.${safeIdent(s.awId)}
          AND aer.${safeIdent(s.rvEid)} = ?
          AND aer.${safeIdent(s.rvRatio)} >= ?
      )`
    );
    params.push(options.emotionId, minRatio);
  }

  const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(60, Math.max(1, options.limit ?? 24));
  const offset = (page - 1) * limit;

  const baseJoins = artworkJoins(s);

  const [countRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
     FROM artwork a
     ${baseJoins}
     ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT ${artworkSelectColumns(s)}
     FROM artwork a
     ${baseJoins}
     ${whereClause}
     ORDER BY a.${safeIdent(s.awId)} ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const artworkIds = rows.map((r) => String(r.artwork_id));
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, artworkIds),
    fetchTopEmotionsForArtworks(dbPool, s, artworkIds),
  ]);

  const items: ArtworkSummary[] = rows.map((row) =>
    mapRowToArtworkSummary(row, colorsMap, emotionsMap)
  );

  return {
    items,
    total,
    page,
    limit,
    hasMore: offset + items.length < total,
    onlyVerified,
  };
}

export async function getArtworkDetail(artworkId: string): Promise<ArtworkDetail | null> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const artistMetaSelect = [
    s.artistNat ? `ar.${safeIdent(s.artistNat)} AS artist_nationality` : 'NULL AS artist_nationality',
    s.artistBirth ? `ar.${safeIdent(s.artistBirth)} AS artist_birth_year` : 'NULL AS artist_birth_year',
    s.artistDeath ? `ar.${safeIdent(s.artistDeath)} AS artist_death_year` : 'NULL AS artist_death_year',
  ].join(', ');

  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT ${artworkSelectColumns(s)}, ${artistMetaSelect}
     FROM artwork a
     ${artworkJoins(s)}
     WHERE a.${safeIdent(s.awId)} = ?
     LIMIT 1`,
    [artworkId]
  );

  if (rows.length === 0) return null;
  const row = rows[0];
  const id = String(row.artwork_id);

  const csPromise =
    s.hasCsTable && (s.csAvgSat || s.csAvgLight)
      ? dbPool.query<RowDataPacket[]>(
          `SELECT
             ${s.csAvgSat ? `${safeIdent(s.csAvgSat)} AS average_saturation` : 'NULL AS average_saturation'},
             ${s.csAvgLight ? `${safeIdent(s.csAvgLight)} AS average_lightness` : 'NULL AS average_lightness'}
           FROM artwork_color_stats
           WHERE ${safeIdent(s.csAid)} = ?
           LIMIT 1`,
          [id]
        )
      : Promise.resolve<[RowDataPacket[], unknown]>([[], undefined]);

  const [colorsMap, emotions, [csRows]] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, [id]),
    fetchEmotionsForArtwork(dbPool, s, id),
    csPromise,
  ]);

  const colors = colorsMap.get(id) ?? [];
  const colorStats: ArtworkColorStats | null =
    csRows.length > 0
      ? {
          averageSaturation:
            csRows[0].average_saturation != null ? Number(csRows[0].average_saturation) : null,
          averageLightness:
            csRows[0].average_lightness != null ? Number(csRows[0].average_lightness) : null,
        }
      : null;

  const hasColorData = colors.length > 0;
  const hasEmotionData = emotions.length > 0;
  const baseStyleId = row.art_style_id != null ? String(row.art_style_id) : null;

  let similarityMode: SimilarityMode = 'none';
  let similarArtworks: ArtworkSummary[] = [];

  if (hasColorData && hasEmotionData) {
    similarityMode = 'combined';
    const [simRows] = await dbPool.query<RowDataPacket[]>(
      `WITH base_color AS (
         SELECT LOWER(TRIM(${safeIdent(s.colFamily)})) AS color_family, SUM(${safeIdent(s.colRatio)}) AS ratio
         FROM artwork_color
         WHERE ${safeIdent(s.colAid)} = ? AND ${safeIdent(s.colFamily)} IS NOT NULL AND TRIM(${safeIdent(s.colFamily)}) <> ''
         GROUP BY LOWER(TRIM(${safeIdent(s.colFamily)}))
       ),
       cand_color AS (
         SELECT ${safeIdent(s.colAid)} AS artwork_id, LOWER(TRIM(${safeIdent(s.colFamily)})) AS color_family, SUM(${safeIdent(s.colRatio)}) AS ratio
         FROM artwork_color
         WHERE ${safeIdent(s.colAid)} <> ? AND ${safeIdent(s.colFamily)} IS NOT NULL AND TRIM(${safeIdent(s.colFamily)}) <> ''
         GROUP BY ${safeIdent(s.colAid)}, LOWER(TRIM(${safeIdent(s.colFamily)}))
       ),
       color_sim AS (
         SELECT cc.artwork_id, SUM(LEAST(bc.ratio, cc.ratio)) AS sim
         FROM cand_color cc
         INNER JOIN base_color bc ON cc.color_family = bc.color_family
         GROUP BY cc.artwork_id
       ),
       emotion_sim AS (
         SELECT aer.${safeIdent(s.rvAid)} AS artwork_id, SUM(LEAST(baer.${safeIdent(s.rvRatio)}, aer.${safeIdent(s.rvRatio)})) AS sim
         FROM artwork_emotion_ratio aer
         INNER JOIN artwork_emotion_ratio baer
           ON aer.${safeIdent(s.rvEid)} = baer.${safeIdent(s.rvEid)} AND baer.${safeIdent(s.rvAid)} = ?
         WHERE aer.${safeIdent(s.rvAid)} <> ?
         GROUP BY aer.${safeIdent(s.rvAid)}
       )
       SELECT
         ${artworkSelectColumns(s)},
         COALESCE(cs.sim, 0) AS color_similarity,
         COALESCE(es.sim, 0) AS emotion_similarity,
         CASE WHEN ? IS NOT NULL AND a.${safeIdent(s.awStyleId)} = ? THEN 1 ELSE 0 END AS style_similarity,
         (
           COALESCE(cs.sim, 0) * 0.5 +
           COALESCE(es.sim, 0) * 0.3 +
           (CASE WHEN ? IS NOT NULL AND a.${safeIdent(s.awStyleId)} = ? THEN 1 ELSE 0 END) * 0.2
         ) * 100 AS total_similarity
       FROM artwork a
       ${artworkJoins(s)}
       LEFT JOIN color_sim cs ON cs.artwork_id = a.${safeIdent(s.awId)}
       LEFT JOIN emotion_sim es ON es.artwork_id = a.${safeIdent(s.awId)}
       WHERE a.${safeIdent(s.awId)} <> ?
         AND EXISTS (SELECT 1 FROM artwork_color ac2 WHERE ac2.${safeIdent(s.colAid)} = a.${safeIdent(s.awId)})
         AND EXISTS (SELECT 1 FROM artwork_emotion_ratio aer2 WHERE aer2.${safeIdent(s.rvAid)} = a.${safeIdent(s.awId)})
       ORDER BY CASE WHEN ${verifiedArtworkSqlCondition(s)} THEN 0 ELSE 1 END ASC, total_similarity DESC, a.${safeIdent(s.awId)} ASC
       LIMIT 10`,
      [
        id,
        id,
        id,
        id,
        baseStyleId,
        baseStyleId,
        baseStyleId,
        baseStyleId,
        id,
      ]
    );

    const simIds = simRows.map((r) => String(r.artwork_id));
    const [simColorsMap, simEmotionsMap] = await Promise.all([
      fetchColorsForArtworks(dbPool, s, simIds),
      fetchTopEmotionsForArtworks(dbPool, s, simIds),
    ]);

    similarArtworks = simRows.map((sr) => ({
      ...mapRowToArtworkSummary(sr, simColorsMap, simEmotionsMap),
      similarityScore: Math.round(Number(sr.total_similarity ?? 0) * 10) / 10,
      colorSimilarity: Number(sr.color_similarity ?? 0),
      emotionSimilarity: Number(sr.emotion_similarity ?? 0),
      styleMatch: Number(sr.style_similarity ?? 0) === 1,
      emotionOverlapScore: null,
    }));
  } else if (!hasColorData && hasEmotionData) {
    similarityMode = 'emotion_only';
    const [emoRows] = await dbPool.query<RowDataPacket[]>(
      `WITH emotion_sim AS (
         SELECT aer.${safeIdent(s.rvAid)} AS artwork_id, SUM(LEAST(baer.${safeIdent(s.rvRatio)}, aer.${safeIdent(s.rvRatio)})) * 100 AS emotion_overlap
         FROM artwork_emotion_ratio aer
         INNER JOIN artwork_emotion_ratio baer
           ON aer.${safeIdent(s.rvEid)} = baer.${safeIdent(s.rvEid)} AND baer.${safeIdent(s.rvAid)} = ?
         WHERE aer.${safeIdent(s.rvAid)} <> ?
         GROUP BY aer.${safeIdent(s.rvAid)}
       )
       SELECT
         ${artworkSelectColumns(s)},
         es.emotion_overlap
       FROM artwork a
       INNER JOIN emotion_sim es ON es.artwork_id = a.${safeIdent(s.awId)}
       ${artworkJoins(s)}
       ORDER BY CASE WHEN ${verifiedArtworkSqlCondition(s)} THEN 0 ELSE 1 END ASC, es.emotion_overlap DESC, a.${safeIdent(s.awId)} ASC
       LIMIT 10`,
      [id, id]
    );

    const simIds = emoRows.map((r) => String(r.artwork_id));
    const [simColorsMap, simEmotionsMap] = await Promise.all([
      fetchColorsForArtworks(dbPool, s, simIds),
      fetchTopEmotionsForArtworks(dbPool, s, simIds),
    ]);

    similarArtworks = emoRows.map((sr) => ({
      ...mapRowToArtworkSummary(sr, simColorsMap, simEmotionsMap),
      similarityScore: null,
      colorSimilarity: null,
      emotionSimilarity: null,
      styleMatch: null,
      emotionOverlapScore: Math.round(Number(sr.emotion_overlap ?? 0) * 10) / 10,
    }));
  }

  const baseSummary = mapRowToArtworkSummary(
    row,
    new Map([[id, colors]]),
    emotions.length > 0 ? new Map([[id, emotions[0]]]) : new Map()
  );

  const artistMetaParts: string[] = [];
  if (row.artist_nationality) artistMetaParts.push(String(row.artist_nationality));
  if (row.artist_birth_year || row.artist_death_year) {
    const b = row.artist_birth_year ? String(row.artist_birth_year) : '';
    const d = row.artist_death_year ? String(row.artist_death_year) : '';
    artistMetaParts.push(`${b}–${d}`);
  }

  return {
    ...baseSummary,
    artistMeta: artistMetaParts.length > 0 ? artistMetaParts.join(' · ') : null,
    emotions,
    colorStats,
    similarityMode,
    similarArtworks,
  };
}

// ============================================================================
// Per-User Auth, Isolated Taste Profiles, Recommendations, Likes & Collections
// ============================================================================

function isWriteDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object' || !('code' in err)) return false;
  const code = String((err as { code?: unknown }).code || '');
  return (
    code === 'ER_TABLEACCESS_DENIED_ERROR' ||
    code === 'ER_DBACCESS_DENIED_ERROR' ||
    code === 'ER_SPECIFIC_ACCESS_DENIED_ERROR'
  );
}

function formatPctReason(ratio: number): string {
  const pct = Math.round(ratio * 1000) / 10;
  return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

function buildRecommendationReason(params: {
  colorSim: number;
  emotionSim: number;
  stylePref: number;
  matchedColorFamily: string | null;
  matchedEmotionKr: string | null;
  styleName: string | null;
}): string {
  const parts: string[] = [];
  if (params.colorSim > 0) {
    const cf = params.matchedColorFamily
      ? CANONICAL_COLOR_MAP.get(params.matchedColorFamily.toLowerCase())?.name ||
        params.matchedColorFamily
      : null;
    parts.push(
      cf
        ? `선호 색감(${cf}) 일치도 ${formatPctReason(params.colorSim)}`
        : `색감 일치도 ${formatPctReason(params.colorSim)}`
    );
  }
  if (params.emotionSim > 0) {
    parts.push(
      params.matchedEmotionKr
        ? `주요 공감 감정 '${params.matchedEmotionKr}' 등 감정 일치도 ${formatPctReason(params.emotionSim)}`
        : `감정 일치도 ${formatPctReason(params.emotionSim)}`
    );
  }
  if (params.stylePref > 0 && params.styleName) {
    parts.push(`선호 사조 ${params.styleName}(${formatPctReason(params.stylePref)}) 반영`);
  }
  if (parts.length === 0) {
    return '선택한 작품들과의 색감·감정·사조 종합 점수를 바탕으로 추천되었습니다.';
  }
  return parts.join(' · ');
}

export async function registerDbUser(
  nickname: string,
  email: string
): Promise<{
  ok: boolean;
  reason?: 'EMAIL_EXISTS' | 'DB_WRITE_DENIED';
  userId?: number;
  nickname?: string;
  email?: string;
}> {
  const dbPool = getPool();
  const cleanNick = nickname.trim().slice(0, 60);
  const cleanEmail = email.trim().toLowerCase().slice(0, 120);

  const [existing] = await dbPool.query<RowDataPacket[]>(
    `SELECT user_id FROM users WHERE LOWER(email) = ? LIMIT 1`,
    [cleanEmail]
  );
  if (existing.length > 0) {
    return { ok: false, reason: 'EMAIL_EXISTS' };
  }

  try {
    const [insertRes] = await dbPool.query<ResultSetHeader>(
      `INSERT INTO users (nickname, email) VALUES (?, ?)`,
      [cleanNick, cleanEmail]
    );
    const userId = Number(insertRes.insertId);
    if (!Number.isInteger(userId) || userId <= 3) {
      throw new Error('유효한 신규 이용자 ID를 생성하지 못했습니다.');
    }
    return { ok: true, userId, nickname: cleanNick, email: cleanEmail };
  } catch (err) {
    if (isWriteDeniedError(err)) {
      return { ok: false, reason: 'DB_WRITE_DENIED' };
    }
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      String((err as { code?: unknown }).code) === 'ER_DUP_ENTRY'
    ) {
      return { ok: false, reason: 'EMAIL_EXISTS' };
    }
    throw err;
  }
}

export async function getDbUserRecord(
  userId: number
): Promise<{ user: DemoUser; email: string | null } | null> {
  if (!Number.isInteger(userId) || userId <= 3) return null;
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       ${safeIdent(s.userIdCol)} AS user_id,
       ${s.userUsernameCol ? `${safeIdent(s.userUsernameCol)} AS username` : `CONCAT('user_', ${safeIdent(s.userIdCol)}) AS username`},
       ${s.userDisplayCol ? `${safeIdent(s.userDisplayCol)} AS display_name` : `CONCAT('user_', ${safeIdent(s.userIdCol)}) AS display_name`},
       email
     FROM users
     WHERE ${safeIdent(s.userIdCol)} = ?
       AND ${safeIdent(s.userIdCol)} > 3
     LIMIT 1`,
    [userId]
  );

  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    user: {
      userId: Number(r.user_id),
      username: String(r.username || `member_${r.user_id}`),
      displayName: String(r.display_name || r.username || `member_${r.user_id}`),
      mode: 'user',
    },
    email: r.email ? String(r.email) : null,
  };
}

export async function getDbUserLikedIds(userId: number): Promise<string[]> {
  if (!Number.isInteger(userId) || userId <= 3) return [];
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const likedCondition = s.fbIsLiked
    ? `AND ${safeIdent(s.fbIsLiked)} = 1`
    : '';
  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT ${safeIdent(s.fbArtworkId)} AS artwork_id
     FROM user_feedback
     WHERE ${safeIdent(s.fbUserId)} = ? ${likedCondition}`,
    [userId]
  );
  return rows.map((r) => String(r.artwork_id));
}

function normalizePrefScore(raw: unknown): number {
  const val = Number(raw ?? 0);
  if (!Number.isFinite(val)) return 0;
  return val;
}

export async function getDbUserTaste(userId: number): Promise<UserTasteResponse> {
  const userRecord = await getDbUserRecord(userId);
  if (!userRecord) {
    throw new Error('이용자 정보를 찾을 수 없습니다.');
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const likedWhereParts = [`uf.${safeIdent(s.fbUserId)} = ?`];
  if (s.fbIsLiked) {
    likedWhereParts.push(`uf.${safeIdent(s.fbIsLiked)} = 1`);
  } else if (s.fbType) {
    likedWhereParts.push(`LOWER(TRIM(uf.${safeIdent(s.fbType)})) IN ('like', 'liked', 'favorite')`);
  } else if (s.fbScore) {
    likedWhereParts.push(`uf.${safeIdent(s.fbScore)} > 0`);
  }

  const [[prefRows], [emotionRows], [styleRows], [likedRows]] = await Promise.all([
    dbPool.query<RowDataPacket[]>(
      `SELECT
         ${safeIdent(s.prefType)} AS preference_type,
         ${safeIdent(s.prefValue)} AS preference_value,
         ${safeIdent(s.prefScore)} AS preference_score
       FROM user_preference
       WHERE ${safeIdent(s.prefUserId)} = ?
       ORDER BY ${safeIdent(s.prefType)} ASC, ${safeIdent(s.prefScore)} DESC`,
      [userId]
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.emoPk)} AS id, ${safeIdent(s.emoName)} AS name, ${safeIdent(s.emoNameKr)} AS name_kr
       FROM emotion`
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.stylePk)} AS id, ${safeIdent(s.styleName)} AS name${
        s.styleNameKr ? `, ${safeIdent(s.styleNameKr)} AS name_kr` : ', NULL AS name_kr'
      }
       FROM art_style`
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT ${artworkSelectColumns(s)}
       FROM user_feedback uf
       INNER JOIN artwork a ON uf.${safeIdent(s.fbArtworkId)} = a.${safeIdent(s.awId)}
       ${artworkJoins(s)}
       WHERE ${likedWhereParts.join(' AND ')}
       ORDER BY ${s.fbCreated ? `uf.${safeIdent(s.fbCreated)} DESC` : `a.${safeIdent(s.awId)} ASC`}`,
      [userId]
    ),
  ]);

  const emotionById = new Map<string, { name: string; nameKr: string }>();
  const emotionByName = new Map<string, { name: string; nameKr: string }>();
  for (const er of emotionRows) {
    const info = {
      name: String(er.name ?? ''),
      nameKr: String(er.name_kr || er.name || ''),
    };
    emotionById.set(String(er.id), info);
    if (info.name) emotionByName.set(info.name.toLowerCase(), info);
  }

  const styleById = new Map<string, { name: string; nameKr: string | null }>();
  const styleByName = new Map<string, { name: string; nameKr: string | null }>();
  for (const sr of styleRows) {
    const enName = String(sr.name ?? '');
    const krName =
      sr.name_kr != null && String(sr.name_kr).trim() ? String(sr.name_kr).trim() : null;
    const info = { name: enName, nameKr: krName };
    styleById.set(String(sr.id), info);
    if (enName) styleByName.set(enName.toLowerCase(), info);
  }

  const colorPreferences: PreferenceItem[] = [];
  const emotionPreferences: PreferenceItem[] = [];
  const stylePreferences: PreferenceItem[] = [];

  for (const row of prefRows) {
    const type = String(row.preference_type || '').trim().toLowerCase();
    const rawVal = String(row.preference_value ?? '').trim();
    const rawScore = normalizePrefScore(row.preference_score);
    const score = rawScore > 1.0001 ? rawScore / 100 : rawScore;

    if (type === 'color') {
      const cf = CANONICAL_COLOR_MAP.get(rawVal.toLowerCase());
      colorPreferences.push({
        value: rawVal,
        label: cf ? cf.name : rawVal,
        swatchHex: cf ? cf.swatchHex : '#7A766F',
        score,
      });
    } else if (type === 'emotion') {
      const emo = emotionById.get(rawVal) || emotionByName.get(rawVal.toLowerCase()) || null;
      emotionPreferences.push({
        value: rawVal,
        label: emo ? emo.nameKr : rawVal,
        subLabel: emo ? emo.name : null,
        score,
      });
    } else if (type === 'style') {
      const st = styleById.get(rawVal) || styleByName.get(rawVal.toLowerCase()) || null;
      const resolvedLabel = st ? st.nameKr || st.name : rawVal;
      stylePreferences.push({
        value: rawVal,
        label: resolvedLabel,
        subLabel: st ? st.name : null,
        score,
      });
    }
  }

  const likedIds = likedRows.map((r) => String(r.artwork_id));
  const [likedColorsMap, likedEmotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, likedIds),
    fetchTopEmotionsForArtworks(dbPool, s, likedIds),
  ]);

  const likedArtworks = likedRows.map((r) =>
    mapRowToArtworkSummary(r, likedColorsMap, likedEmotionsMap)
  );

  return {
    user: userRecord.user,
    savedToDb: true,
    persistenceNotice: `인증된 개인 계정(${userRecord.user.username})의 user_feedback과 user_preference VIEW에서 실시간으로 조회했습니다.`,
    colorPreferences,
    emotionPreferences,
    stylePreferences,
    likedArtworks,
  };
}

export async function getGuestUserTaste(likedArtworkIds: string[]): Promise<UserTasteResponse> {
  const guestUser: DemoUser = {
    userId: null,
    username: 'guest_session',
    displayName: '독립 시연 세션',
    mode: 'guest',
  };
  const persistenceNotice =
    '비인증 시연용 세션에서 계산된 취향 결과입니다. 데이터베이스(TiDB)에는 저장되지 않았으며, 새로고침 후에도 현재 브라우저 세션에서 유지됩니다.';

  const cleanIds = Array.from(
    new Set(likedArtworkIds.map((id) => id.trim()).filter((id) => id.length > 0 && id.length <= 64))
  );
  if (cleanIds.length === 0) {
    return {
      user: guestUser,
      savedToDb: false,
      persistenceNotice,
      colorPreferences: [],
      emotionPreferences: [],
      stylePreferences: [],
      likedArtworks: [],
    };
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const computed = await computeSessionPreferences(dbPool, s, cleanIds);
  return {
    user: guestUser,
    savedToDb: false,
    persistenceNotice,
    ...computed,
  };
}

async function computeSessionPreferences(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  artworkIds: string[]
): Promise<{
  colorPreferences: PreferenceItem[];
  emotionPreferences: PreferenceItem[];
  stylePreferences: PreferenceItem[];
  likedArtworks: ArtworkSummary[];
}> {
  const placeholders = artworkIds.map(() => '?').join(', ');

  const [[selectedRows], [colorPrefRows], [emotionPrefRows], [stylePrefRows]] = await Promise.all([
    dbPool.query<RowDataPacket[]>(
      `SELECT ${artworkSelectColumns(s)}
       FROM artwork a
       ${artworkJoins(s)}
       WHERE a.${safeIdent(s.awId)} IN (${placeholders})`,
      artworkIds
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT
         LOWER(TRIM(${safeIdent(s.colFamily)})) AS pref_value,
         SUM(${safeIdent(s.colRatio)}) AS raw_sum
       FROM artwork_color
       WHERE ${safeIdent(s.colAid)} IN (${placeholders})
         AND ${safeIdent(s.colFamily)} IS NOT NULL AND TRIM(${safeIdent(s.colFamily)}) <> ''
       GROUP BY LOWER(TRIM(${safeIdent(s.colFamily)}))
       ORDER BY raw_sum DESC`,
      artworkIds
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT
         e.${safeIdent(s.emoPk)} AS emotion_id,
         e.${safeIdent(s.emoName)} AS emotion_name,
         e.${safeIdent(s.emoNameKr)} AS emotion_name_kr,
         AVG(aer.${safeIdent(s.rvRatio)}) AS avg_ratio
       FROM artwork_emotion_ratio aer
       INNER JOIN emotion e ON aer.${safeIdent(s.rvEid)} = e.${safeIdent(s.emoPk)}
       WHERE aer.${safeIdent(s.rvAid)} IN (${placeholders})
       GROUP BY e.${safeIdent(s.emoPk)}, e.${safeIdent(s.emoName)}, e.${safeIdent(s.emoNameKr)}
       ORDER BY avg_ratio DESC`,
      artworkIds
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT
         st.${safeIdent(s.stylePk)} AS style_id,
         st.${safeIdent(s.styleName)} AS style_name,
         ${s.styleNameKr ? `st.${safeIdent(s.styleNameKr)} AS style_name_kr` : 'NULL AS style_name_kr'},
         COUNT(*) AS cnt
       FROM artwork a
       INNER JOIN art_style st ON a.${safeIdent(s.awStyleId)} = st.${safeIdent(s.stylePk)}
       WHERE a.${safeIdent(s.awId)} IN (${placeholders})
       GROUP BY st.${safeIdent(s.stylePk)}, st.${safeIdent(s.styleName)}${
         s.styleNameKr ? `, st.${safeIdent(s.styleNameKr)}` : ''
       }
       ORDER BY cnt DESC`,
      artworkIds
    ),
  ]);

  const totalColorSum = colorPrefRows.reduce((acc, r) => acc + Number(r.raw_sum ?? 0), 0);
  const colorPreferences: PreferenceItem[] = colorPrefRows.map((r) => {
    const val = String(r.pref_value);
    const cf = CANONICAL_COLOR_MAP.get(val.toLowerCase());
    return {
      value: val,
      label: cf ? cf.name : val,
      swatchHex: cf ? cf.swatchHex : '#7A766F',
      score: totalColorSum > 0 ? Number(r.raw_sum) / totalColorSum : 0,
    };
  });

  const emotionPreferences: PreferenceItem[] = emotionPrefRows.map((r) => ({
    value: String(r.emotion_name ?? r.emotion_id),
    label: String(r.emotion_name_kr || r.emotion_name || ''),
    subLabel: r.emotion_name ? String(r.emotion_name) : null,
    score: Number(r.avg_ratio ?? 0),
  }));

  const totalStyleCnt = stylePrefRows.reduce((acc, r) => acc + Number(r.cnt ?? 0), 0);
  const stylePreferences: PreferenceItem[] = stylePrefRows.map((r) => {
    const enName = String(r.style_name ?? '');
    const krName =
      r.style_name_kr != null && String(r.style_name_kr).trim()
        ? String(r.style_name_kr).trim()
        : null;
    return {
      value: enName,
      label: krName || enName,
      subLabel: enName || null,
      score: totalStyleCnt > 0 ? Number(r.cnt) / totalStyleCnt : 0,
    };
  });

  // Preserve most-recently-liked order
  const rowMap = new Map(selectedRows.map((r) => [String(r.artwork_id), r]));
  const orderedRows = [...artworkIds]
    .reverse()
    .map((id) => rowMap.get(id))
    .filter((r): r is RowDataPacket => Boolean(r));

  const neededIds = orderedRows.map((r) => String(r.artwork_id));
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, neededIds),
    fetchTopEmotionsForArtworks(dbPool, s, neededIds),
  ]);

  const likedArtworks = orderedRows.map((r) =>
    mapRowToArtworkSummary(r, colorsMap, emotionsMap)
  );

  return {
    colorPreferences,
    emotionPreferences,
    stylePreferences,
    likedArtworks,
  };
}

export async function getDbUserRecommendations(
  userId: number,
  limitParam = 30
): Promise<UserRecommendationsResponse> {
  const userRecord = await getDbUserRecord(userId);
  if (!userRecord) {
    throw new Error('이용자 정보를 찾을 수 없습니다.');
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);
  const limit = Math.min(60, Math.max(1, limitParam));

  const [scaleRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt, MAX(${safeIdent(s.prefScore)}) AS max_score
     FROM user_preference
     WHERE ${safeIdent(s.prefUserId)} = ?`,
    [userId]
  );
  const prefCount = Number(scaleRows[0]?.cnt ?? 0);
  if (prefCount === 0) {
    return {
      user: userRecord.user,
      savedToDb: true,
      persistenceNotice: `인증된 계정(${userRecord.user.username})의 저장된 취향 데이터를 기준으로 추천합니다.`,
      hasPreferences: false,
      total: 0,
      items: [],
    };
  }

  const maxPrefScore = Number(scaleRows[0]?.max_score ?? 0);
  const prefDivisor = maxPrefScore > 1.0001 ? 100.0 : 1.0;

  const [rows] = await dbPool.query<RowDataPacket[]>(
    `WITH user_color_pref AS (
       SELECT
         LOWER(TRIM(${safeIdent(s.prefValue)})) AS color_family,
         SUM(${safeIdent(s.prefScore)} / ?) AS pref_ratio
       FROM user_preference
       WHERE ${safeIdent(s.prefUserId)} = ?
         AND LOWER(TRIM(${safeIdent(s.prefType)})) = 'color'
       GROUP BY LOWER(TRIM(${safeIdent(s.prefValue)}))
     ),
     art_color_family AS (
       SELECT
         ${safeIdent(s.colAid)} AS artwork_id,
         LOWER(TRIM(${safeIdent(s.colFamily)})) AS color_family,
         SUM(${safeIdent(s.colRatio)}) AS ratio
       FROM artwork_color
       WHERE ${safeIdent(s.colFamily)} IS NOT NULL AND TRIM(${safeIdent(s.colFamily)}) <> ''
       GROUP BY ${safeIdent(s.colAid)}, LOWER(TRIM(${safeIdent(s.colFamily)}))
     ),
     color_sim AS (
       SELECT
         acf.artwork_id,
         SUM(LEAST(acf.ratio, ucp.pref_ratio)) AS sim,
         SUBSTRING_INDEX(
           GROUP_CONCAT(acf.color_family ORDER BY LEAST(acf.ratio, ucp.pref_ratio) DESC SEPARATOR ','),
           ',',
           1
         ) AS top_matched_color
       FROM art_color_family acf
       INNER JOIN user_color_pref ucp ON acf.color_family = ucp.color_family
       GROUP BY acf.artwork_id
     ),
     user_emotion_pref AS (
       SELECT
         e.${safeIdent(s.emoPk)} AS emotion_id,
         e.${safeIdent(s.emoNameKr)} AS emotion_name_kr,
         SUM(up.${safeIdent(s.prefScore)} / ?) AS pref_ratio
       FROM user_preference up
       INNER JOIN emotion e
         ON CAST(up.${safeIdent(s.prefValue)} AS CHAR) = CAST(e.${safeIdent(s.emoPk)} AS CHAR)
         OR LOWER(TRIM(up.${safeIdent(s.prefValue)})) = LOWER(TRIM(e.${safeIdent(s.emoName)}))
         OR LOWER(TRIM(up.${safeIdent(s.prefValue)})) = LOWER(TRIM(e.${safeIdent(s.emoNameKr)}))
       WHERE up.${safeIdent(s.prefUserId)} = ?
         AND LOWER(TRIM(up.${safeIdent(s.prefType)})) = 'emotion'
       GROUP BY e.${safeIdent(s.emoPk)}, e.${safeIdent(s.emoNameKr)}
     ),
     emotion_sim AS (
       SELECT
         aer.${safeIdent(s.rvAid)} AS artwork_id,
         SUM(LEAST(aer.${safeIdent(s.rvRatio)}, uep.pref_ratio)) AS sim,
         SUBSTRING_INDEX(
           GROUP_CONCAT(uep.emotion_name_kr ORDER BY LEAST(aer.${safeIdent(s.rvRatio)}, uep.pref_ratio) DESC SEPARATOR ','),
           ',',
           1
         ) AS top_matched_emotion
       FROM artwork_emotion_ratio aer
       INNER JOIN user_emotion_pref uep ON aer.${safeIdent(s.rvEid)} = uep.emotion_id
       GROUP BY aer.${safeIdent(s.rvAid)}
     ),
     user_style_pref AS (
       SELECT
         st.${safeIdent(s.stylePk)} AS style_id,
         MAX(up.${safeIdent(s.prefScore)} / ?) AS pref_score
       FROM user_preference up
       INNER JOIN art_style st
         ON CAST(up.${safeIdent(s.prefValue)} AS CHAR) = CAST(st.${safeIdent(s.stylePk)} AS CHAR)
         OR LOWER(TRIM(up.${safeIdent(s.prefValue)})) = LOWER(TRIM(st.${safeIdent(s.styleName)}))
       WHERE up.${safeIdent(s.prefUserId)} = ?
         AND LOWER(TRIM(up.${safeIdent(s.prefType)})) = 'style'
       GROUP BY st.${safeIdent(s.stylePk)}
     )
     SELECT
       ${artworkSelectColumns(s)},
       COALESCE(cs.sim, 0) AS color_similarity,
       cs.top_matched_color,
       COALESCE(es.sim, 0) AS emotion_similarity,
       es.top_matched_emotion,
       COALESCE(usp.pref_score, 0) AS style_preference,
       (
         COALESCE(cs.sim, 0) * 0.5 +
         COALESCE(es.sim, 0) * 0.3 +
         COALESCE(usp.pref_score, 0) * 0.2
       ) * 100 AS recommendation_score
     FROM artwork a
     ${artworkJoins(s)}
     LEFT JOIN color_sim cs ON cs.artwork_id = a.${safeIdent(s.awId)}
     LEFT JOIN emotion_sim es ON es.artwork_id = a.${safeIdent(s.awId)}
     LEFT JOIN user_style_pref usp ON usp.style_id = a.${safeIdent(s.awStyleId)}
     WHERE EXISTS (SELECT 1 FROM artwork_color ac2 WHERE ac2.${safeIdent(s.colAid)} = a.${safeIdent(s.awId)})
       AND EXISTS (SELECT 1 FROM artwork_emotion_ratio aer2 WHERE aer2.${safeIdent(s.rvAid)} = a.${safeIdent(s.awId)})
       AND NOT EXISTS (
         SELECT 1 FROM user_feedback uf
         WHERE uf.${safeIdent(s.fbArtworkId)} = a.${safeIdent(s.awId)}
           AND uf.${safeIdent(s.fbUserId)} = ?
       )
     ORDER BY CASE WHEN ${verifiedArtworkSqlCondition(s)} THEN 0 ELSE 1 END ASC, recommendation_score DESC, a.${safeIdent(s.awId)} ASC
     LIMIT ?`,
    [prefDivisor, userId, prefDivisor, userId, prefDivisor, userId, userId, limit]
  );

  const recIds = rows.map((r) => String(r.artwork_id));
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, recIds),
    fetchTopEmotionsForArtworks(dbPool, s, recIds),
  ]);

  const items: RecommendedArtwork[] = rows.map((row) => {
    const summary = mapRowToArtworkSummary(row, colorsMap, emotionsMap);
    const recScore = Math.round(Number(row.recommendation_score ?? 0) * 10) / 10;
    const colorSim = Number(row.color_similarity ?? 0);
    const emoSim = Number(row.emotion_similarity ?? 0);
    const stylePref = Number(row.style_preference ?? 0);
    return {
      ...summary,
      recommendationScore: recScore,
      colorSimilarity: colorSim,
      emotionSimilarity: emoSim,
      stylePreference: stylePref,
      similarityScore: recScore,
      styleScore: stylePref,
      recommendationReason: buildRecommendationReason({
        colorSim,
        emotionSim: emoSim,
        stylePref,
        matchedColorFamily: row.top_matched_color ? String(row.top_matched_color) : null,
        matchedEmotionKr: row.top_matched_emotion ? String(row.top_matched_emotion) : null,
        styleName: summary.styleNameKr || summary.styleName,
      }),
    };
  });

  return {
    user: userRecord.user,
    savedToDb: true,
    persistenceNotice: `인증된 계정(${userRecord.user.username})의 user_preference VIEW 기반 SQL 추천 결과입니다.`,
    hasPreferences: true,
    total: items.length,
    items,
  };
}

export async function getGuestUserRecommendations(
  likedArtworkIds: string[],
  limitParam = 30
): Promise<UserRecommendationsResponse> {
  const guestUser: DemoUser = {
    userId: null,
    username: 'guest_session',
    displayName: '독립 시연 세션',
    mode: 'guest',
  };
  const persistenceNotice =
    '비인증 시연용 세션에서 계산된 맞춤 추천입니다. 데이터베이스에는 저장되지 않았습니다.';

  const cleanIds = Array.from(
    new Set(likedArtworkIds.map((id) => id.trim()).filter((id) => id.length > 0 && id.length <= 64))
  );
  if (cleanIds.length === 0) {
    return {
      user: guestUser,
      savedToDb: false,
      persistenceNotice,
      hasPreferences: false,
      total: 0,
      items: [],
    };
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);
  const limit = Math.min(60, Math.max(1, limitParam));

  const items = await computeSessionRecommendations(dbPool, s, cleanIds, limit);
  return {
    user: guestUser,
    savedToDb: false,
    persistenceNotice,
    hasPreferences: true,
    total: items.length,
    items,
  };
}

async function computeSessionRecommendations(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  artworkIds: string[],
  limit = 30
): Promise<RecommendedArtwork[]> {
  const placeholders = artworkIds.map(() => '?').join(', ');

  const [recRows] = await dbPool.query<RowDataPacket[]>(
    `WITH session_color_pref AS (
       SELECT
         LOWER(TRIM(${safeIdent(s.colFamily)})) AS color_family,
         SUM(${safeIdent(s.colRatio)}) / NULLIF(SUM(SUM(${safeIdent(s.colRatio)})) OVER (), 0) AS pref_ratio
       FROM artwork_color
       WHERE ${safeIdent(s.colAid)} IN (${placeholders})
         AND ${safeIdent(s.colFamily)} IS NOT NULL AND TRIM(${safeIdent(s.colFamily)}) <> ''
       GROUP BY LOWER(TRIM(${safeIdent(s.colFamily)}))
     ),
     art_color_family AS (
       SELECT
         ${safeIdent(s.colAid)} AS artwork_id,
         LOWER(TRIM(${safeIdent(s.colFamily)})) AS color_family,
         SUM(${safeIdent(s.colRatio)}) AS ratio
       FROM artwork_color
       WHERE ${safeIdent(s.colFamily)} IS NOT NULL AND TRIM(${safeIdent(s.colFamily)}) <> ''
       GROUP BY ${safeIdent(s.colAid)}, LOWER(TRIM(${safeIdent(s.colFamily)}))
     ),
     color_sim AS (
       SELECT
         acf.artwork_id,
         SUM(LEAST(acf.ratio, scp.pref_ratio)) AS sim,
         SUBSTRING_INDEX(
           GROUP_CONCAT(acf.color_family ORDER BY LEAST(acf.ratio, scp.pref_ratio) DESC SEPARATOR ','),
           ',',
           1
         ) AS top_matched_color
       FROM art_color_family acf
       INNER JOIN session_color_pref scp ON acf.color_family = scp.color_family
       GROUP BY acf.artwork_id
     ),
     session_emotion_pref AS (
       SELECT
         aer.${safeIdent(s.rvEid)} AS emotion_id,
         e.${safeIdent(s.emoNameKr)} AS emotion_name_kr,
         AVG(aer.${safeIdent(s.rvRatio)}) AS pref_ratio
       FROM artwork_emotion_ratio aer
       INNER JOIN emotion e ON aer.${safeIdent(s.rvEid)} = e.${safeIdent(s.emoPk)}
       WHERE aer.${safeIdent(s.rvAid)} IN (${placeholders})
       GROUP BY aer.${safeIdent(s.rvEid)}, e.${safeIdent(s.emoNameKr)}
     ),
     emotion_sim AS (
       SELECT
         aer.${safeIdent(s.rvAid)} AS artwork_id,
         SUM(LEAST(aer.${safeIdent(s.rvRatio)}, sep.pref_ratio)) AS sim,
         SUBSTRING_INDEX(
           GROUP_CONCAT(sep.emotion_name_kr ORDER BY LEAST(aer.${safeIdent(s.rvRatio)}, sep.pref_ratio) DESC SEPARATOR ','),
           ',',
           1
         ) AS top_matched_emotion
       FROM artwork_emotion_ratio aer
       INNER JOIN session_emotion_pref sep ON aer.${safeIdent(s.rvEid)} = sep.emotion_id
       GROUP BY aer.${safeIdent(s.rvAid)}
     ),
     session_style_pref AS (
       SELECT
         ${safeIdent(s.awStyleId)} AS style_id,
         COUNT(*) * 1.0 / SUM(COUNT(*)) OVER () AS pref_score
       FROM artwork
       WHERE ${safeIdent(s.awId)} IN (${placeholders})
       GROUP BY ${safeIdent(s.awStyleId)}
     )
     SELECT
       ${artworkSelectColumns(s)},
       COALESCE(cs.sim, 0) AS color_similarity,
       cs.top_matched_color,
       COALESCE(es.sim, 0) AS emotion_similarity,
       es.top_matched_emotion,
       COALESCE(ssp.pref_score, 0) AS style_preference,
       (
         COALESCE(cs.sim, 0) * 0.5 +
         COALESCE(es.sim, 0) * 0.3 +
         COALESCE(ssp.pref_score, 0) * 0.2
       ) * 100 AS recommendation_score
     FROM artwork a
     ${artworkJoins(s)}
     LEFT JOIN color_sim cs ON cs.artwork_id = a.${safeIdent(s.awId)}
     LEFT JOIN emotion_sim es ON es.artwork_id = a.${safeIdent(s.awId)}
     LEFT JOIN session_style_pref ssp ON ssp.style_id = a.${safeIdent(s.awStyleId)}
     WHERE a.${safeIdent(s.awId)} NOT IN (${placeholders})
       AND EXISTS (SELECT 1 FROM artwork_color ac2 WHERE ac2.${safeIdent(s.colAid)} = a.${safeIdent(s.awId)})
       AND EXISTS (SELECT 1 FROM artwork_emotion_ratio aer2 WHERE aer2.${safeIdent(s.rvAid)} = a.${safeIdent(s.awId)})
     ORDER BY CASE WHEN ${verifiedArtworkSqlCondition(s)} THEN 0 ELSE 1 END ASC, recommendation_score DESC, a.${safeIdent(s.awId)} ASC
     LIMIT ?`,
    [...artworkIds, ...artworkIds, ...artworkIds, ...artworkIds, limit]
  );

  const recIds = recRows.map((r) => String(r.artwork_id));
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, recIds),
    fetchTopEmotionsForArtworks(dbPool, s, recIds),
  ]);

  return recRows.map((r) => {
    const summary = mapRowToArtworkSummary(r, colorsMap, emotionsMap);
    const recScore = Math.round(Number(r.recommendation_score ?? 0) * 10) / 10;
    const colorSim = Number(r.color_similarity ?? 0);
    const emoSim = Number(r.emotion_similarity ?? 0);
    const stylePref = Number(r.style_preference ?? 0);
    return {
      ...summary,
      recommendationScore: recScore,
      colorSimilarity: colorSim,
      emotionSimilarity: emoSim,
      stylePreference: stylePref,
      similarityScore: recScore,
      styleScore: stylePref,
      recommendationReason: buildRecommendationReason({
        colorSim,
        emotionSim: emoSim,
        stylePref,
        matchedColorFamily: r.top_matched_color ? String(r.top_matched_color) : null,
        matchedEmotionKr: r.top_matched_emotion ? String(r.top_matched_emotion) : null,
        styleName: summary.styleNameKr || summary.styleName,
      }),
    };
  });
}

// ============================================================================
// Likes (DB user_feedback when authenticated + writable; otherwise session)
// ============================================================================

export async function artworkExists(artworkId: string): Promise<boolean> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);
  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT ${safeIdent(s.awId)} AS id FROM artwork WHERE ${safeIdent(s.awId)} = ? LIMIT 1`,
    [artworkId]
  );
  return rows.length > 0;
}

export async function setDbUserLike(
  userId: number,
  artworkId: string,
  liked: boolean
): Promise<{ savedToDb: boolean }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    if (liked) {
      await conn.query(
        `INSERT INTO user_feedback (${safeIdent(s.fbUserId)}, ${safeIdent(s.fbArtworkId)}, rating, ${safeIdent(s.fbIsLiked || 'is_liked')})
         VALUES (?, ?, NULL, TRUE)
         ON DUPLICATE KEY UPDATE ${safeIdent(s.fbIsLiked || 'is_liked')} = TRUE`,
        [userId, artworkId]
      );
    } else {
      await conn.query(
        `DELETE FROM user_feedback
         WHERE ${safeIdent(s.fbUserId)} = ?
           AND ${safeIdent(s.fbUserId)} > 3
           AND ${safeIdent(s.fbArtworkId)} = ?
           AND rating IS NULL`,
        [userId, artworkId]
      );
      await conn.query(
        `UPDATE user_feedback
         SET ${safeIdent(s.fbIsLiked || 'is_liked')} = FALSE
         WHERE ${safeIdent(s.fbUserId)} = ?
           AND ${safeIdent(s.fbUserId)} > 3
           AND ${safeIdent(s.fbArtworkId)} = ?`,
        [userId, artworkId]
      );
    }
    await conn.commit();
    return { savedToDb: true };
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (isWriteDeniedError(err)) {
      return { savedToDb: false };
    }
    throw err;
  } finally {
    conn.release();
  }
}

// ============================================================================
// Personal Collections (DB collection & collection_artwork + Guest Archive)
// ============================================================================

export async function getDbUserArchive(userId: number): Promise<UserArchiveResponse> {
  const userRecord = await getDbUserRecord(userId);
  if (!userRecord) {
    throw new Error('이용자 정보를 찾을 수 없습니다.');
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const [[collRows], [itemRows]] = await Promise.all([
    dbPool.query<RowDataPacket[]>(
      `SELECT
         c.${safeIdent(s.collId)} AS collection_id,
         c.${safeIdent(s.collName)} AS collection_name,
         ${s.collDesc ? `c.${safeIdent(s.collDesc)} AS description` : 'NULL AS description'},
         ${s.collIsPublic ? `c.${safeIdent(s.collIsPublic)} AS is_public` : '0 AS is_public'},
         ${
           s.hasCollLikeTable
             ? 'COALESCE(clc.like_count, 0) AS like_count'
             : '0 AS like_count'
         }
       FROM collection c
       ${
         s.hasCollLikeTable
           ? `LEFT JOIN (
                SELECT ${safeIdent(s.clCollId)} AS cid, COUNT(DISTINCT ${safeIdent(s.clUserId)}) AS like_count
                FROM collection_like
                GROUP BY ${safeIdent(s.clCollId)}
              ) clc ON clc.cid = c.${safeIdent(s.collId)}`
           : ''
       }
       WHERE c.${safeIdent(s.collUserId)} = ?
       ORDER BY c.${safeIdent(s.collId)} ASC`,
      [userId]
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT
         ca.${safeIdent(s.caCollId)} AS collection_id,
         ${artworkSelectColumns(s)}
       FROM collection_artwork ca
       INNER JOIN collection c ON ca.${safeIdent(s.caCollId)} = c.${safeIdent(s.collId)}
       INNER JOIN artwork a ON ca.${safeIdent(s.caArtworkId)} = a.${safeIdent(s.awId)}
       ${artworkJoins(s)}
       WHERE c.${safeIdent(s.collUserId)} = ?
       ORDER BY ca.${safeIdent(s.caCollId)} ASC, ${
         s.caOrder ? `ca.${safeIdent(s.caOrder)} ASC` : `a.${safeIdent(s.awId)} ASC`
       }`,
      [userId]
    ),
  ]);

  const artworkIds = Array.from(new Set(itemRows.map((r) => String(r.artwork_id))));
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, artworkIds),
    fetchTopEmotionsForArtworks(dbPool, s, artworkIds),
  ]);

  const artworksByCollection = new Map<string, ArtworkSummary[]>();
  for (const r of itemRows) {
    const cid = String(r.collection_id);
    const list = artworksByCollection.get(cid) ?? [];
    list.push(mapRowToArtworkSummary(r, colorsMap, emotionsMap));
    artworksByCollection.set(cid, list);
  }

  const collections: UserCollection[] = collRows.map((cr) => {
    const cid = String(cr.collection_id);
    const works = artworksByCollection.get(cid) ?? [];
    const coverImages = works
      .filter((w) => w.rightsVerified && Boolean(w.imageUrl))
      .map((w) => w.imageUrl as string)
      .slice(0, 4);
    return {
      id: cid,
      name: String(cr.collection_name || '이름 없는 컬렉션'),
      description: cr.description ? String(cr.description) : null,
      isPublic: parseOptionalBool(cr.is_public) === true,
      likeCount: Number(cr.like_count ?? 0),
      artworkCount: works.length,
      coverImages,
      artworks: works,
    };
  });

  const totalSavedArtworks = collections.reduce((sum, c) => sum + c.artworkCount, 0);

  return {
    user: userRecord.user,
    savedToDb: true,
    persistenceNotice: `인증된 계정(${userRecord.user.username})의 collection 및 collection_artwork 테이블과 연동되어 있습니다.`,
    totalCollections: collections.length,
    totalSavedArtworks,
    collections,
  };
}

export async function getGuestArchive(
  guestCollections: GuestCollectionRecord[]
): Promise<UserArchiveResponse> {
  const guestUser: DemoUser = {
    userId: null,
    username: 'guest_session',
    displayName: '독립 시연 세션',
    mode: 'guest',
  };
  const persistenceNotice =
    '비인증 시연용 세션에서 관리되는 개인 컬렉션입니다. 데이터베이스에는 저장되지 않았습니다.';

  const allArtworkIds = Array.from(
    new Set(guestCollections.flatMap((c) => c.artworkIds))
  );

  const artworkMap = new Map<string, ArtworkSummary>();
  if (allArtworkIds.length > 0) {
    const dbPool = getPool();
    const registry = await getSchemaRegistry(dbPool);
    const s = resolveSchemaCols(registry);
    const placeholders = allArtworkIds.map(() => '?').join(', ');

    const [rows] = await dbPool.query<RowDataPacket[]>(
      `SELECT ${artworkSelectColumns(s)}
       FROM artwork a
       ${artworkJoins(s)}
       WHERE a.${safeIdent(s.awId)} IN (${placeholders})`,
      allArtworkIds
    );
    const neededIds = rows.map((r) => String(r.artwork_id));
    const [colorsMap, emotionsMap] = await Promise.all([
      fetchColorsForArtworks(dbPool, s, neededIds),
      fetchTopEmotionsForArtworks(dbPool, s, neededIds),
    ]);
    for (const r of rows) {
      const summary = mapRowToArtworkSummary(r, colorsMap, emotionsMap);
      artworkMap.set(summary.id, summary);
    }
  }

  const collections: UserCollection[] = guestCollections.map((gc) => {
    const works = gc.artworkIds
      .map((id) => artworkMap.get(id))
      .filter((w): w is ArtworkSummary => Boolean(w));
    const coverImages = works
      .filter((w) => w.rightsVerified && Boolean(w.imageUrl))
      .map((w) => w.imageUrl as string)
      .slice(0, 4);
    return {
      id: gc.id,
      name: gc.name,
      description: gc.description,
      isPublic: false,
      likeCount: 0,
      artworkCount: works.length,
      coverImages,
      artworks: works,
    };
  });

  const totalSavedArtworks = collections.reduce((sum, c) => sum + c.artworkCount, 0);

  return {
    user: guestUser,
    savedToDb: false,
    persistenceNotice,
    totalCollections: collections.length,
    totalSavedArtworks,
    collections,
  };
}

export async function createDbCollection(
  userId: number,
  name: string,
  description: string | null
): Promise<{ savedToDb: boolean; collectionId?: string }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);
  const isAutoInc = registry.autoIncrementCols.has(`collection.${s.collId.toLowerCase()}`);

  try {
    if (isAutoInc) {
      const cols = [safeIdent(s.collUserId), safeIdent(s.collName)];
      const vals: (string | number | null)[] = [userId, name];
      if (s.collDesc) {
        cols.push(safeIdent(s.collDesc));
        vals.push(description);
      }
      if (s.collIsPublic) {
        cols.push(safeIdent(s.collIsPublic));
        vals.push(0);
      }
      const [res] = await dbPool.query<ResultSetHeader>(
        `INSERT INTO collection (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        vals
      );
      return { savedToDb: true, collectionId: String(res.insertId) };
    }

    const generatedId = `col_${crypto.randomUUID().slice(0, 12)}`;
    const cols = [safeIdent(s.collId), safeIdent(s.collUserId), safeIdent(s.collName)];
    const vals: (string | number | null)[] = [generatedId, userId, name];
    if (s.collDesc) {
      cols.push(safeIdent(s.collDesc));
      vals.push(description);
    }
    if (s.collIsPublic) {
      cols.push(safeIdent(s.collIsPublic));
      vals.push(0);
    }
    await dbPool.query(
      `INSERT INTO collection (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      vals
    );
    return { savedToDb: true, collectionId: generatedId };
  } catch (err) {
    if (isWriteDeniedError(err)) {
      return { savedToDb: false };
    }
    throw err;
  }
}

export async function updateDbCollection(
  userId: number,
  collectionId: string,
  name: string,
  description: string | null,
  isPublic?: boolean
): Promise<{ savedToDb: boolean; found: boolean }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  try {
    const sets = [`${safeIdent(s.collName)} = ?`];
    const params: (string | number | null)[] = [name];
    if (s.collDesc) {
      sets.push(`${safeIdent(s.collDesc)} = ?`);
      params.push(description);
    }
    if (typeof isPublic === 'boolean' && s.collIsPublic) {
      sets.push(`${safeIdent(s.collIsPublic)} = ?`);
      params.push(isPublic ? 1 : 0);
    }
    params.push(collectionId, userId);

    const [res] = await dbPool.query<ResultSetHeader>(
      `UPDATE collection
       SET ${sets.join(', ')}
       WHERE ${safeIdent(s.collId)} = ?
         AND ${safeIdent(s.collUserId)} = ?
         AND ${safeIdent(s.collUserId)} > 3`,
      params
    );
    return { savedToDb: true, found: res.affectedRows > 0 };
  } catch (err) {
    if (isWriteDeniedError(err)) {
      return { savedToDb: false, found: false };
    }
    throw err;
  }
}

export async function setDbCollectionVisibility(
  userId: number,
  collectionId: string,
  isPublic: boolean
): Promise<{ savedToDb: boolean; found: boolean }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  if (!s.collIsPublic) {
    throw new Error('컬렉션 공개 설정 컬럼(is_public)이 존재하지 않습니다.');
  }

  try {
    const [res] = await dbPool.query<ResultSetHeader>(
      `UPDATE collection
       SET ${safeIdent(s.collIsPublic)} = ?
       WHERE ${safeIdent(s.collId)} = ?
         AND ${safeIdent(s.collUserId)} = ?
         AND ${safeIdent(s.collUserId)} > 3`,
      [isPublic ? 1 : 0, collectionId, userId]
    );
    return { savedToDb: true, found: res.affectedRows > 0 };
  } catch (err) {
    if (isWriteDeniedError(err)) {
      return { savedToDb: false, found: false };
    }
    throw err;
  }
}

export async function deleteDbCollection(
  userId: number,
  collectionId: string
): Promise<{ savedToDb: boolean; found: boolean }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    const [owned] = await conn.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.collId)} AS cid
       FROM collection
       WHERE ${safeIdent(s.collId)} = ?
         AND ${safeIdent(s.collUserId)} = ?
         AND ${safeIdent(s.collUserId)} > 3
       LIMIT 1`,
      [collectionId, userId]
    );
    if (owned.length === 0) {
      await conn.rollback();
      return { savedToDb: true, found: false };
    }

    await conn.query(
      `DELETE FROM collection_artwork WHERE ${safeIdent(s.caCollId)} = ?`,
      [collectionId]
    );
    await conn.query(
      `DELETE FROM collection
       WHERE ${safeIdent(s.collId)} = ?
         AND ${safeIdent(s.collUserId)} = ?
         AND ${safeIdent(s.collUserId)} > 3`,
      [collectionId, userId]
    );
    await conn.commit();
    return { savedToDb: true, found: true };
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (isWriteDeniedError(err)) {
      return { savedToDb: false, found: false };
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function addArtworkToDbCollection(
  userId: number,
  collectionId: string,
  artworkId: string
): Promise<{ savedToDb: boolean; found: boolean }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    const [owned] = await conn.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.collId)} AS cid
       FROM collection
       WHERE ${safeIdent(s.collId)} = ?
         AND ${safeIdent(s.collUserId)} = ?
         AND ${safeIdent(s.collUserId)} > 3
       LIMIT 1`,
      [collectionId, userId]
    );
    if (owned.length === 0) {
      await conn.rollback();
      return { savedToDb: true, found: false };
    }

    const [existsRows] = await conn.query<RowDataPacket[]>(
      `SELECT 1 AS hit
       FROM collection_artwork
       WHERE ${safeIdent(s.caCollId)} = ?
         AND ${safeIdent(s.caArtworkId)} = ?
       LIMIT 1`,
      [collectionId, artworkId]
    );
    if (existsRows.length === 0) {
      await conn.query(
        `INSERT INTO collection_artwork (${safeIdent(s.caCollId)}, ${safeIdent(s.caArtworkId)})
         VALUES (?, ?)`,
        [collectionId, artworkId]
      );
    }
    await conn.commit();
    return { savedToDb: true, found: true };
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (isWriteDeniedError(err)) {
      return { savedToDb: false, found: false };
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function removeArtworkFromDbCollection(
  userId: number,
  collectionId: string,
  artworkId: string
): Promise<{ savedToDb: boolean; found: boolean }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    const [owned] = await conn.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.collId)} AS cid
       FROM collection
       WHERE ${safeIdent(s.collId)} = ?
         AND ${safeIdent(s.collUserId)} = ?
         AND ${safeIdent(s.collUserId)} > 3
       LIMIT 1`,
      [collectionId, userId]
    );
    if (owned.length === 0) {
      await conn.rollback();
      return { savedToDb: true, found: false };
    }

    await conn.query(
      `DELETE FROM collection_artwork
       WHERE ${safeIdent(s.caCollId)} = ?
         AND ${safeIdent(s.caArtworkId)} = ?`,
      [collectionId, artworkId]
    );
    await conn.commit();
    return { savedToDb: true, found: true };
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (isWriteDeniedError(err)) {
      return { savedToDb: false, found: false };
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function migrateGuestDataToDbUser(
  userId: number,
  likedArtworkIds: string[],
  guestCollections: GuestCollectionRecord[]
): Promise<{ savedToDb: boolean }> {
  if (!Number.isInteger(userId) || userId <= 3) {
    return { savedToDb: false };
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);
  const isAutoInc = registry.autoIncrementCols.has(`collection.${s.collId.toLowerCase()}`);

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();

    for (const aid of likedArtworkIds) {
      await conn.query(
        `INSERT INTO user_feedback (${safeIdent(s.fbUserId)}, ${safeIdent(s.fbArtworkId)}, rating, ${safeIdent(s.fbIsLiked || 'is_liked')})
         VALUES (?, ?, NULL, TRUE)
         ON DUPLICATE KEY UPDATE ${safeIdent(s.fbIsLiked || 'is_liked')} = TRUE`,
        [userId, aid]
      );
    }

    for (const gc of guestCollections) {
      let newCollId: string;
      if (isAutoInc) {
        const cols = [safeIdent(s.collUserId), safeIdent(s.collName)];
        const vals: (string | number | null)[] = [userId, gc.name];
        if (s.collDesc) {
          cols.push(safeIdent(s.collDesc));
          vals.push(gc.description);
        }
        if (s.collIsPublic) {
          cols.push(safeIdent(s.collIsPublic));
          vals.push(0);
        }
        const [ins] = await conn.query<ResultSetHeader>(
          `INSERT INTO collection (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          vals
        );
        newCollId = String(ins.insertId);
      } else {
        newCollId = `col_${crypto.randomUUID().slice(0, 12)}`;
        const cols = [safeIdent(s.collId), safeIdent(s.collUserId), safeIdent(s.collName)];
        const vals: (string | number | null)[] = [newCollId, userId, gc.name];
        if (s.collDesc) {
          cols.push(safeIdent(s.collDesc));
          vals.push(gc.description);
        }
        if (s.collIsPublic) {
          cols.push(safeIdent(s.collIsPublic));
          vals.push(0);
        }
        await conn.query(
          `INSERT INTO collection (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          vals
        );
      }

      const uniqueWorks = Array.from(new Set(gc.artworkIds));
      for (const aid of uniqueWorks) {
        await conn.query(
          `INSERT INTO collection_artwork (${safeIdent(s.caCollId)}, ${safeIdent(s.caArtworkId)})
           VALUES (?, ?)`,
          [newCollId, aid]
        );
      }
    }

    await conn.commit();
    return { savedToDb: true };
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (isWriteDeniedError(err)) {
      return { savedToDb: false };
    }
    throw err;
  } finally {
    conn.release();
  }
}

// ============================================================================
// Onboarding Taste Test (5 Steps x 4 Works, Varied Curation & Verified Submit)
// ============================================================================

interface EligibleCandidate {
  id: string;
  title: string;
  artistName: string;
  yearDisplay: string | null;
  museumName: string | null;
  imageUrl: string;
  styleId: string | null;
  dominantColorFamily: string | null;
  topEmotionId: string | null;
  avgSat: number | null;
  avgLight: number | null;
}

function deterministicHashOrder(seed: number, id: string): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export async function getTasteTestSteps(options?: {
  seed?: number;
  excludeIds?: string[];
}): Promise<TasteTestStep[]> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);
  const seed =
    options?.seed && Number.isFinite(options.seed)
      ? Math.floor(options.seed)
      : Math.floor(Math.random() * 1_000_000_000);
  const excludeSet = new Set(options?.excludeIds ?? []);

  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       a.${safeIdent(s.awId)} AS artwork_id,
       a.${safeIdent(s.awTitle)} AS title,
       a.${safeIdent(s.awStyleId)} AS art_style_id,
       ${s.awYearStart ? `a.${safeIdent(s.awYearStart)} AS creation_year_start` : 'NULL AS creation_year_start'},
       ${s.awYearEnd ? `a.${safeIdent(s.awYearEnd)} AS creation_year_end` : 'NULL AS creation_year_end'},
       a.${safeIdent(s.awImageUrl)} AS image_url,
       ${s.awLicense ? `a.${safeIdent(s.awLicense)} AS image_license` : 'NULL AS image_license'},
       ar.${safeIdent(s.artistName)} AS artist_name,
       m.${safeIdent(s.museumName)} AS museum_name,
       ${s.csAvgSat ? `cs.${safeIdent(s.csAvgSat)} AS avg_sat` : 'NULL AS avg_sat'},
       ${s.csAvgLight ? `cs.${safeIdent(s.csAvgLight)} AS avg_light` : 'NULL AS avg_light'},
       (
         SELECT LOWER(TRIM(ac.${safeIdent(s.colFamily)}))
         FROM artwork_color ac
         WHERE ac.${safeIdent(s.colAid)} = a.${safeIdent(s.awId)}
           AND ac.${safeIdent(s.colFamily)} IS NOT NULL
         GROUP BY LOWER(TRIM(ac.${safeIdent(s.colFamily)}))
         ORDER BY SUM(ac.${safeIdent(s.colRatio)}) DESC
         LIMIT 1
       ) AS dominant_color_family,
       (
         SELECT aer.${safeIdent(s.rvEid)}
         FROM artwork_emotion_ratio aer
         WHERE aer.${safeIdent(s.rvAid)} = a.${safeIdent(s.awId)}
         ORDER BY aer.${safeIdent(s.rvRatio)} DESC
         LIMIT 1
       ) AS top_emotion_id
     FROM artwork a
     LEFT JOIN artist ar ON a.${safeIdent(s.awArtistId)} = ar.${safeIdent(s.artistPk)}
     LEFT JOIN museum m ON a.${safeIdent(s.awMuseumId)} = m.${safeIdent(s.museumPk)}
     ${s.hasCsTable ? `LEFT JOIN artwork_color_stats cs ON cs.${safeIdent(s.csAid)} = a.${safeIdent(s.awId)}` : ''}
     WHERE EXISTS (SELECT 1 FROM artwork_color ac2 WHERE ac2.${safeIdent(s.colAid)} = a.${safeIdent(s.awId)})
       AND EXISTS (SELECT 1 FROM artwork_emotion_ratio aer2 WHERE aer2.${safeIdent(s.rvAid)} = a.${safeIdent(s.awId)})
     ORDER BY a.${safeIdent(s.awId)} ASC`
  );

  const poolCandidates: EligibleCandidate[] = [];
  for (const r of rows) {
    const license = evaluateImageLicense(r.image_license);
    const imgUrl = sanitizeHttpUrl(r.image_url);
    if (!license.verified || !imgUrl) continue;
    const years = formatYearDisplay(r.creation_year_start, r.creation_year_end);
    poolCandidates.push({
      id: String(r.artwork_id),
      title: String(r.title ?? 'Untitled'),
      artistName: r.artist_name ? String(r.artist_name) : 'Unknown Artist',
      yearDisplay: years.yearDisplay,
      museumName: r.museum_name ? String(r.museum_name) : null,
      imageUrl: imgUrl,
      styleId: r.art_style_id != null ? String(r.art_style_id) : null,
      dominantColorFamily: r.dominant_color_family ? String(r.dominant_color_family) : null,
      topEmotionId: r.top_emotion_id != null ? String(r.top_emotion_id) : null,
      avgSat: r.avg_sat != null && Number.isFinite(Number(r.avg_sat)) ? Number(r.avg_sat) : null,
      avgLight:
        r.avg_light != null && Number.isFinite(Number(r.avg_light)) ? Number(r.avg_light) : null,
    });
  }

  const usedIds = new Set<string>();
  const usedStyleCounts = new Map<string, number>();

  function pickOne(
    predicate: (c: EligibleCandidate) => boolean,
    preferFreshStyle = true
  ): EligibleCandidate | null {
    const matches = poolCandidates.filter((c) => !usedIds.has(c.id) && predicate(c));
    if (matches.length === 0) return null;
    matches.sort((a, b) => {
      const ea = excludeSet.has(a.id) ? 1 : 0;
      const eb = excludeSet.has(b.id) ? 1 : 0;
      if (ea !== eb) return ea - eb;
      if (preferFreshStyle) {
        const ca = a.styleId ? usedStyleCounts.get(a.styleId) ?? 0 : 0;
        const cb = b.styleId ? usedStyleCounts.get(b.styleId) ?? 0 : 0;
        if (ca !== cb) return ca - cb;
      }
      return deterministicHashOrder(seed, a.id) - deterministicHashOrder(seed, b.id);
    });
    const chosen = matches[0];
    usedIds.add(chosen.id);
    if (chosen.styleId) {
      usedStyleCounts.set(chosen.styleId, (usedStyleCounts.get(chosen.styleId) ?? 0) + 1);
    }
    return chosen;
  }

  function fillToFour(existing: EligibleCandidate[]): EligibleCandidate[] {
    const out = [...existing];
    while (out.length < 4) {
      const next = pickOne(() => true, true);
      if (!next) break;
      out.push(next);
    }
    return out;
  }

  const step1Groups = [
    (c: EligibleCandidate) => c.dominantColorFamily === 'red' || c.dominantColorFamily === 'orange',
    (c: EligibleCandidate) => c.dominantColorFamily === 'blue' || c.dominantColorFamily === 'cyan',
    (c: EligibleCandidate) =>
      c.dominantColorFamily === 'green' || c.dominantColorFamily === 'yellow',
    (c: EligibleCandidate) =>
      c.dominantColorFamily === 'neutral' || c.dominantColorFamily === 'magenta',
  ];
  const step1 = fillToFour(
    step1Groups.map((fn) => pickOne(fn, true)).filter((c): c is EligibleCandidate => c !== null)
  );

  const satValues = poolCandidates
    .map((c) => c.avgSat)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const lightValues = poolCandidates
    .map((c) => c.avgLight)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const satMedian = satValues.length > 0 ? satValues[Math.floor(satValues.length / 2)] : 30;
  const lightMedian = lightValues.length > 0 ? lightValues[Math.floor(lightValues.length / 2)] : 45;

  const step2Groups = [
    (c: EligibleCandidate) =>
      c.avgSat !== null && c.avgLight !== null && c.avgSat >= satMedian && c.avgLight >= lightMedian,
    (c: EligibleCandidate) =>
      c.avgSat !== null && c.avgLight !== null && c.avgSat >= satMedian && c.avgLight < lightMedian,
    (c: EligibleCandidate) =>
      c.avgSat !== null && c.avgLight !== null && c.avgSat < satMedian && c.avgLight >= lightMedian,
    (c: EligibleCandidate) =>
      c.avgSat !== null && c.avgLight !== null && c.avgSat < satMedian && c.avgLight < lightMedian,
  ];
  const step2 = fillToFour(
    step2Groups.map((fn) => pickOne(fn, true)).filter((c): c is EligibleCandidate => c !== null)
  );

  const step3: EligibleCandidate[] = [];
  const step3Emotions = new Set<string>();
  const distinctEmotionIds = Array.from(
    new Set(poolCandidates.map((c) => c.topEmotionId).filter((e): e is string => Boolean(e)))
  ).sort((a, b) => deterministicHashOrder(seed + 17, a) - deterministicHashOrder(seed + 17, b));

  for (const eid of distinctEmotionIds) {
    if (step3.length >= 4) break;
    if (step3Emotions.has(eid)) continue;
    const chosen = pickOne((c) => c.topEmotionId === eid, true);
    if (chosen) {
      step3.push(chosen);
      step3Emotions.add(eid);
    }
  }
  const step3Final = fillToFour(step3);

  const step4: EligibleCandidate[] = [];
  const step4Styles = new Set<string>();
  const distinctStyleIds = Array.from(
    new Set(poolCandidates.map((c) => c.styleId).filter((st): st is string => Boolean(st)))
  ).sort((a, b) => {
    const diff = (usedStyleCounts.get(a) ?? 0) - (usedStyleCounts.get(b) ?? 0);
    if (diff !== 0) return diff;
    return deterministicHashOrder(seed + 31, a) - deterministicHashOrder(seed + 31, b);
  });

  for (const stId of distinctStyleIds) {
    if (step4.length >= 4) break;
    if (step4Styles.has(stId)) continue;
    const chosen = pickOne((c) => c.styleId === stId, false);
    if (chosen) {
      step4.push(chosen);
      step4Styles.add(stId);
    }
  }
  const step4Final = fillToFour(step4);

  const step5: EligibleCandidate[] = [];
  const step5Colors = new Set<string>();
  const rotatedForStep5 = [...poolCandidates].sort(
    (a, b) => deterministicHashOrder(seed + 53, a.id) - deterministicHashOrder(seed + 53, b.id)
  );
  for (const c of rotatedForStep5) {
    if (step5.length >= 4) break;
    if (usedIds.has(c.id)) continue;
    if (c.dominantColorFamily && !step5Colors.has(c.dominantColorFamily)) {
      const chosen = pickOne((x) => x.id === c.id, false);
      if (chosen) {
        step5.push(chosen);
        step5Colors.add(c.dominantColorFamily);
      }
    }
  }
  const step5Final = fillToFour(step5);

  const toPublicItem = (c: EligibleCandidate): TasteTestArtwork => ({
    id: c.id,
    title: c.title,
    artistName: c.artistName,
    yearDisplay: c.yearDisplay,
    museumName: c.museumName,
    imageUrl: c.imageUrl,
  });

  return [
    {
      stepNumber: 1,
      promptTitle: '첫 번째 시선',
      promptSubtitle: '화면에서 가장 먼저 마음이 끌리는 작품을 선택해 주세요.',
      artworks: step1.map(toPublicItem),
    },
    {
      stepNumber: 2,
      promptTitle: '빛과 농도의 인상',
      promptSubtitle: '작품이 품은 밝기와 분위기에 끌리는 대로 골라 보세요.',
      artworks: step2.map(toPublicItem),
    },
    {
      stepNumber: 3,
      promptTitle: '감정의 결',
      promptSubtitle: '오래 바라보고 싶은 정서나 울림이 담긴 작품을 선택해 주세요.',
      artworks: step3Final.map(toPublicItem),
    },
    {
      stepNumber: 4,
      promptTitle: '시대의 표현',
      promptSubtitle: '붓터치와 화면 구성 방식이 마음에 드는 작품을 골라 보세요.',
      artworks: step4Final.map(toPublicItem),
    },
    {
      stepNumber: 5,
      promptTitle: '마지막 큐레이션',
      promptSubtitle: '내 공간에 걸어두고 싶은 작품을 자유롭게 선택해 주세요.',
      artworks: step5Final.map(toPublicItem),
    },
  ];
}

export async function validateExistingArtworkIds(rawIds: string[]): Promise<string[]> {
  const dedupedIds = Array.from(
    new Set(rawIds.map((id) => id.trim()).filter((id) => id.length > 0 && id.length <= 64))
  );
  if (dedupedIds.length === 0) return [];

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const placeholders = dedupedIds.map(() => '?').join(', ');
  const [validRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT ${safeIdent(s.awId)} AS artwork_id
     FROM artwork
     WHERE ${safeIdent(s.awId)} IN (${placeholders})`,
    dedupedIds
  );
  const validSet = new Set(validRows.map((r) => String(r.artwork_id)));
  return dedupedIds.filter((id) => validSet.has(id));
}

export async function submitTasteTestForDbUser(
  userId: number,
  validSelectedIds: string[]
): Promise<TasteTestResultResponse> {
  if (!Number.isInteger(userId) || userId <= 3) {
    throw new Error('보호된 시연 계정은 수정할 수 없습니다.');
  }
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    for (const aid of validSelectedIds) {
      await conn.query(
        `INSERT INTO user_feedback (${safeIdent(s.fbUserId)}, ${safeIdent(s.fbArtworkId)}, rating, ${safeIdent(s.fbIsLiked || 'is_liked')})
         VALUES (?, ?, NULL, TRUE)
         ON DUPLICATE KEY UPDATE ${safeIdent(s.fbIsLiked || 'is_liked')} = TRUE`,
        [userId, aid]
      );
    }
    await conn.commit();

    const [taste, recs] = await Promise.all([
      getDbUserTaste(userId),
      getDbUserRecommendations(userId, 10),
    ]);

    return {
      savedToDb: true,
      saveNotice: `인증된 개인 계정(${taste.user.username})의 user_feedback 테이블에 저장한 뒤 user_preference VIEW에서 취향 프로필을 조회했습니다.`,
      mode: 'user',
      demoUser: taste.user,
      selectedArtworks: taste.likedArtworks,
      colorPreferences: taste.colorPreferences,
      emotionPreferences: taste.emotionPreferences,
      stylePreferences: taste.stylePreferences,
      recommendations: recs.items,
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (!isWriteDeniedError(err)) {
      console.error('[submitTasteTestForDbUser] fallback to session calculation:', err);
    }
    const [prefs, recs] = await Promise.all([
      computeSessionPreferences(dbPool, s, validSelectedIds),
      computeSessionRecommendations(dbPool, s, validSelectedIds, 10),
    ]);
    return {
      savedToDb: false,
      saveNotice:
        '데이터베이스 쓰기 권한이 제한되어 비인증 시연 세션 기준으로 취향을 계산했습니다. 데이터베이스에는 저장되지 않았습니다.',
      mode: 'guest',
      demoUser: {
        userId: null,
        username: 'guest_session',
        displayName: '독립 시연 세션',
        mode: 'guest',
      },
      selectedArtworks: prefs.likedArtworks,
      colorPreferences: prefs.colorPreferences,
      emotionPreferences: prefs.emotionPreferences,
      stylePreferences: prefs.stylePreferences,
      recommendations: recs,
    };
  } finally {
    conn.release();
  }
}

export async function computeTasteTestForGuest(
  newlySelectedIds: string[],
  mergedLikedIds: string[]
): Promise<TasteTestResultResponse> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const [selectedSummary, prefSummary, recommendations] = await Promise.all([
    computeSessionPreferences(dbPool, s, newlySelectedIds),
    computeSessionPreferences(dbPool, s, mergedLikedIds),
    computeSessionRecommendations(dbPool, s, mergedLikedIds, 10),
  ]);

  return {
    savedToDb: false,
    saveNotice:
      '비인증 시연 세션에서 계산된 취향 결과이며 데이터베이스(TiDB)에는 저장되지 않았습니다. 페이지 이동 및 새로고침 후에도 현재 브라우저 세션에 유지됩니다.',
    mode: 'guest',
    demoUser: {
      userId: null,
      username: 'guest_session',
      displayName: '독립 시연 세션',
      mode: 'guest',
    },
    selectedArtworks: selectedSummary.likedArtworks,
    colorPreferences: prefSummary.colorPreferences,
    emotionPreferences: prefSummary.emotionPreferences,
    stylePreferences: prefSummary.stylePreferences,
    recommendations,
  };
}

// ============================================================================
// Public Collections, Likes & Inter-User Taste Similarity (user_preference)
// ============================================================================

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

async function computeTasteSimilaritiesForUsers(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  callerUserId: number,
  ownerUserIds: number[]
): Promise<{
  callerHasTasteData: boolean;
  byOwnerId: Map<
    number,
    {
      status: 'computed' | 'insufficient_data' | 'self';
      breakdown: TasteSimilarityBreakdown | null;
    }
  >;
}> {
  const byOwnerId = new Map<
    number,
    {
      status: 'computed' | 'insufficient_data' | 'self';
      breakdown: TasteSimilarityBreakdown | null;
    }
  >();

  const uniqueOtherOwners = Array.from(
    new Set(ownerUserIds.filter((id) => Number.isInteger(id) && id !== callerUserId))
  );

  for (const id of ownerUserIds) {
    if (id === callerUserId) {
      byOwnerId.set(id, { status: 'self', breakdown: null });
    }
  }

  const usersToCheck = [callerUserId, ...uniqueOtherOwners];
  const checkPlaceholders = usersToCheck.map(() => '?').join(', ');

  const [[scaleRows], [countRows]] = await Promise.all([
    dbPool.query<RowDataPacket[]>(
      `SELECT MAX(${safeIdent(s.prefScore)}) AS max_score FROM user_preference`
    ),
    dbPool.query<RowDataPacket[]>(
      `SELECT ${safeIdent(s.prefUserId)} AS user_id, COUNT(*) AS cnt
       FROM user_preference
       WHERE ${safeIdent(s.prefUserId)} IN (${checkPlaceholders})
       GROUP BY ${safeIdent(s.prefUserId)}`,
      usersToCheck
    ),
  ]);

  const maxScore = Number(scaleRows[0]?.max_score ?? 0);
  const divisor = maxScore > 1.0001 ? 100.0 : 1.0;

  const prefCountMap = new Map<number, number>();
  for (const r of countRows) {
    prefCountMap.set(Number(r.user_id), Number(r.cnt ?? 0));
  }

  const callerHasTasteData = (prefCountMap.get(callerUserId) ?? 0) > 0;
  if (!callerHasTasteData) {
    for (const id of uniqueOtherOwners) {
      byOwnerId.set(id, { status: 'insufficient_data', breakdown: null });
    }
    return { callerHasTasteData: false, byOwnerId };
  }

  const comparableOwners = uniqueOtherOwners.filter((id) => (prefCountMap.get(id) ?? 0) > 0);
  for (const id of uniqueOtherOwners) {
    if ((prefCountMap.get(id) ?? 0) === 0) {
      byOwnerId.set(id, { status: 'insufficient_data', breakdown: null });
    }
  }

  if (comparableOwners.length === 0) {
    return { callerHasTasteData: true, byOwnerId };
  }

  const ownerPlaceholders = comparableOwners.map(() => '?').join(', ');
  const [simRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       b.${safeIdent(s.prefUserId)} AS owner_user_id,
       LOWER(TRIM(a.${safeIdent(s.prefType)})) AS preference_type,
       SUM(
         LEAST(
           a.${safeIdent(s.prefScore)} / ?,
           b.${safeIdent(s.prefScore)} / ?
         )
       ) AS type_sim
     FROM user_preference a
     INNER JOIN user_preference b
       ON LOWER(TRIM(a.${safeIdent(s.prefType)})) = LOWER(TRIM(b.${safeIdent(s.prefType)}))
      AND LOWER(TRIM(a.${safeIdent(s.prefValue)})) = LOWER(TRIM(b.${safeIdent(s.prefValue)}))
     WHERE a.${safeIdent(s.prefUserId)} = ?
       AND b.${safeIdent(s.prefUserId)} IN (${ownerPlaceholders})
     GROUP BY b.${safeIdent(s.prefUserId)}, LOWER(TRIM(a.${safeIdent(s.prefType)}))`,
    [divisor, divisor, callerUserId, ...comparableOwners]
  );

  const rawByOwner = new Map<number, { color: number; emotion: number; style: number }>();
  for (const oid of comparableOwners) {
    rawByOwner.set(oid, { color: 0, emotion: 0, style: 0 });
  }

  for (const r of simRows) {
    const oid = Number(r.owner_user_id);
    const entry = rawByOwner.get(oid);
    if (!entry) continue;
    const type = String(r.preference_type || '').toLowerCase();
    const val = Math.min(1, Math.max(0, Number(r.type_sim ?? 0)));
    if (type === 'color') entry.color = val;
    else if (type === 'emotion') entry.emotion = val;
    else if (type === 'style') entry.style = val;
  }

  for (const oid of comparableOwners) {
    const raw = rawByOwner.get(oid)!;
    const total = roundTwoDecimals((raw.color * 0.5 + raw.emotion * 0.3 + raw.style * 0.2) * 100);
    byOwnerId.set(oid, {
      status: 'computed',
      breakdown: {
        total,
        color: roundTwoDecimals(raw.color * 100),
        emotion: roundTwoDecimals(raw.emotion * 100),
        style: roundTwoDecimals(raw.style * 100),
      },
    });
  }

  return { callerHasTasteData: true, byOwnerId };
}

function ownerNicknameExpr(s: ReturnType<typeof resolveSchemaCols>): string {
  const parts: string[] = [];
  if (s.userDisplayCol) {
    parts.push(`NULLIF(TRIM(u.${safeIdent(s.userDisplayCol)}), '')`);
  }
  if (s.userUsernameCol && s.userUsernameCol !== s.userDisplayCol) {
    parts.push(`NULLIF(TRIM(u.${safeIdent(s.userUsernameCol)}), '')`);
  }
  parts.push(`CONCAT('user_', u.${safeIdent(s.userIdCol)})`);
  return `COALESCE(${parts.join(', ')})`;
}

export async function getPublicCollections(options: {
  callerUserId: number | null;
  sort?: string;
}): Promise<PublicCollectionsResponse> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  if (!s.collIsPublic) {
    return {
      sort: 'popular',
      canSortBySimilarity: false,
      callerHasTasteData: false,
      isAuthenticated: options.callerUserId !== null,
      total: 0,
      items: [],
    };
  }

  const callerId = options.callerUserId;
  const isAuthenticated = callerId !== null && Number.isInteger(callerId);

  const [collRows] = await dbPool.query<RowDataPacket[]>(
    `WITH coll_artwork_counts AS (
       SELECT
         ${safeIdent(s.caCollId)} AS collection_id,
         COUNT(DISTINCT ${safeIdent(s.caArtworkId)}) AS artwork_count
       FROM collection_artwork
       GROUP BY ${safeIdent(s.caCollId)}
     )${
       s.hasCollLikeTable
         ? `,
     coll_like_counts AS (
       SELECT
         ${safeIdent(s.clCollId)} AS collection_id,
         COUNT(DISTINCT ${safeIdent(s.clUserId)}) AS like_count
       FROM collection_like
       GROUP BY ${safeIdent(s.clCollId)}
     )`
         : ''
     }
     SELECT
       c.${safeIdent(s.collId)} AS collection_id,
       c.${safeIdent(s.collName)} AS collection_name,
       ${s.collDesc ? `c.${safeIdent(s.collDesc)} AS description` : 'NULL AS description'},
       ${s.collCreated ? `c.${safeIdent(s.collCreated)} AS created_at` : 'NULL AS created_at'},
       c.${safeIdent(s.collUserId)} AS owner_user_id,
       ${ownerNicknameExpr(s)} AS owner_nickname,
       COALESCE(cac.artwork_count, 0) AS artwork_count,
       ${s.hasCollLikeTable ? 'COALESCE(clc.like_count, 0) AS like_count' : '0 AS like_count'},
       ${
         s.hasCollLikeTable && isAuthenticated
           ? `EXISTS (
                SELECT 1 FROM collection_like mycl
                WHERE mycl.${safeIdent(s.clCollId)} = c.${safeIdent(s.collId)}
                  AND mycl.${safeIdent(s.clUserId)} = ?
              ) AS is_liked_by_me`
           : '0 AS is_liked_by_me'
       }
     FROM collection c
     INNER JOIN users u ON c.${safeIdent(s.collUserId)} = u.${safeIdent(s.userIdCol)}
     LEFT JOIN coll_artwork_counts cac ON cac.collection_id = c.${safeIdent(s.collId)}
     ${
       s.hasCollLikeTable
         ? `LEFT JOIN coll_like_counts clc ON clc.collection_id = c.${safeIdent(s.collId)}`
         : ''
     }
     WHERE c.${safeIdent(s.collIsPublic)} = 1`,
    s.hasCollLikeTable && isAuthenticated ? [callerId] : []
  );

  if (collRows.length === 0) {
    let callerHasTasteData = false;
    if (isAuthenticated) {
      const simRes = await computeTasteSimilaritiesForUsers(dbPool, s, callerId!, []);
      callerHasTasteData = simRes.callerHasTasteData;
    }
    const canSortBySimilarity = isAuthenticated && callerHasTasteData;
    const requested = options.sort;
    const effectiveSort: PublicCollectionSort =
      requested === 'similar' && canSortBySimilarity
        ? 'similar'
        : requested === 'latest'
          ? 'latest'
          : 'popular';
    return {
      sort: effectiveSort,
      canSortBySimilarity,
      callerHasTasteData,
      isAuthenticated,
      total: 0,
      items: [],
    };
  }

  const collectionIds = collRows.map((r) => String(r.collection_id));
  const ownerIds = collRows.map((r) => Number(r.owner_user_id));

  const coverPlaceholders = collectionIds.map(() => '?').join(', ');
  const [coverRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       ca.${safeIdent(s.caCollId)} AS collection_id,
       a.${safeIdent(s.awImageUrl)} AS image_url,
       ${s.awLicense ? `a.${safeIdent(s.awLicense)} AS image_license` : 'NULL AS image_license'}
     FROM collection_artwork ca
     INNER JOIN artwork a ON ca.${safeIdent(s.caArtworkId)} = a.${safeIdent(s.awId)}
     WHERE ca.${safeIdent(s.caCollId)} IN (${coverPlaceholders})
     ORDER BY ca.${safeIdent(s.caCollId)} ASC, ${
       s.caOrder ? `ca.${safeIdent(s.caOrder)} ASC` : `a.${safeIdent(s.awId)} ASC`
     }`,
    collectionIds
  );

  const coversByColl = new Map<string, string[]>();
  for (const r of coverRows) {
    const cid = String(r.collection_id);
    const list = coversByColl.get(cid) ?? [];
    if (list.length >= 4) continue;
    const lic = evaluateImageLicense(r.image_license);
    const imgUrl = sanitizeHttpUrl(r.image_url);
    if (lic.verified && imgUrl) {
      list.push(imgUrl);
      coversByColl.set(cid, list);
    }
  }

  let callerHasTasteData = false;
  let similarityMap = new Map<
    number,
    {
      status: 'computed' | 'insufficient_data' | 'self';
      breakdown: TasteSimilarityBreakdown | null;
    }
  >();

  if (isAuthenticated) {
    const simResult = await computeTasteSimilaritiesForUsers(dbPool, s, callerId!, ownerIds);
    callerHasTasteData = simResult.callerHasTasteData;
    similarityMap = simResult.byOwnerId;
  }

  const canSortBySimilarity = isAuthenticated && callerHasTasteData;
  const requestedSort = options.sort;
  const effectiveSort: PublicCollectionSort =
    requestedSort === 'similar' && canSortBySimilarity
      ? 'similar'
      : requestedSort === 'latest'
        ? 'latest'
        : canSortBySimilarity && !requestedSort
          ? 'similar'
          : 'popular';

  const items: PublicCollectionSummary[] = collRows.map((r) => {
    const cid = String(r.collection_id);
    const ownerUserId = Number(r.owner_user_id);
    const isOwner = isAuthenticated && callerId === ownerUserId;
    const simEntry = isAuthenticated ? similarityMap.get(ownerUserId) : undefined;

    return {
      id: cid,
      name: String(r.collection_name || '이름 없는 컬렉션'),
      description: r.description ? String(r.description) : null,
      ownerUserId,
      ownerNickname: String(r.owner_nickname || `user_${ownerUserId}`),
      isOwner,
      artworkCount: Number(r.artwork_count ?? 0),
      likeCount: Number(r.like_count ?? 0),
      isLikedByMe: parseOptionalBool(r.is_liked_by_me) === true,
      coverImages: coversByColl.get(cid) ?? [],
      tasteSimilarity: isAuthenticated ? simEntry?.breakdown ?? null : null,
      tasteSimilarityStatus: !isAuthenticated
        ? 'unauthenticated'
        : isOwner
          ? 'self'
          : simEntry?.status ?? 'insufficient_data',
      createdAt: r.created_at ? String(r.created_at) : null,
    };
  });

  items.sort((a, b) => {
    if (effectiveSort === 'similar') {
      const rankStatus = (item: PublicCollectionSummary): number => {
        if (item.tasteSimilarityStatus === 'computed') return 0;
        if (item.tasteSimilarityStatus === 'self') return 1;
        return 2;
      };
      const ra = rankStatus(a);
      const rb = rankStatus(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0) {
        const sa = a.tasteSimilarity?.total ?? 0;
        const sb = b.tasteSimilarity?.total ?? 0;
        if (sa !== sb) return sb - sa;
      }
      if (a.likeCount !== b.likeCount) return b.likeCount - a.likeCount;
      return compareIdsDesc(a.id, b.id);
    }

    if (effectiveSort === 'latest') {
      if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) {
        return b.createdAt.localeCompare(a.createdAt);
      }
      return compareIdsDesc(a.id, b.id);
    }

    // popular
    if (a.likeCount !== b.likeCount) return b.likeCount - a.likeCount;
    if (a.artworkCount !== b.artworkCount) return b.artworkCount - a.artworkCount;
    return compareIdsDesc(a.id, b.id);
  });

  return {
    sort: effectiveSort,
    canSortBySimilarity,
    callerHasTasteData,
    isAuthenticated,
    total: items.length,
    items,
  };
}

function compareIdsDesc(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) {
    return nb - na;
  }
  return b.localeCompare(a);
}

export async function getPublicCollectionDetail(
  collectionId: string,
  callerUserId: number | null
): Promise<{
  status: 'not_found' | 'forbidden' | 'ok';
  collection?: PublicCollectionDetail;
}> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const isAuthenticated = callerUserId !== null && Number.isInteger(callerUserId);

  const [collRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       c.${safeIdent(s.collId)} AS collection_id,
       c.${safeIdent(s.collName)} AS collection_name,
       ${s.collDesc ? `c.${safeIdent(s.collDesc)} AS description` : 'NULL AS description'},
       ${s.collCreated ? `c.${safeIdent(s.collCreated)} AS created_at` : 'NULL AS created_at'},
       ${s.collIsPublic ? `c.${safeIdent(s.collIsPublic)} AS is_public` : '0 AS is_public'},
       c.${safeIdent(s.collUserId)} AS owner_user_id,
       ${ownerNicknameExpr(s)} AS owner_nickname,
       ${
         s.hasCollLikeTable
           ? `(SELECT COUNT(DISTINCT cl.${safeIdent(s.clUserId)})
               FROM collection_like cl
               WHERE cl.${safeIdent(s.clCollId)} = c.${safeIdent(s.collId)}) AS like_count`
           : '0 AS like_count'
       },
       ${
         s.hasCollLikeTable && isAuthenticated
           ? `EXISTS (
                SELECT 1 FROM collection_like mycl
                WHERE mycl.${safeIdent(s.clCollId)} = c.${safeIdent(s.collId)}
                  AND mycl.${safeIdent(s.clUserId)} = ?
              ) AS is_liked_by_me`
           : '0 AS is_liked_by_me'
       }
     FROM collection c
     INNER JOIN users u ON c.${safeIdent(s.collUserId)} = u.${safeIdent(s.userIdCol)}
     WHERE c.${safeIdent(s.collId)} = ?
     LIMIT 1`,
    s.hasCollLikeTable && isAuthenticated ? [callerIdOrNull(callerUserId), collectionId] : [collectionId]
  );

  if (collRows.length === 0) {
    return { status: 'not_found' };
  }

  const cr = collRows[0];
  const ownerUserId = Number(cr.owner_user_id);
  const isPublic = parseOptionalBool(cr.is_public) === true;
  const isOwner = isAuthenticated && callerUserId === ownerUserId;

  if (!isPublic && !isOwner) {
    return { status: 'forbidden' };
  }

  const [itemRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT ${artworkSelectColumns(s)}
     FROM collection_artwork ca
     INNER JOIN artwork a ON ca.${safeIdent(s.caArtworkId)} = a.${safeIdent(s.awId)}
     ${artworkJoins(s)}
     WHERE ca.${safeIdent(s.caCollId)} = ?
     ORDER BY ${s.caOrder ? `ca.${safeIdent(s.caOrder)} ASC` : `a.${safeIdent(s.awId)} ASC`}`,
    [collectionId]
  );

  const artworkIds = Array.from(new Set(itemRows.map((r) => String(r.artwork_id))));
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, artworkIds),
    fetchTopEmotionsForArtworks(dbPool, s, artworkIds),
  ]);

  const artworks = itemRows.map((r) => mapRowToArtworkSummary(r, colorsMap, emotionsMap));
  const coverImages = artworks
    .filter((w) => w.rightsVerified && Boolean(w.imageUrl))
    .map((w) => w.imageUrl as string)
    .slice(0, 4);

  let tasteSimilarity: TasteSimilarityBreakdown | null = null;
  let tasteSimilarityStatus: PublicCollectionDetail['tasteSimilarityStatus'] = 'unauthenticated';

  if (isAuthenticated) {
    if (isOwner) {
      tasteSimilarityStatus = 'self';
    } else {
      const simResult = await computeTasteSimilaritiesForUsers(dbPool, s, callerUserId!, [
        ownerUserId,
      ]);
      const entry = simResult.byOwnerId.get(ownerUserId);
      tasteSimilarity = entry?.breakdown ?? null;
      tasteSimilarityStatus = entry?.status ?? 'insufficient_data';
    }
  }

  return {
    status: 'ok',
    collection: {
      id: String(cr.collection_id),
      name: String(cr.collection_name || '이름 없는 컬렉션'),
      description: cr.description ? String(cr.description) : null,
      ownerUserId,
      ownerNickname: String(cr.owner_nickname || `user_${ownerUserId}`),
      isOwner,
      isPublic,
      artworkCount: artworks.length,
      likeCount: Number(cr.like_count ?? 0),
      isLikedByMe: parseOptionalBool(cr.is_liked_by_me) === true,
      coverImages,
      artworks,
      tasteSimilarity,
      tasteSimilarityStatus,
      createdAt: cr.created_at ? String(cr.created_at) : null,
    },
  };
}

function callerIdOrNull(id: number | null): number {
  return id ?? -1;
}

export async function toggleDbCollectionLike(
  userId: number,
  collectionId: string,
  liked: boolean
): Promise<{
  status: 'ok' | 'not_found' | 'forbidden_private' | 'self_like_not_allowed' | 'write_denied';
  likeCount?: number;
  isLikedByMe?: boolean;
}> {
  if (!Number.isInteger(userId) || userId <= 3) {
    return { status: 'write_denied' };
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  if (!s.hasCollLikeTable || !s.collIsPublic) {
    return { status: 'write_denied' };
  }

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    const [collRows] = await conn.query<RowDataPacket[]>(
      `SELECT
         ${safeIdent(s.collId)} AS collection_id,
         ${safeIdent(s.collUserId)} AS owner_user_id,
         ${safeIdent(s.collIsPublic)} AS is_public
       FROM collection
       WHERE ${safeIdent(s.collId)} = ?
       LIMIT 1`,
      [collectionId]
    );

    if (collRows.length === 0) {
      await conn.rollback();
      return { status: 'not_found' };
    }

    const row = collRows[0];
    const ownerUserId = Number(row.owner_user_id);
    const isPublic = parseOptionalBool(row.is_public) === true;

    if (ownerUserId === userId) {
      await conn.rollback();
      return { status: 'self_like_not_allowed' };
    }

    if (!isPublic) {
      await conn.rollback();
      return { status: 'forbidden_private' };
    }

    if (liked) {
      if (s.clCreated) {
        await conn.query(
          `INSERT IGNORE INTO collection_like (${safeIdent(s.clUserId)}, ${safeIdent(s.clCollId)}, ${safeIdent(s.clCreated)})
           VALUES (?, ?, NOW())`,
          [userId, collectionId]
        );
      } else {
        await conn.query(
          `INSERT IGNORE INTO collection_like (${safeIdent(s.clUserId)}, ${safeIdent(s.clCollId)})
           VALUES (?, ?)`,
          [userId, collectionId]
        );
      }
    } else {
      await conn.query(
        `DELETE FROM collection_like
         WHERE ${safeIdent(s.clUserId)} = ?
           AND ${safeIdent(s.clCollId)} = ?`,
        [userId, collectionId]
      );
    }

    const [cntRows] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT ${safeIdent(s.clUserId)}) AS like_count
       FROM collection_like
       WHERE ${safeIdent(s.clCollId)} = ?`,
      [collectionId]
    );
    const likeCount = Number(cntRows[0]?.like_count ?? 0);

    await conn.commit();
    return {
      status: 'ok',
      likeCount,
      isLikedByMe: liked,
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (isWriteDeniedError(err)) {
      return { status: 'write_denied' };
    }
    throw err;
  } finally {
    conn.release();
  }
}


