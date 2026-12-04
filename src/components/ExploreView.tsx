import React, { useEffect, useState, useCallback } from 'react';
import { Search, X, RotateCcw, ArrowRight } from 'lucide-react';
import type {
  ArtworksListResponse,
  ArtworkSummary,
  FiltersResponse,
  HealthResponse,
} from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface ExploreViewProps {
  health: HealthResponse;
  likedIds: Set<string>;
  savedArtworkIds: Set<string>;
  onToggleLike: (artworkId: string) => void;
  onOpenSaveModal: (artwork: ArtworkSummary) => void;
  onSelectArtwork: (id: string) => void;
  onStartTasteTest: () => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  health,
  likedIds,
  savedArtworkIds,
  onToggleLike,
  onOpenSaveModal,
  onSelectArtwork,
  onStartTasteTest,
}) => {
  const [filters, setFilters] = useState<FiltersResponse>({
    museums: [],
    styles: [],
    emotions: [],
    colorFamilies: [],
  });

  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [colorFamily, setColorFamily] = useState('');
  const [emotionId, setEmotionId] = useState('');
  const [emotionMinPercent, setEmotionMinPercent] = useState(20);
  const [styleId, setStyleId] = useState('');
  const [museumId, setMuseumId] = useState('');
  const [onlyVerified, setOnlyVerified] = useState(true);

  const [items, setItems] = useState<ArtworkSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadFilters() {
      try {
        const res = await fetch('/api/filters');
        if (!res.ok) return;
        const data: FiltersResponse = await res.json();
        if (!cancelled) setFilters(data);
      } catch {
        // Filter lists stay empty on transient failure
      }
    }
    loadFilters();
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchArtworks = useCallback(
    async (targetPage: number, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams();
        params.set('page', String(targetPage));
        params.set('limit', '25');
        if (appliedQuery.trim()) params.set('q', appliedQuery.trim());
        if (colorFamily) params.set('colorFamily', colorFamily);
        if (emotionId) {
          params.set('emotionId', emotionId);
          params.set('emotionMinRatio', String(emotionMinPercent / 100));
        }
        if (styleId) params.set('styleId', styleId);
        if (museumId) params.set('museumId', museumId);
        params.set('onlyVerified', onlyVerified ? 'true' : 'false');

        const res = await fetch(`/api/artworks?${params.toString()}`);
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || '작품 목록을 불러오지 못했습니다.');
        }

        const data: ArtworksListResponse = await res.json();
        setItems((prev) => (append ? [...prev, ...data.items] : data.items));
        setTotal(data.total);
        setPage(data.page);
        setHasMore(data.hasMore);
      } catch (err) {
        setError(err instanceof Error ? err.message : '작품 목록 조회에 실패했습니다.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [appliedQuery, colorFamily, emotionId, emotionMinPercent, styleId, museumId, onlyVerified]
  );

  useEffect(() => {
    fetchArtworks(1, false);
  }, [fetchArtworks]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput);
  };

  const hasActiveFilters = Boolean(
    appliedQuery.trim() || colorFamily || emotionId || styleId || museumId
  );

  const resetFilters = () => {
    setSearchInput('');
    setAppliedQuery('');
    setColorFamily('');
    setEmotionId('');
    setEmotionMinPercent(20);
    setStyleId('');
    setMuseumId('');
  };

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Curatorial Editorial Header */}
      <div className="border-b border-[#E4DFD5] pb-7 mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            EXPLORE · CURATED ARCHIVE
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            작품 탐색
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-xl">
            색감과 감정, 미술 사조의 결을 따라 작품을 둘러보고 마음에 드는 작품에 좋아요나 컬렉션 저장을 남겨 보세요.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-4">
          <button
            type="button"
            onClick={onStartTasteTest}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413]"
          >
            <span>나의 미술 취향 찾기</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          {health.counts && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C5852] tabular-nums">
              <span>
                작품 <strong className="text-[#141413] font-medium">{health.counts.artworks.toLocaleString('ko-KR')}</strong>점
              </span>
              <span aria-hidden="true">·</span>
              <span>
                작가 <strong className="text-[#141413] font-medium">{health.counts.artists.toLocaleString('ko-KR')}</strong>명
              </span>
              <span aria-hidden="true">·</span>
              <span>
                미술관 <strong className="text-[#141413] font-medium">{health.counts.museums.toLocaleString('ko-KR')}</strong>곳
              </span>
              <span aria-hidden="true">·</span>
              <span>
                사조 <strong className="text-[#141413] font-medium">{health.counts.styles.toLocaleString('ko-KR')}</strong>개
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="mb-10 space-y-4">
        {/* Row 1: Search + Emotion/Style/Museum Selects */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <form onSubmit={handleSearchSubmit} className="lg:col-span-4 relative flex items-center">
            <Search className="w-4 h-4 text-[#6B6861] absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="작품명 또는 작가명(원문) 검색"
              aria-label="작품명 또는 작가명 검색"
              className="w-full pl-10 pr-20 py-2.5 text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] placeholder:text-[#8A847B] focus:outline-none focus:border-[#141413] transition-colors"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedQuery('');
                }}
                aria-label="검색어 지우기"
                className="absolute right-14 p-1 text-[#6B6861] hover:text-[#141413] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              className="absolute right-2 px-2.5 py-1 text-xs font-medium text-[#141413] hover:bg-[#F4F0E8] transition-colors cursor-pointer"
            >
              검색
            </button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={emotionId}
              onChange={(e) => setEmotionId(e.target.value)}
              aria-label="감정 필터"
              className="w-full px-3 py-2.5 text-xs sm:text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413] cursor-pointer"
            >
              <option value="">전체 감정</option>
              {filters.emotions.map((emo) => (
                <option key={emo.id} value={emo.id}>
                  {emo.name}
                </option>
              ))}
            </select>

            <select
              value={styleId}
              onChange={(e) => setStyleId(e.target.value)}
              aria-label="미술 사조 필터"
              className="w-full px-3 py-2.5 text-xs sm:text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413] cursor-pointer"
            >
              <option value="">전체 미술 사조</option>
              {filters.styles.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.nameKr || style.name}
                </option>
              ))}
            </select>

            <select
              value={museumId}
              onChange={(e) => setMuseumId(e.target.value)}
              aria-label="소장 미술관 필터"
              className="w-full px-3 py-2.5 text-xs sm:text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413] cursor-pointer"
            >
              <option value="">전체 소장 미술관</option>
              {filters.museums.map((museum) => (
                <option key={museum.id} value={museum.id}>
                  {museum.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Intuitive Circular Color Swatch Filter (color_family >= 20%) */}
        {filters.colorFamilies.length > 0 && (
          <div className="border-y border-[#E4DFD5] py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#5C5852] mr-1 whitespace-nowrap">
                색상 계열
              </span>
              <button
                type="button"
                onClick={() => setColorFamily('')}
                className={`px-3 py-1.5 text-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  colorFamily === ''
                    ? 'bg-[#141413] text-[#FBF9F5] border-[#141413]'
                    : 'bg-[#FFFFFF] text-[#5C5852] border-[#E4DFD5] hover:border-[#141413] hover:text-[#141413]'
                }`}
              >
                전체
              </button>
              {filters.colorFamilies.map((cf) => {
                const isSelected = colorFamily === cf.id;
                return (
                  <button
                    key={cf.id}
                    type="button"
                    onClick={() => setColorFamily(isSelected ? '' : cf.id)}
                    aria-pressed={isSelected}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#141413] text-[#FBF9F5] border-[#141413]'
                        : 'bg-[#FFFFFF] text-[#141413] border-[#E4DFD5] hover:border-[#141413]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                      style={{ backgroundColor: cf.swatchHex }}
                    />
                    <span>{cf.name}</span>
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-[#6B6861] shrink-0">
              선택 색상 점유율 합계 20% 이상
            </span>
          </div>
        )}

        {/* Row 3: Configurable Emotion Ratio Threshold */}
        {emotionId && (
          <div className="border border-[#E4DFD5] bg-[#F4F0E8] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <label
                htmlFor="emotion-threshold"
                className="text-xs font-medium text-[#141413] whitespace-nowrap"
              >
                감정 응답 비율 기준
              </label>
              <span className="font-mono-tabular text-xs font-semibold text-[#141413]">
                {emotionMinPercent}% 이상
              </span>
            </div>
            <div className="flex items-center gap-3 flex-1 max-w-md">
              <span className="font-mono-tabular text-[11px] text-[#6B6861]">5%</span>
              <input
                id="emotion-threshold"
                type="range"
                min={5}
                max={70}
                step={5}
                value={emotionMinPercent}
                onChange={(e) => setEmotionMinPercent(Number(e.target.value))}
                className="w-full accent-[#141413] cursor-pointer"
              />
              <span className="font-mono-tabular text-[11px] text-[#6B6861]">70%</span>
            </div>
          </div>
        )}

        {/* View Mode Toggle, Results Counter & Reset */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="작품 표시 모드"
              className="inline-flex border border-[#E4DFD5] bg-[#FFFFFF]"
            >
              <button
                type="button"
                aria-pressed={onlyVerified}
                onClick={() => setOnlyVerified(true)}
                className={`px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  onlyVerified
                    ? 'bg-[#141413] text-[#FBF9F5]'
                    : 'text-[#5C5852] hover:text-[#141413]'
                }`}
              >
                이미지 감상 모드
              </button>
              <button
                type="button"
                aria-pressed={!onlyVerified}
                onClick={() => setOnlyVerified(false)}
                className={`px-3.5 py-1.5 text-xs font-medium border-l border-[#E4DFD5] transition-colors whitespace-nowrap cursor-pointer ${
                  !onlyVerified
                    ? 'bg-[#141413] text-[#FBF9F5]'
                    : 'text-[#5C5852] hover:text-[#141413]'
                }`}
              >
                전체 작품 보기
              </button>
            </div>

            <p className="text-xs text-[#6B6861] tabular-nums">
              {loading
                ? '작품을 불러오는 중입니다...'
                : `검색 결과 ${total.toLocaleString('ko-KR')}점 · ${
                    onlyVerified
                      ? '이미지 이용 조건이 확인된 작품만 표시'
                      : '이용 조건 미확인 작품 포함 전체 아카이브'
                  }`}
            </p>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 text-xs text-[#141413] hover:underline underline-offset-4 self-start sm:self-auto cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>필터 초기화</span>
            </button>
          )}
        </div>
      </div>

      {/* Masonry Grid (Mobile 2 cols, Desktop 4-5 cols) */}
      {error ? (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm text-[#8C3B2B] mb-4">{error}</p>
          <button
            type="button"
            onClick={() => fetchArtworks(1, false)}
            className="px-4 py-2 text-xs font-medium border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-[#FBF9F5] transition-colors cursor-pointer"
          >
            다시 시도
          </button>
        </div>
      ) : loading ? (
        <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="break-inside-avoid mb-8">
              <div
                className="bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse"
                style={{ height: `${210 + (idx % 3) * 55}px` }}
              />
              <div className="mt-3 h-4 w-3/4 bg-[#EFEAE0]" />
              <div className="mt-2 h-3 w-1/2 bg-[#EFEAE0]" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] py-16 px-6 text-center">
          <p className="font-editorial text-2xl text-[#141413] mb-2">
            조건에 맞는 작품이 없습니다
          </p>
          <p className="text-sm text-[#6B6861] mb-6">
            {onlyVerified
              ? '검색어나 필터를 조정하거나 전체 작품 보기로 전환해 보세요.'
              : '검색어나 색상·감정 기준 비율·사조·미술관 필터를 조정해 보세요.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {onlyVerified && (
              <button
                type="button"
                onClick={() => setOnlyVerified(false)}
                className="px-5 py-2.5 text-xs font-medium border border-[#141413] text-[#141413] bg-[#FFFFFF] hover:bg-[#F4F0E8] transition-colors cursor-pointer"
              >
                전체 작품 보기
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-5 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors cursor-pointer"
              >
                필터 초기화
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
            {items.map((artwork) => (
              <ArtworkCard
                key={artwork.id}
                artwork={artwork}
                onSelect={onSelectArtwork}
                isLiked={likedIds.has(artwork.id)}
                isSaved={savedArtworkIds.has(artwork.id)}
                onToggleLike={onToggleLike}
                onOpenSaveModal={onOpenSaveModal}
              />
            ))}
          </div>

          {hasMore && (
            <div className="mt-12 pt-8 border-t border-[#E4DFD5] flex justify-center">
              <button
                type="button"
                onClick={() => fetchArtworks(page + 1, true)}
                disabled={loadingMore}
                className="px-8 py-3 text-xs font-medium border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-[#FBF9F5] transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loadingMore ? '불러오는 중...' : '작품 더 보기'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
