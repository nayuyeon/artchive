import React, { useEffect, useState } from 'react';
import type { UserRecommendationsResponse } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface ForYouViewProps {
  userId: number;
  onSelectArtwork: (id: string) => void;
}

export const ForYouView: React.FC<ForYouViewProps> = ({ userId, onSelectArtwork }) => {
  const [data, setData] = useState<UserRecommendationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/users/${userId}/recommendations?limit=30`);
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
  }, [userId]);

  if (loading) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="border-b border-[#E4DFD5] pb-7 mb-8">
          <div className="h-4 w-48 bg-[#EFEAE0] mb-3" />
          <div className="h-9 w-64 bg-[#EFEAE0]" />
        </div>
        <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-6">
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
            <strong className="text-[#141413]">{data.user.username}</strong>님의 취향 프로필(
            <code className="font-mono-tabular text-xs">user_preference</code>)과 작품의 색감·감정·사조 데이터를 SQL로 매칭했습니다. 이미 평가한 작품은 추천에서 제외됩니다.
          </p>
        </div>

        <div className="text-xs text-[#5C5852] tabular-nums">
          <span>
            추천 공식 <strong className="text-[#141413]">색감 50% · 감정 30% · 사조 20%</strong>
          </span>
          <span aria-hidden="true" className="mx-2">·</span>
          <span>
            추천 작품 <strong className="text-[#141413]">{data.total}</strong>점
          </span>
        </div>
      </div>

      {data.items.length > 0 ? (
        <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-6">
          {data.items.map((item) => (
            <ArtworkCard
              key={item.id}
              artwork={item}
              onSelect={onSelectArtwork}
              recommendationBreakdown={{
                total: item.recommendationScore,
                color: item.colorSimilarity,
                emotion: item.emotionSimilarity,
                style: item.stylePreference,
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
