import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { ArtworkSummary, UserRecommendationsResponse } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface ForYouViewProps {
  refreshKey: string;
  likedIds: Set<string>;
  savedArtworkIds: Set<string>;
  onToggleLike: (artworkId: string) => void;
  onOpenSaveModal: (artwork: ArtworkSummary) => void;
  onOpenAccountModal: () => void;
  onSelectArtwork: (id: string) => void;
  onStartTasteTest: () => void;
  onGoToExplore: () => void;
}

export const ForYouView: React.FC<ForYouViewProps> = ({
  refreshKey,
  likedIds,
  savedArtworkIds,
  onToggleLike,
  onOpenSaveModal,
  onOpenAccountModal,
  onSelectArtwork,
  onStartTasteTest,
  onGoToExplore,
}) => {
  const [data, setData] = useState<UserRecommendationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/me/recommendations?limit=30');
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || '맞춤 추천 목록을 불러오지 못했습니다.');
        }
        const json: UserRecommendationsResponse = await res.json();
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '맞춤 추천 조회 오류');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (loading) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="border-b border-[#E4DFD5] pb-7 mb-8">
          <div className="h-4 w-48 bg-[#EFEAE0] mb-3" />
          <div className="h-9 w-64 bg-[#EFEAE0]" />
        </div>
        <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="break-inside-avoid mb-8">
              <div
                className="bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse"
                style={{ height: `${210 + (idx % 3) * 55}px` }}
              />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-12">
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm text-[#8C3B2B]">{error || '추천 데이터를 불러올 수 없습니다.'}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Header */}
      <div className="border-b border-[#E4DFD5] pb-7 mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            FOR YOU · SQL PREFERENCE MATCHING
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            개인 맞춤 추천
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-2xl">
            <strong className="text-[#141413]">{data.user.displayName}</strong>님의 취향과 작품의
            색감·감정·사조 데이터를 SQL로 매칭해 이미지 이용 조건이 확인된 작품을 우선 추천합니다. 이미 좋아요를 누른 작품은 제외됩니다.
          </p>
        </div>

        <div className="text-xs text-[#5C5852] tabular-nums shrink-0">
          <span>
            추천 공식 <strong className="text-[#141413]">색감 50% · 감정 30% · 사조 20%</strong>
          </span>
          <span aria-hidden="true" className="mx-2">·</span>
          <span>
            추천 작품 <strong className="text-[#141413]">{data.total}</strong>점
          </span>
        </div>
      </div>

      {/* Persistence Banner */}
      <div
        className={`mb-8 border px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
          data.savedToDb
            ? 'border-[#E4DFD5] bg-[#FFFFFF] text-[#5C5852]'
            : 'border-[#D4CEC2] bg-[#F4F0E8] text-[#141413]'
        }`}
      >
        <span>{data.persistenceNotice}</span>
        {!data.savedToDb && (
          <button
            type="button"
            onClick={onOpenAccountModal}
            className="text-xs font-medium text-[#141413] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            개인 DB 계정으로 저장하기
          </button>
        )}
      </div>

      {!data.hasPreferences ? (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] py-16 px-6 text-center max-w-2xl mx-auto">
          <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413] mb-3">
            맞춤 추천을 만들 취향 정보가 아직 없습니다
          </h2>
          <p className="text-sm text-[#5C5852] leading-relaxed mb-8">
            취향 테스트에서 마음에 드는 작품을 선택하거나 작품 탐색에서 하트를 누르면, 색감·감정·사조
            데이터를 바탕으로 어울리는 작품을 추천해 드립니다.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={onStartTasteTest}
              className="inline-flex items-center gap-2 px-6 py-3 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors cursor-pointer"
            >
              <span>나의 미술 취향 찾기</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onGoToExplore}
              className="px-6 py-3 text-xs font-medium border border-[#141413] text-[#141413] bg-[#FFFFFF] hover:bg-[#F4F0E8] transition-colors cursor-pointer"
            >
              작품 먼저 둘러보기
            </button>
          </div>
        </div>
      ) : data.items.length > 0 ? (
        <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
          {data.items.map((item) => (
            <ArtworkCard
              key={item.id}
              artwork={item}
              onSelect={onSelectArtwork}
              isLiked={likedIds.has(item.id)}
              isSaved={savedArtworkIds.has(item.id)}
              onToggleLike={onToggleLike}
              onOpenSaveModal={onOpenSaveModal}
              recommendationBreakdown={{
                total: item.recommendationScore,
                color: item.colorSimilarity,
                emotion: item.emotionSimilarity,
                style: item.stylePreference,
                reason: item.recommendationReason,
              }}
            />
          ))}
        </div>
      ) : (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-12 text-center text-sm text-[#6B6861]">
          추천 조건을 충족하는 작품이 없습니다.
        </div>
      )}
    </section>
  );
};
