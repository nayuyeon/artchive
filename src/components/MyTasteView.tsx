import React, { useEffect, useState } from 'react';
import type { UserTasteResponse } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface MyTasteViewProps {
  userId: number;
  onSelectArtwork: (id: string) => void;
}

function formatScorePct(score: number): string {
  const pct = Math.round(score * 10000) / 100;
  return `${pct.toFixed(2).replace(/\.00$/, '')}%`;
}

export const MyTasteView: React.FC<MyTasteViewProps> = ({ userId, onSelectArtwork }) => {
  const [data, setData] = useState<UserTasteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/users/${userId}/taste`);
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || '취향 데이터를 불러오지 못했습니다.');
        }
        const json: UserTasteResponse = await res.json();
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '취향 데이터 조회 오류');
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
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-64 bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-12">
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm text-[#8C3B2B]">{error || '데이터를 불러올 수 없습니다.'}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Header */}
      <div className="border-b border-[#E4DFD5] pb-7 mb-10 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            MY TASTE · USER PREFERENCE VIEW
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            나의 취향
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-2xl">
            시연용 프로필 <strong className="text-[#141413]">{data.user.username}</strong>님이
            좋아요를 누른 작품을 바탕으로 <code className="font-mono-tabular text-xs">user_preference</code> VIEW에서 집계된 색감·감정·사조 프로필입니다.
          </p>
        </div>

        <div className="text-xs text-[#5C5852] tabular-nums">
          <span>
            선택 프로필 <strong className="text-[#141413]">{data.user.username}</strong>
          </span>
          <span aria-hidden="true" className="mx-2">·</span>
          <span>
            좋아요 작품 <strong className="text-[#141413]">{data.likedArtworks.length}</strong>점
          </span>
        </div>
      </div>

      {/* 3 Preference Visualizations: Color, Emotion, Art Style */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-14">
        {/* 1. Color Preference */}
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
          <div>
            <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">COLOR PREFERENCE</p>
            <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-4">
              색감 취향
            </h2>

            {data.colorPreferences.length > 0 ? (
              <>
                {/* Stacked Color Palette */}
                <div
                  className="flex h-6 w-full overflow-hidden border border-[#E4DFD5] mb-6"
                  aria-label="선호 색감 팔레트 비율"
                >
                  {data.colorPreferences.map((cp) => (
                    <div
                      key={cp.value}
                      style={{
                        backgroundColor: cp.swatchHex || '#7A766F',
                        flexGrow: cp.score > 0 ? cp.score : 0.01,
                      }}
                      title={`${cp.label} ${formatScorePct(cp.score)}`}
                    />
                  ))}
                </div>

                <div className="space-y-4">
                  {data.colorPreferences.map((cp) => {
                    const widthPct = Math.min(100, Math.max(0, cp.score * 100));
                    return (
                      <div key={cp.value} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3.5 h-3.5 border border-black/15 shrink-0"
                              style={{ backgroundColor: cp.swatchHex || '#7A766F' }}
                            />
                            <span className="font-medium text-[#141413]">{cp.label}</span>
                          </div>
                          <span className="font-mono-tabular font-semibold text-[#141413]">
                            {formatScorePct(cp.score)}
                          </span>
                        </div>
                        <div className="h-2 w-full bg-[#F4F0E8] overflow-hidden">
                          <div
                            className="h-full"
                            style={{
                              width: `${widthPct}%`,
                              backgroundColor: cp.swatchHex || '#141413',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="text-xs text-[#6B6861]">집계된 색감 취향 데이터가 없습니다.</p>
            )}
          </div>

          <p className="text-[11px] text-[#6B6861] pt-5 mt-6 border-t border-[#E4DFD5]">
            선호 작품의 색상 계열 점유율을 합산한 실제 비율입니다.
          </p>
        </div>

        {/* 2. Emotion Preference (Horizontal Bar Graph + ArtEmis Disclosure) */}
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
          <div>
            <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">EMOTION PREFERENCE</p>
            <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-4">
              감정 취향
            </h2>

            {data.emotionPreferences.length > 0 ? (
              <div className="space-y-3">
                {data.emotionPreferences.map((ep) => {
                  const widthPct = Math.min(100, Math.max(0, ep.score * 100));
                  return (
                    <div key={ep.value} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#141413]">
                          {ep.label}
                          {ep.subLabel && ep.subLabel !== ep.label ? (
                            <span className="text-[#8A847B] font-normal ml-1.5">
                              {ep.subLabel}
                            </span>
                          ) : null}
                        </span>
                        <span className="font-mono-tabular text-[#141413]">
                          {formatScorePct(ep.score)}
                        </span>
                      </div>
                      <div className="h-2 w-full bg-[#F4F0E8] overflow-hidden">
                        <div
                          className="h-full bg-[#141413]"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#6B6861]">집계된 감정 취향 데이터가 없습니다.</p>
            )}
          </div>

          <p className="text-[11px] text-[#5C5852] leading-relaxed pt-5 mt-6 border-t border-[#E4DFD5]">
            감정 취향은 이용자가 좋아하는 작품에 대한 ArtEmis 감상자 응답을 바탕으로 추정한 값입니다.
          </p>
        </div>

        {/* 3. Art Style Preference (Ratio Graph) */}
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
          <div>
            <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">STYLE PREFERENCE</p>
            <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-4">
              미술 사조 취향
            </h2>

            {data.stylePreferences.length > 0 ? (
              <div className="space-y-3.5">
                {data.stylePreferences.map((sp) => {
                  const widthPct = Math.min(100, Math.max(0, sp.score * 100));
                  return (
                    <div key={sp.value} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-[#141413] truncate">{sp.label}</span>
                        <span className="font-mono-tabular text-[#141413] shrink-0">
                          {formatScorePct(sp.score)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-[#F4F0E8] overflow-hidden">
                        <div
                          className="h-full bg-[#1E3A5F]"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#6B6861]">집계된 미술 사조 취향 데이터가 없습니다.</p>
            )}
          </div>

          <p className="text-[11px] text-[#6B6861] pt-5 mt-6 border-t border-[#E4DFD5]">
            선호 작품이 속한 미술 사조 비중입니다.
          </p>
        </div>
      </div>

      {/* Liked Artworks List */}
      <div className="pt-10 border-t border-[#E4DFD5]">
        <div className="mb-7 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <p className="text-xs tracking-widest text-[#6B6861] mb-1">USER FEEDBACK</p>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
              좋아요를 누른 작품 목록
            </h2>
          </div>
          <span className="text-xs text-[#6B6861] tabular-nums">
            총 {data.likedArtworks.length}점
          </span>
        </div>

        {data.likedArtworks.length > 0 ? (
          <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-6">
            {data.likedArtworks.map((aw) => (
              <ArtworkCard key={aw.id} artwork={aw} onSelect={onSelectArtwork} />
            ))}
          </div>
        ) : (
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center text-xs text-[#6B6861]">
            좋아요를 누른 작품이 없습니다.
          </div>
        )}
      </div>
    </section>
  );
};
