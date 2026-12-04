export interface EnvPresence {
  TIDB_HOST: boolean;
  TIDB_PORT: boolean;
  TIDB_USER: boolean;
  TIDB_PASSWORD: boolean;
  TIDB_DATABASE: boolean;
}

export interface ArchiveCounts {
  artworks: number;
  artists: number;
  museums: number;
  styles: number;
  emotions: number;
  colors: number;
}

export interface HealthResponse {
  status: 'ok' | 'unconfigured' | 'error';
  configured: boolean;
  connected: boolean;
  tlsVerified: boolean;
  missingEnv: string[];
  envStatus: EnvPresence;
  counts: ArchiveCounts | null;
  error: string | null;
}

export type ColorFamilyKey =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'magenta'
  | 'neutral';

export interface FilterOption {
  id: string;
  name: string;
  nameKr?: string | null;
  subLabel?: string | null;
}

export interface ColorFamilyOption {
  id: ColorFamilyKey;
  name: string;
  swatchHex: string;
}

export interface FiltersResponse {
  museums: FilterOption[];
  styles: FilterOption[];
  emotions: FilterOption[];
  colorFamilies: ColorFamilyOption[];
}

export interface ArtworkColor {
  rank: number;
  hex: string;
  hue: number | null;
  saturation: number | null;
  lightness: number | null;
  /** Raw 0..1 color_ratio from artwork_color */
  ratio: number;
  colorFamily: string | null;
}

export interface ArtworkEmotion {
  emotionId: string;
  name: string;
  nameKr: string;
  /** Raw 0..1 emotion_ratio from artwork_emotion_ratio */
  ratio: number;
}

export type ImageVerificationStatus =
  | 'verified'
  | 'missing_url'
  | 'missing_attribution'
  | 'license_unverified';

export interface ArtworkSummary {
  id: string;
  title: string;
  artistName: string;
  creationYearStart: number | null;
  creationYearEnd: number | null;
  yearDisplay: string | null;
  museumId: string | null;
  museumName: string | null;
  styleId: string | null;
  styleName: string | null;
  styleNameKr?: string | null;
  imageUrl: string | null;
  sourceUrl: string | null;
  rightsVerified: boolean;
  imageLicense: string | null;
  imageStatus?: ImageVerificationStatus;
  requiresAttribution?: boolean;
  isOnView: boolean | null;
  gallery: string | null;
  colors: ArtworkColor[];
  topEmotion: ArtworkEmotion | null;
  /** Present on combined SQL similarity results or personalized recommendations (0..100) */
  similarityScore?: number | null;
  colorSimilarity?: number | null;
  emotionSimilarity?: number | null;
  styleMatch?: boolean | null;
  styleScore?: number | null;
  /** Present on emotion-only fallback recommendations (0..100) */
  emotionOverlapScore?: number | null;
}

export interface ArtworkColorStats {
  averageSaturation: number | null;
  averageLightness: number | null;
}

export type SimilarityMode = 'combined' | 'emotion_only' | 'none';

export interface ArtworkDetail extends ArtworkSummary {
  artistMeta: string | null;
  emotions: ArtworkEmotion[];
  colorStats: ArtworkColorStats | null;
  similarityMode: SimilarityMode;
  similarArtworks: ArtworkSummary[];
}

export interface ArtworksListResponse {
  items: ArtworkSummary[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  onlyVerified: boolean;
}

export interface DemoUser {
  userId: number | null;
  username: string;
  displayName: string;
  mode: 'guest' | 'user';
}

export interface PreferenceItem {
  value: string;
  label: string;
  subLabel?: string | null;
  swatchHex?: string | null;
  /** Normalized 0..1 score */
  score: number;
}

export interface UserTasteResponse {
  user: DemoUser;
  savedToDb: boolean;
  persistenceNotice: string;
  colorPreferences: PreferenceItem[];
  emotionPreferences: PreferenceItem[];
  stylePreferences: PreferenceItem[];
  likedArtworks: ArtworkSummary[];
}

export interface RecommendedArtwork extends ArtworkSummary {
  recommendationScore: number;
  colorSimilarity: number;
  emotionSimilarity: number;
  stylePreference: number;
  recommendationReason: string;
}

export interface UserRecommendationsResponse {
  user: DemoUser;
  savedToDb: boolean;
  persistenceNotice: string;
  hasPreferences: boolean;
  total: number;
  items: RecommendedArtwork[];
}

export interface UserCollection {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  likeCount: number;
  artworkCount: number;
  coverImages: string[];
  artworks: ArtworkSummary[];
}

export interface CollectionBrief {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  likeCount: number;
  artworkCount: number;
  artworkIds: string[];
  coverImages: string[];
}

export interface UserArchiveResponse {
  user: DemoUser;
  savedToDb: boolean;
  persistenceNotice: string;
  totalCollections: number;
  totalSavedArtworks: number;
  collections: UserCollection[];
}

export type PublicCollectionSort = 'similar' | 'popular' | 'latest';

export interface TasteSimilarityBreakdown {
  total: number;
  color: number;
  emotion: number;
  style: number;
}

export interface PublicCollectionSummary {
  id: string;
  name: string;
  description: string | null;
  ownerUserId: number;
  ownerNickname: string;
  isOwner: boolean;
  artworkCount: number;
  likeCount: number;
  isLikedByMe: boolean;
  coverImages: string[];
  tasteSimilarity: TasteSimilarityBreakdown | null;
  tasteSimilarityStatus: 'computed' | 'insufficient_data' | 'unauthenticated' | 'self';
  createdAt: string | null;
}

export interface PublicCollectionsResponse {
  sort: PublicCollectionSort;
  canSortBySimilarity: boolean;
  callerHasTasteData: boolean;
  isAuthenticated: boolean;
  total: number;
  items: PublicCollectionSummary[];
}

export interface PublicCollectionDetail extends PublicCollectionSummary {
  isPublic: boolean;
  artworks: ArtworkSummary[];
}

export interface MeStateResponse {
  mode: 'guest' | 'user';
  user: DemoUser;
  email: string | null;
  savedToDb: boolean;
  persistenceNotice: string;
  hasCompletedTasteTest: boolean;
  likedArtworkIds: string[];
  collections: CollectionBrief[];
}

export interface TasteTestArtwork {
  id: string;
  title: string;
  artistName: string;
  yearDisplay: string | null;
  museumName: string | null;
  imageUrl: string;
}

export interface TasteTestStep {
  stepNumber: number;
  promptTitle: string;
  promptSubtitle: string;
  artworks: TasteTestArtwork[];
}

export interface TasteTestStartResponse {
  sessionToken: string;
  steps: TasteTestStep[];
  minSelections: number;
}

export interface TasteTestResultResponse {
  savedToDb: boolean;
  saveNotice: string;
  mode: 'guest' | 'user';
  demoUser: DemoUser;
  selectedArtworks: ArtworkSummary[];
  colorPreferences: PreferenceItem[];
  emotionPreferences: PreferenceItem[];
  stylePreferences: PreferenceItem[];
  recommendations: RecommendedArtwork[];
}
