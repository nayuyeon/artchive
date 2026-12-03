import React, { useCallback, useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import type {
  PublicCollectionSort,
  PublicCollectionSummary,
  PublicCollectionsResponse,
} from '../types/artchive';

interface CollectionsExploreViewProps {
  refreshKey: string;
  onSelectCollection: (collectionId: string) => void;
  onOpenAccountModal: () => void;
}

export const CollectionsExploreView: React.FC<CollectionsExploreViewProps> = ({
  refreshKey,
  onSelectCollection,
  onOpenAccountModal,
}) => {
  const [sort, setSort] = useState<PublicCollectionSort | undefined>(undefined);
  const [data, setData] = useState<PublicCollectionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [likingId, setLikingId] = useState<string | null>(null);

  const loadCollections = useCallback(async (requestedSort?: PublicCollectionSort) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (requestedSort) {
        params.set('sort', requestedSort);
      }
      const query = params.toString();
      const res = await fetch(`/api/collections/public${query ? `?${query}` : ''}`);
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || '공개 컬렉션을 불러오지 못했습니다.');
      }
      const json: PublicCollectionsResponse = await res.json();
      setData(json);
      setSort(json.sort);
    } catch (err) {
      setError(err instanceof Error ? err.message : '컬렉션 탐색 조회 오류');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCollections(sort);
    // Re-fetch when caller auth/taste/collection state refreshes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const handleChangeSort = (nextSort: PublicCollectionSort) => {
    if (nextSort === sort && data) return;
    setActionError(null);
    loadCollections(nextSort);
  };

  const handleToggleCollectionLike = async (
    e: React.MouseEvent,
    col: PublicCollectionSummary
  ) => {
    e.stopPropagation();
    setActionError(null);

    if (!data?.isAuthenticated) {
      onOpenAccountModal();
      return;
    }
    if (col.isOwner) {
      return;
    }

    setLikingId(col.id);
    try {
      const res = await fetch(`/api/collections/${encodeURIComponent(col.id)}/like`, {
        method: col.isLikedByMe ? 'DELETE' : 'PUT',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '컬렉션 좋아요 처리에 실패했습니다.');
      }
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((item) =>
            item.id === col.id
              ? {
                  ...item,
                  isLikedByMe: Boolean(payload.isLikedByMe),
                  likeCount: Number(payload.likeCount ?? item.likeCount),
                }
              : item
          ),
        };
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '컬렉션 좋아요 오류');
    } finally {
      setLikingId(null);
    }
  };

  const activeSort = data?.sort ?? sort ?? 'popular';

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Editorial Header */}
      <div className="border-b border-[#E4DFD5] pb-7 mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            PUBLIC COLLECTIONS · COMMUNITY
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            다른 사람의 시선
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-2xl">
            누군가의 취향을 통해 새로운 작품을 발견해 보세요.
          </p>
        </div>

        {/* Sort Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0" role="group" aria-label="컬렉션 정렬 기준">
          {data?.canSortBySimilarity && (
            <button
              type="button"
              onClick={() => handleChangeSort('similar')}
              className={`px-3.5 py-2 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                activeSort === 'similar'
                  ? 'bg-[#141413] text-[#FBF9F5] border-[#141413]'
                  : 'bg-[#FFFFFF] text-[#5C5852] border-[#E4DFD5] hover:border-[#141413] hover:text-[#141413]'
              }`}
            >
              나와 취향이 비슷한 컬렉션
            </button>
          )}
          <button
            type="button"
            onClick={() => handleChangeSort('popular')}
            className={`px-3.5 py-2 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
              activeSort === 'popular'
                ? 'bg-[#141413] text-[#FBF9F5] border-[#141413]'
                : 'bg-[#FFFFFF] text-[#5C5852] border-[#E4DFD5] hover:border-[#141413] hover:text-[#141413]'
            }`}
          >
            인기 컬렉션
          </button>
          <button
            type="button"
            onClick={() => handleChangeSort('latest')}
            className={`px-3.5 py-2 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
              activeSort === 'latest'
                ? 'bg-[#141413] text-[#FBF9F5] border-[#141413]'
                : 'bg-[#FFFFFF] text-[#5C5852] border-[#E4DFD5] hover:border-[#141413] hover:text-[#141413]'
            }`}
          >
            최신 컬렉션
          </button>
        </div>
      </div>

      {/* Subtle Guidance Banner for Similarity */}
      {data && !data.isAuthenticated && (
        <div className="mb-8 border border-[#D4CEC2] bg-[#F4F0E8] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#141413]">
          <span>
            개인 DB 계정으로 로그인하면 공개 컬렉션 소유자와의 취향 유사도 비교와 컬렉션 좋아요 기능을 이용할 수 있습니다.
          </span>
          <button
            type="button"
            onClick={onOpenAccountModal}
            className="text-xs font-medium text-[#141413] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            개인 DB 계정 로그인
          </button>
        </div>
      )}

      {data && data.isAuthenticated && !data.callerHasTasteData && (
        <div className="mb-8 border border-[#E4DFD5] bg-[#FFFFFF] px-5 py-3.5 text-xs text-[#5C5852]">
          아직 누적된 취향 분석 데이터가 부족하여 취향 유사도 정렬이 비활성화되어 있습니다. 작품에 좋아요를 남기거나 취향 테스트를 완료하면 나와 취향이 비슷한 컬렉션을 확인할 수 있습니다.
        </div>
      )}

      {actionError && (
        <div className="mb-6 border border-[#8C3B2B] bg-[#FFF8F5] px-4 py-3 text-xs text-[#8C3B2B]">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-80 bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse" />
          ))}
        </div>
      ) : error || !data ? (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm text-[#8C3B2B]">{error || '공개 컬렉션을 불러올 수 없습니다.'}</p>
        </div>
      ) : data.items.length === 0 ? (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] py-16 px-6 text-center max-w-xl mx-auto">
          <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-2">
            아직 공개된 컬렉션이 없습니다
          </h2>
          <p className="text-sm text-[#5C5852] leading-relaxed">
            나의 아카이브에서 컬렉션을 공개로 설정하면 다른 이용자들과 큐레이션을 나눌 수 있습니다.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {data.items.map((col) => {
            const covers = col.coverImages.slice(0, 4);
            const isToggling = likingId === col.id;

            return (
              <article
                key={col.id}
                onClick={() => onSelectCollection(col.id)}
                className="group border border-[#E4DFD5] hover:border-[#141413] bg-[#FFFFFF] flex flex-col justify-between transition-colors cursor-pointer"
              >
                <div>
                  {/* Cover Mosaic (Up to 4 verified artwork images) */}
                  <div className="h-48 bg-[#F4F0E8] border-b border-[#E4DFD5] overflow-hidden">
                    {covers.length === 0 ? (
                      <div className="h-full w-full flex items-center justify-center text-xs text-[#8A847B]">
                        공개 작품 이미지 없음
                      </div>
                    ) : covers.length === 1 ? (
                      <img
                        src={covers[0]}
                        alt={col.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="grid grid-cols-2 grid-rows-2 h-full w-full gap-px bg-[#E4DFD5]">
                        {Array.from({ length: 4 }).map((_, i) =>
                          covers[i] ? (
                            <img
                              key={`${col.id}-cover-${i}`}
                              src={covers[i]}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover bg-[#F4F0E8]"
                            />
                          ) : (
                            <div key={`${col.id}-empty-${i}`} className="bg-[#F4F0E8]" />
                          )
                        )}
                      </div>
                    )}
                  </div>

                  {/* Collection Metadata */}
                  <div className="p-5 pb-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-editorial text-xl font-semibold text-[#141413] leading-snug line-clamp-1">
                        {col.name}
                      </h2>
                      {!col.isOwner ? (
                        <button
                          type="button"
                          disabled={isToggling}
                          onClick={(e) => handleToggleCollectionLike(e, col)}
                          aria-label={
                            col.isLikedByMe
                              ? `${col.name} 좋아요 취소`
                              : `${col.name} 좋아요`
                          }
                          className={`inline-flex items-center gap-1 text-xs shrink-0 pt-0.5 transition-colors cursor-pointer disabled:opacity-50 ${
                            col.isLikedByMe
                              ? 'text-[#8C3B2B] font-medium'
                              : 'text-[#6B6861] hover:text-[#141413]'
                          }`}
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${
                              col.isLikedByMe ? 'fill-[#8C3B2B] text-[#8C3B2B]' : ''
                            }`}
                          />
                          <span className="font-mono-tabular">{col.likeCount}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-[#6B6861] shrink-0 pt-0.5">
                          <Heart className="w-3.5 h-3.5" />
                          <span className="font-mono-tabular">{col.likeCount}</span>
                        </span>
                      )}
                    </div>

                    {col.description && (
                      <p className="text-xs text-[#5C5852] mt-1.5 line-clamp-2 leading-relaxed">
                        {col.description}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B6861]">
                      <span className="text-[#141413] font-medium">{col.ownerNickname}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">작품 {col.artworkCount}점</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">좋아요 {col.likeCount}</span>
                    </div>
                  </div>
                </div>

                {/* Logged-in User Taste Similarity Footer */}
                {data.isAuthenticated && (
                  <div className="px-5 py-3 border-t border-[#E4DFD5] bg-[#FBF9F5] text-xs">
                    {col.tasteSimilarityStatus === 'computed' && col.tasteSimilarity ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[#141413]">
                          <span className="text-[#5C5852]">취향 유사도</span>
                          <span className="font-mono-tabular font-semibold">
                            {col.tasteSimilarity.total.toFixed(1)}%
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B6861] font-mono-tabular">
                          색감 {col.tasteSimilarity.color.toFixed(0)}% · 감정{' '}
                          {col.tasteSimilarity.emotion.toFixed(0)}% · 사조{' '}
                          {col.tasteSimilarity.style.toFixed(0)}%
                        </p>
                      </div>
                    ) : col.tasteSimilarityStatus === 'self' ? (
                      <span className="text-[#5C5852]">내가 공개한 컬렉션</span>
                    ) : (
                      <span className="text-[#8A847B]">취향 분석 정보 부족</span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
