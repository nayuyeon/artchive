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
  PreferenceItem,
  RecommendedArtwork,
  SimilarityMode,
  TasteTestArtwork,
  TasteTestResultResponse,
  TasteTestStep,
  UserArchiveResponse,
  UserCollection,
  UserRecommendationsResponse,
  UserTasteResponse,
} from '../src/types/artchive.ts';

interface TableColumns {
  [columnName: string]: string;
}

interface SchemaRegistry {
  tables: Record<string, TableColumns>;
  loadedAt: number;
}

let pool: Pool | null = null;
let poolSignature = '';
let cachedSchema: SchemaRegistry | null = null;
const SCHEMA_TTL_MS = 5 * 60 * 1000;

export const ALLOWED_DEMO_USER_IDS = new Set<number>([1, 2, 3]);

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
 * Exact normalized allowlist for image_license.
 * Substring matching is intentionally prohibited.
 */
const ALLOWED_IMAGE_LICENSES = new Set<string>([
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

function evaluateImageLicense(rawLicense: unknown): {
  verified: boolean;
  label: string | null;
} {
  if (rawLicense == null) {
    return { verified: false, label: null };
  }
  const rawStr = String(rawLicense).trim();
  if (!rawStr) {
    return { verified: false, label: null };
  }
  const normalized = normalizeLicense(rawStr);
  return {
    verified: ALLOWED_IMAGE_LICENSES.has(normalized),
    label: rawStr,
  };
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
    `SELECT TABLE_NAME, COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()`
  );

  const tables: Record<string, TableColumns> = {};
  for (const row of rows) {
    const tableName = String(row.TABLE_NAME || '').toLowerCase();
    const colName = String(row.COLUMN_NAME || '');
    if (!tableName || !colName || !/^[a-zA-Z0-9_]+$/.test(colName)) continue;
    if (!tables[tableName]) {
      tables[tableName] = {};
    }
    tables[tableName][colName.toLowerCase()] = colName;
  }

  cachedSchema = {
    tables,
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

    caCollId: pickCol(collAwCols, ['collection_id']) || 'collection_id',
    caArtworkId: pickCol(collAwCols, ['artwork_id']) || 'artwork_id',
    caOrder: pickCol(collAwCols, ['added_at', 'created_at', 'sort_order', 'id']),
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
      `SELECT ${safeIdent(s.stylePk)} AS id, ${safeIdent(s.styleName)} AS name
       FROM art_style
       ORDER BY ${safeIdent(s.styleName)} ASC`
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

  const styles: FilterOption[] = styleRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    subLabel: null,
  }));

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
  const license = evaluateImageLicense(row.image_license);
  const rawImg = sanitizeHttpUrl(row.image_url);
  const sourceUrl = sanitizeHttpUrl(row.source_url);
  const years = formatYearDisplay(row.creation_year_start, row.creation_year_end);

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
    imageUrl: license.verified ? rawImg : null,
    sourceUrl,
    rightsVerified: license.verified && rawImg !== null,
    imageLicense: license.label,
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
    st.${safeIdent(s.styleName)} AS style_name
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
  page?: number;
  limit?: number;
}

export async function queryArtworks(options: ArtworkQueryOptions): Promise<ArtworksListResponse> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const whereParts: string[] = [];
  const params: (string | number)[] = [];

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
       ORDER BY total_similarity DESC, a.${safeIdent(s.awId)} ASC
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
       ORDER BY es.emotion_overlap DESC, a.${safeIdent(s.awId)} ASC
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
// Demo User Personalization (Read-Only, Strictly Restricted to user_id 1, 2, 3)
// ============================================================================

export const ONBOARDING_DEMO_EMAIL = 'onboarding_demo@artchive.local';
export const ONBOARDING_DEMO_NICKNAME = 'taste_demo';

export async function isReadableDemoUserId(userId: number): Promise<boolean> {
  if (ALLOWED_DEMO_USER_IDS.has(userId)) return true;
  if (!Number.isInteger(userId) || userId <= 3) return false;
  const dbPool = getPool();
  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT user_id FROM users WHERE user_id = ? AND email = ? LIMIT 1`,
    [userId, ONBOARDING_DEMO_EMAIL]
  );
  return rows.length > 0;
}

export async function getDemoUsers(): Promise<DemoUser[]> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       ${safeIdent(s.userIdCol)} AS user_id,
       ${s.userUsernameCol ? `${safeIdent(s.userUsernameCol)} AS username` : `CONCAT('user0', ${safeIdent(s.userIdCol)}) AS username`},
       ${s.userDisplayCol ? `${safeIdent(s.userDisplayCol)} AS display_name` : `CONCAT('user0', ${safeIdent(s.userIdCol)}) AS display_name`}
     FROM users
     WHERE ${safeIdent(s.userIdCol)} IN (1, 2, 3)
        OR email = ?
     ORDER BY ${safeIdent(s.userIdCol)} ASC`,
    [ONBOARDING_DEMO_EMAIL]
  );

  return rows.map((r) => ({
    userId: Number(r.user_id),
    username: String(r.username || `user0${r.user_id}`),
    displayName: String(r.display_name || r.username || `user0${r.user_id}`),
  }));
}

async function getDemoUserById(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  userId: number
): Promise<DemoUser> {
  const [rows] = await dbPool.query<RowDataPacket[]>(
    `SELECT
       ${safeIdent(s.userIdCol)} AS user_id,
       ${s.userUsernameCol ? `${safeIdent(s.userUsernameCol)} AS username` : `CONCAT('user0', ${safeIdent(s.userIdCol)}) AS username`},
       ${s.userDisplayCol ? `${safeIdent(s.userDisplayCol)} AS display_name` : `CONCAT('user0', ${safeIdent(s.userIdCol)}) AS display_name`}
     FROM users
     WHERE ${safeIdent(s.userIdCol)} = ?
     LIMIT 1`,
    [userId]
  );

  if (rows.length > 0) {
    return {
      userId: Number(rows[0].user_id),
      username: String(rows[0].username || `user0${userId}`),
      displayName: String(rows[0].display_name || rows[0].username || `user0${userId}`),
    };
  }
  return { userId, username: `user0${userId}`, displayName: `user0${userId}` };
}

function normalizePrefScore(raw: unknown): number {
  const val = Number(raw ?? 0);
  if (!Number.isFinite(val)) return 0;
  return val;
}

export async function getUserTaste(userId: number): Promise<UserTasteResponse> {
  if (!(await isReadableDemoUserId(userId))) {
    throw new Error('허용되지 않은 시연용 이용자 ID입니다.');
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

  const [user, [prefRows], [emotionRows], [styleRows], [likedRows]] = await Promise.all([
    getDemoUserById(dbPool, s, userId),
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
      `SELECT ${safeIdent(s.stylePk)} AS id, ${safeIdent(s.styleName)} AS name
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

  const styleById = new Map<string, string>();
  for (const sr of styleRows) {
    styleById.set(String(sr.id), String(sr.name));
  }

  const colorPreferences: PreferenceItem[] = [];
  const emotionPreferences: PreferenceItem[] = [];
  const stylePreferences: PreferenceItem[] = [];

  for (const row of prefRows) {
    const type = String(row.preference_type || '').trim().toLowerCase();
    const rawVal = String(row.preference_value ?? '').trim();
    const rawScore = normalizePrefScore(row.preference_score);
    // Normalize to 0..1 if stored in 0..100, or preserve 0..1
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
      const emo =
        emotionById.get(rawVal) || emotionByName.get(rawVal.toLowerCase()) || null;
      emotionPreferences.push({
        value: rawVal,
        label: emo ? emo.nameKr : rawVal,
        subLabel: emo ? emo.name : null,
        score,
      });
    } else if (type === 'style') {
      const resolvedName = styleById.get(rawVal) || rawVal;
      stylePreferences.push({
        value: rawVal,
        label: resolvedName,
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
    user,
    colorPreferences,
    emotionPreferences,
    stylePreferences,
    likedArtworks,
  };
}

export async function getUserRecommendations(
  userId: number,
  limitParam = 30
): Promise<UserRecommendationsResponse> {
  if (!(await isReadableDemoUserId(userId))) {
    throw new Error('허용되지 않은 시연용 이용자 ID입니다.');
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);
  const limit = Math.min(60, Math.max(1, limitParam));

  const user = await getDemoUserById(dbPool, s, userId);

  // Check if user_preference scores are stored on 0..1 or 0..100 scale
  const [scaleRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT MAX(${safeIdent(s.prefScore)}) AS max_score
     FROM user_preference
     WHERE ${safeIdent(s.prefUserId)} = ?`,
    [userId]
  );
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
         SUM(LEAST(acf.ratio, ucp.pref_ratio)) AS sim
       FROM art_color_family acf
       INNER JOIN user_color_pref ucp ON acf.color_family = ucp.color_family
       GROUP BY acf.artwork_id
     ),
     user_emotion_pref AS (
       SELECT
         e.${safeIdent(s.emoPk)} AS emotion_id,
         SUM(up.${safeIdent(s.prefScore)} / ?) AS pref_ratio
       FROM user_preference up
       INNER JOIN emotion e
         ON CAST(up.${safeIdent(s.prefValue)} AS CHAR) = CAST(e.${safeIdent(s.emoPk)} AS CHAR)
         OR LOWER(TRIM(up.${safeIdent(s.prefValue)})) = LOWER(TRIM(e.${safeIdent(s.emoName)}))
         OR LOWER(TRIM(up.${safeIdent(s.prefValue)})) = LOWER(TRIM(e.${safeIdent(s.emoNameKr)}))
       WHERE up.${safeIdent(s.prefUserId)} = ?
         AND LOWER(TRIM(up.${safeIdent(s.prefType)})) = 'emotion'
       GROUP BY e.${safeIdent(s.emoPk)}
     ),
     emotion_sim AS (
       SELECT
         aer.${safeIdent(s.rvAid)} AS artwork_id,
         SUM(LEAST(aer.${safeIdent(s.rvRatio)}, uep.pref_ratio)) AS sim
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
       COALESCE(es.sim, 0) AS emotion_similarity,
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
     ORDER BY recommendation_score DESC, a.${safeIdent(s.awId)} ASC
     LIMIT ?`,
    [prefDivisor, userId, prefDivisor, userId, prefDivisor, userId, userId, limit]
  );

  const recIds = rows.map((r) => String(r.artwork_id));
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, recIds),
    fetchTopEmotionsForArtworks(dbPool, s, recIds),
  ]);

  const items: RecommendedArtwork[] = rows.map((row) => {
    const recScore = Math.round(Number(row.recommendation_score ?? 0) * 10) / 10;
    const colorSim = Number(row.color_similarity ?? 0);
    const emoSim = Number(row.emotion_similarity ?? 0);
    const stylePref = Number(row.style_preference ?? 0);
    return {
      ...mapRowToArtworkSummary(row, colorsMap, emotionsMap),
      recommendationScore: recScore,
      colorSimilarity: colorSim,
      emotionSimilarity: emoSim,
      stylePreference: stylePref,
      similarityScore: recScore,
      styleScore: stylePref,
    };
  });

  return {
    user,
    total: items.length,
    items,
  };
}

export async function getUserArchive(userId: number): Promise<UserArchiveResponse> {
  if (!(await isReadableDemoUserId(userId))) {
    throw new Error('허용되지 않은 시연용 이용자 ID입니다.');
  }

  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const [user, [collRows], [itemRows]] = await Promise.all([
    getDemoUserById(dbPool, s, userId),
    dbPool.query<RowDataPacket[]>(
      `SELECT
         c.${safeIdent(s.collId)} AS collection_id,
         c.${safeIdent(s.collName)} AS collection_name,
         ${s.collDesc ? `c.${safeIdent(s.collDesc)} AS description` : 'NULL AS description'}
       FROM collection c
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
    return {
      id: cid,
      name: String(cr.collection_name || 'Untitled Collection'),
      description: cr.description ? String(cr.description) : null,
      artworkCount: works.length,
      artworks: works,
    };
  });

  const totalSavedArtworks = collections.reduce((sum, c) => sum + c.artworkCount, 0);

  return {
    user,
    totalCollections: collections.length,
    totalSavedArtworks,
    collections,
  };
}

// ============================================================================
// Onboarding Taste Test (5 Steps x 4 Works, Diverse Curation & Transaction Save)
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

export async function getTasteTestSteps(): Promise<TasteTestStep[]> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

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
    if (preferFreshStyle) {
      matches.sort((a, b) => {
        const ca = a.styleId ? usedStyleCounts.get(a.styleId) ?? 0 : 0;
        const cb = b.styleId ? usedStyleCounts.get(b.styleId) ?? 0 : 0;
        if (ca !== cb) return ca - cb;
        return a.id.localeCompare(b.id);
      });
    }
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

  // Step 1: Color Family Contrasts (warm red/orange, cool blue/cyan, green/yellow, neutral)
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

  // Step 2: Saturation & Lightness Quadrants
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

  // Step 3: Emotion Diversity (4 distinct dominant emotions)
  const step3: EligibleCandidate[] = [];
  const step3Emotions = new Set<string>();
  const distinctEmotionIds = Array.from(
    new Set(poolCandidates.map((c) => c.topEmotionId).filter((e): e is string => Boolean(e)))
  );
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

  // Step 4: Art Style Diversity (4 distinct styles not yet heavily shown)
  const step4: EligibleCandidate[] = [];
  const step4Styles = new Set<string>();
  const distinctStyleIds = Array.from(
    new Set(poolCandidates.map((c) => c.styleId).filter((st): st is string => Boolean(st)))
  ).sort((a, b) => (usedStyleCounts.get(a) ?? 0) - (usedStyleCounts.get(b) ?? 0));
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

  // Step 5: Final Balanced Archive Mix (diverse color_family + style)
  const step5: EligibleCandidate[] = [];
  const step5Colors = new Set<string>();
  for (const c of poolCandidates) {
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

async function computeSessionTasteAndRecommendations(
  dbPool: Pool,
  s: ReturnType<typeof resolveSchemaCols>,
  artworkIds: string[]
): Promise<Omit<TasteTestResultResponse, 'savedToDb' | 'saveNotice' | 'demoUser'>> {
  const placeholders = artworkIds.map(() => '?').join(', ');

  const [
    [selectedRows],
    [colorPrefRows],
    [emotionPrefRows],
    [stylePrefRows],
  ] = await Promise.all([
    dbPool.query<RowDataPacket[]>(
      `SELECT ${artworkSelectColumns(s)}
       FROM artwork a
       ${artworkJoins(s)}
       WHERE a.${safeIdent(s.awId)} IN (${placeholders})
       ORDER BY a.${safeIdent(s.awId)} ASC`,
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
         COUNT(*) AS cnt
       FROM artwork a
       INNER JOIN art_style st ON a.${safeIdent(s.awStyleId)} = st.${safeIdent(s.stylePk)}
       WHERE a.${safeIdent(s.awId)} IN (${placeholders})
       GROUP BY st.${safeIdent(s.stylePk)}, st.${safeIdent(s.styleName)}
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
  const stylePreferences: PreferenceItem[] = stylePrefRows.map((r) => ({
    value: String(r.style_name),
    label: String(r.style_name),
    score: totalStyleCnt > 0 ? Number(r.cnt) / totalStyleCnt : 0,
  }));

  // Compute TOP 10 SQL recommendations matching the exact 50/30/20 formula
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
       SELECT acf.artwork_id, SUM(LEAST(acf.ratio, scp.pref_ratio)) AS sim
       FROM art_color_family acf
       INNER JOIN session_color_pref scp ON acf.color_family = scp.color_family
       GROUP BY acf.artwork_id
     ),
     session_emotion_pref AS (
       SELECT
         ${safeIdent(s.rvEid)} AS emotion_id,
         AVG(${safeIdent(s.rvRatio)}) AS pref_ratio
       FROM artwork_emotion_ratio
       WHERE ${safeIdent(s.rvAid)} IN (${placeholders})
       GROUP BY ${safeIdent(s.rvEid)}
     ),
     emotion_sim AS (
       SELECT aer.${safeIdent(s.rvAid)} AS artwork_id, SUM(LEAST(aer.${safeIdent(s.rvRatio)}, sep.pref_ratio)) AS sim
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
       COALESCE(es.sim, 0) AS emotion_similarity,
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
     ORDER BY recommendation_score DESC, a.${safeIdent(s.awId)} ASC
     LIMIT 10`,
    [...artworkIds, ...artworkIds, ...artworkIds, ...artworkIds]
  );

  const allNeededIds = Array.from(
    new Set([
      ...selectedRows.map((r) => String(r.artwork_id)),
      ...recRows.map((r) => String(r.artwork_id)),
    ])
  );
  const [colorsMap, emotionsMap] = await Promise.all([
    fetchColorsForArtworks(dbPool, s, allNeededIds),
    fetchTopEmotionsForArtworks(dbPool, s, allNeededIds),
  ]);

  const selectedArtworks = selectedRows.map((r) =>
    mapRowToArtworkSummary(r, colorsMap, emotionsMap)
  );
  const recommendations: RecommendedArtwork[] = recRows.map((r) => {
    const recScore = Math.round(Number(r.recommendation_score ?? 0) * 10) / 10;
    const colorSim = Number(r.color_similarity ?? 0);
    const emoSim = Number(r.emotion_similarity ?? 0);
    const stylePref = Number(r.style_preference ?? 0);
    return {
      ...mapRowToArtworkSummary(r, colorsMap, emotionsMap),
      recommendationScore: recScore,
      colorSimilarity: colorSim,
      emotionSimilarity: emoSim,
      stylePreference: stylePref,
      similarityScore: recScore,
      styleScore: stylePref,
    };
  });

  return {
    selectedArtworks,
    colorPreferences,
    emotionPreferences,
    stylePreferences,
    recommendations,
  };
}

export async function submitTasteTest(
  rawArtworkIds: string[],
  allowPersist: boolean
): Promise<TasteTestResultResponse> {
  const dbPool = getPool();
  const registry = await getSchemaRegistry(dbPool);
  const s = resolveSchemaCols(registry);

  const dedupedIds = Array.from(
    new Set(rawArtworkIds.map((id) => id.trim()).filter((id) => id.length > 0 && id.length <= 64))
  );
  if (dedupedIds.length < 3) {
    throw new Error('취향 분석을 위해 최소 3개 이상의 작품을 선택해야 합니다.');
  }
  if (dedupedIds.length > 20) {
    throw new Error('한 번에 최대 20개 작품까지 선택할 수 있습니다.');
  }

  // Validate that all submitted artwork IDs actually exist in the artwork table
  const placeholders = dedupedIds.map(() => '?').join(', ');
  const [validRows] = await dbPool.query<RowDataPacket[]>(
    `SELECT ${safeIdent(s.awId)} AS artwork_id
     FROM artwork
     WHERE ${safeIdent(s.awId)} IN (${placeholders})`,
    dedupedIds
  );
  const validIds = validRows.map((r) => String(r.artwork_id));
  if (validIds.length < 3) {
    throw new Error('유효한 작품이 최소 3개 이상 선택되어야 합니다.');
  }

  if (allowPersist) {
    const conn = await dbPool.getConnection();
    try {
      await conn.beginTransaction();

      const [existingUsers] = await conn.query<RowDataPacket[]>(
        `SELECT user_id, nickname FROM users WHERE email = ? LIMIT 1`,
        [ONBOARDING_DEMO_EMAIL]
      );

      let targetUserId: number;
      if (existingUsers.length > 0) {
        targetUserId = Number(existingUsers[0].user_id);
      } else {
        const [insertRes] = await conn.query<ResultSetHeader>(
          `INSERT INTO users (nickname, email) VALUES (?, ?)`,
          [ONBOARDING_DEMO_NICKNAME, ONBOARDING_DEMO_EMAIL]
        );
        targetUserId = Number(insertRes.insertId);
      }

      // Hard safeguard: never modify user01, user02, user03
      if (!Number.isInteger(targetUserId) || targetUserId <= 3) {
        throw new Error('Protected demo accounts cannot be modified.');
      }

      // Reset prior onboarding run ONLY for the dedicated onboarding demo user
      await conn.query(
        `DELETE FROM user_feedback WHERE user_id = ? AND user_id > 3`,
        [targetUserId]
      );

      // Insert selected artworks with is_liked = TRUE and rating = NULL (no synthetic 5-star rating)
      for (const aid of validIds) {
        await conn.query(
          `INSERT INTO user_feedback (user_id, artwork_id, rating, is_liked)
           VALUES (?, ?, NULL, TRUE)
           ON DUPLICATE KEY UPDATE is_liked = TRUE`,
          [targetUserId, aid]
        );
      }

      await conn.commit();

      // Query real user_preference VIEW and 50/30/20 SQL recommendations after commit
      const [taste, recs] = await Promise.all([
        getUserTaste(targetUserId),
        getUserRecommendations(targetUserId, 10),
      ]);

      return {
        savedToDb: true,
        saveNotice:
          '취향 테스트 전용 시연 계정(taste_demo)의 user_feedback에 저장한 뒤 user_preference VIEW를 조회했습니다. 기존 user01, user02, user03 데이터는 변경되지 않았습니다.',
        demoUser: taste.user,
        selectedArtworks: taste.likedArtworks,
        colorPreferences: taste.colorPreferences,
        emotionPreferences: taste.emotionPreferences,
        stylePreferences: taste.stylePreferences,
        recommendations: recs.items,
      };
    } catch (err) {
      await conn.rollback().catch(() => {});
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const isWriteDenied =
        code === 'ER_TABLEACCESS_DENIED_ERROR' ||
        code === 'ER_DBACCESS_DENIED_ERROR' ||
        code === 'ER_SPECIFIC_ACCESS_DENIED_ERROR';
      if (!isWriteDenied) {
        console.error('[submitTasteTest] transaction fallback:', err);
      }
      // Fall through to exact session-only calculation
    } finally {
      conn.release();
    }
  }

  const sessionResult = await computeSessionTasteAndRecommendations(dbPool, s, validIds);
  return {
    savedToDb: false,
    saveNotice:
      '쓰기 권한 또는 인증 확인 전 상태이므로 테스트 세션 내에서 동일한 기준으로 취향을 계산했습니다. 데이터베이스에는 저장되지 않았습니다.',
    demoUser: null,
    ...sessionResult,
  };
}
