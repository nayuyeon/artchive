import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { ArtworkSummary, UserTasteResponse } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';
import { ArtTasteTypeCard } from './ArtTasteTypeCard';

interface MyTasteViewProps {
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

function formatScorePct(score: number): string {
  const pct = Math.round(score * 10000) / 100;
  return `${pct.toFixed(2).replace(/\.00$/, '')}%`;
}

export const MyTasteView: React.FC<MyTasteViewProps> = ({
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
  const [data, setData] = useState<UserTasteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetch('/api/me/taste');
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || '취향 데이터를 불러오지 못했습니다.');
        }
        const json: UserTasteResponse = await res.json();
        if (!cancelled) {
          setData(json);
          hasLoadedRef.current = true;
        }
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
  }, [refreshKey]);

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

  const hasLikedWorks = data.likedArtworks.length > 0;

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Header */}
      <div className="border-b border-[#E4DFD5] pb-7 mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            MY TASTE · {data.user.mode === 'user' ? 'USER PREFERENCE VIEW' : 'SESSION PROFILE'}
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            나의 취향
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-2xl">
            <strong className="text-[#141413]">{data.user.displayName}</strong>님이 선택한 작품을
            바탕으로 집계된 색감·감정·사조 취향입니다. 작품의 하트 버튼을 누르거나 취소하면
            취향이 즉시 다시 계산됩니다.
          </p>
        </div>

        <div className="text-xs text-[#5C5852] tabular-nums shrink-0">
          <span>
            좋아요 작품 <strong className="text-[#141413]">{data.likedArtworks.length}</strong>점
          </span>
        </div>
      </div>

      {/* Persistence Banner */}
      <div
        className={`mb-10 border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs leading-relaxed ${
          data.savedToDb
            ? 'border-[#E4DFD5] bg-[#FFFFFF] text-[#141413]'
            : 'border-[#D4CEC2] bg-[#F4F0E8] text-[#141413]'
        }`}
      >
        <div>
          <p className="font-semibold mb-0.5">
            {data.savedToDb ? 'DB 개인 계정 저장 중' : '비인증 시연 세션 (DB 미저장)'}
          </p>
          <p className="text-[#5C5852]">{data.persistenceNotice}</p>
        </div>
        {!data.savedToDb && (
          <button
            type="button"
            onClick={onOpenAccountModal}
            className="px-4 py-2 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] whitespace-nowrap shrink-0 cursor-pointer"
          >
            개인 DB 계정으로 저장하기
          </button>
        )}
      </div>

      {!hasLikedWorks ? (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] py-16 px-6 text-center max-w-2xl mx-auto">
          <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413] mb-3">
            아직 취향 데이터가 비어 있습니다
          </h2>
          <p className="text-sm text-[#5C5852] leading-relaxed mb-8">
            취향 테스트에 참여하거나 작품 탐색에서 마음에 드는 작품에 하트를 눌러보세요. 선택한
            작품의 색감, 감정, 사조가 이곳에 시각화됩니다.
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
      ) : (
        <>
          {/* Art Taste Type Result Card (Above Liked Artworks) */}
          <ArtTasteTypeCard data={data} onSelectArtwork={onSelectArtwork} />

          {/* Liked Artworks List */}
          <div className="mb-14">
            <div className="mb-7 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div>
                <p className="text-xs tracking-widest text-[#6B6861] mb-1">LIKED WORKS</p>
                <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                  좋아요를 누른 작품 목록
                </h2>
              </div>
              <span className="text-xs text-[#6B6861] tabular-nums">
                총 {data.likedArtworks.length}점
              </span>
            </div>

            <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
              {data.likedArtworks.map((aw) => (
                <ArtworkCard
                  key={aw.id}
                  artwork={aw}
                  onSelect={onSelectArtwork}
                  isLiked={likedIds.has(aw.id)}
                  isSaved={savedArtworkIds.has(aw.id)}
                  onToggleLike={onToggleLike}
                  onOpenSaveModal={onOpenSaveModal}
                />
              ))}
            </div>
          </div>

          {/* 3 Preference Visualizations: Color, Emotion, Art Style */}
          <div className="pt-10 border-t border-[#E4DFD5]">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* 1. Color Preference */}
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
                <div>
                  <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">COLOR PREFERENCE</p>
                  <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-2">
                    색감 취향
                  </h2>
                  <p className="text-xs text-[#6B6861] mb-5 leading-relaxed">
                    좋아하는 작품들에서 추출된 주요 색상 계열이 차지하는 비율입니다.
                  </p>

                  {data.colorPreferences.length > 0 ? (
                    <>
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
                                    className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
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

              {/* 2. Emotion Preference */}
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
                <div>
                  <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">
                    EMOTION PREFERENCE
                  </p>
                  <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-2">
                    감정 취향
                  </h2>
                  <p className="text-xs text-[#6B6861] mb-5 leading-relaxed">
                    좋아한 작품들에 대해 다른 감상자들이 주로 느꼈던 정서 비율의 평균입니다.
                  </p>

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
                  감정 취향은 이용자가 좋아하는 작품에 대한 ArtEmis 감상자 응답을 바탕으로 추정한
                  값이며, 이용자의 성격이나 실제 심리 상태로 단정하지 않습니다.
                </p>
              </div>

              {/* 3. Art Style Preference */}
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
                <div>
                  <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">STYLE PREFERENCE</p>
                  <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-2">
                    미술 사조 취향
                  </h2>
                  <p className="text-xs text-[#6B6861] mb-5 leading-relaxed">
                    좋아하는 작품들이 속한 미술 사조와 화풍의 분포 비율입니다.
                  </p>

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
          </div>
        </>
      )}
    </section>
  );
};
