import React, { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, Heart, Bookmark, RotateCw } from 'lucide-react';
import type { ArtworkDetail, ArtworkSummary } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface ArtworkDetailViewProps {
  artworkId: string;
  likedIds: Set<string>;
  savedArtworkIds: Set<string>;
  onToggleLike: (artworkId: string) => void;
  onOpenSaveModal: (artwork: ArtworkSummary) => void;
  onBack: () => void;
  onSelectArtwork: (id: string) => void;
}

function toPercentValue(raw: number): number {
  return Math.round(raw * 1000) / 10;
}

function formatStatPercent(raw: number | null): { label: string; widthPct: number } {
  if (raw === null || !Number.isFinite(raw)) {
    return { label: '정보 없음', widthPct: 0 };
  }
  const pct = raw <= 1.0001 ? Math.round(raw * 1000) / 10 : Math.round(raw * 10) / 10;
  return {
    label: `${pct}%`,
    widthPct: Math.min(100, Math.max(0, pct)),
  };
}

export const ArtworkDetailView: React.FC<ArtworkDetailViewProps> = ({
  artworkId,
  likedIds,
  savedArtworkIds,
  onToggleLike,
  onOpenSaveModal,
  onBack,
  onSelectArtwork,
}) => {
  const [detail, setDetail] = useState<ArtworkDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setImgFailed(false);
    let cancelled = false;

    async function loadDetail() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/artworks/${encodeURIComponent(artworkId)}`);
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || '작품 상세 정보를 불러오지 못했습니다.');
        }
        const data: ArtworkDetail = await res.json();
        if (!cancelled) setDetail(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '작품 상세 조회 중 오류가 발생했습니다.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadDetail();
    return () => {
      cancelled = true;
    };
  }, [artworkId]);

  if (loading) {
    return (
      <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-10">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#5C5852] hover:text-[#141413] mb-8 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>탐색으로 돌아가기</span>
        </button>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-7 bg-[#F4F0E8] border border-[#E4DFD5] h-[460px] animate-pulse" />
          <div className="lg:col-span-5 space-y-4">
            <div className="h-8 w-3/4 bg-[#EFEAE0]" />
            <div className="h-5 w-1/2 bg-[#EFEAE0]" />
            <div className="h-40 w-full bg-[#EFEAE0] mt-6" />
          </div>
        </div>
      </section>
    );
  }

  if (error || !detail) {
    return (
      <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#5C5852] hover:text-[#141413] mb-8 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>탐색으로 돌아가기</span>
        </button>
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm text-[#8C3B2B] mb-4">{error || '작품을 찾을 수 없습니다.'}</p>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-xs font-medium border border-[#141413] text-[#141413] cursor-pointer"
          >
            목록으로 이동
          </button>
        </div>
      </section>
    );
  }

  const canShowImage = detail.rightsVerified && Boolean(detail.imageUrl) && !imgFailed;
  const hasColorAnalysis = detail.colors.length > 0 || detail.colorStats !== null;
  const satStat = formatStatPercent(detail.colorStats?.averageSaturation ?? null);
  const lightStat = formatStatPercent(detail.colorStats?.averageLightness ?? null);
  const isLiked = likedIds.has(detail.id);
  const isSaved = savedArtworkIds.has(detail.id);

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      <div className="mb-8">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#5C5852] hover:text-[#141413] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>탐색으로 돌아가기</span>
        </button>
      </div>

      {/* Main Accession Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
        {/* Left: Artwork Image (Original Aspect Ratio) or Rights Notice */}
        <div className="lg:col-span-7">
          {canShowImage && detail.imageUrl ? (
            <figure>
              <div className="bg-[#F4F0E8] border border-[#E4DFD5] p-3 sm:p-5">
                <img
                  src={detail.imageUrl}
                  alt={`${detail.title} (${detail.artistName})`}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-auto max-h-[78vh] object-contain mx-auto block"
                />
              </div>
              <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B6861]">
                <span>
                  {detail.title} · {detail.artistName}
                  {detail.requiresAttribution && detail.imageLicense
                    ? ` · ${detail.imageLicense}`
                    : ''}
                </span>
                {detail.sourceUrl && (
                  <a
                    href={detail.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#141413] underline underline-offset-4 hover:text-[#1E3A5F]"
                  >
                    <span>
                      {detail.requiresAttribution
                        ? '공식 미술관 출처 페이지'
                        : '공식 미술관 작품 페이지'}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </figcaption>
            </figure>
          ) : (
            <div className="bg-[#F4F0E8] border border-[#E4DFD5] p-8 sm:p-12 flex flex-col justify-between min-h-[360px]">
              <div>
                <p className="text-xs tracking-widest text-[#6B6861] mb-3">
                  {imgFailed ? 'IMAGE LOAD FAILURE' : 'IMAGE RIGHTS VERIFICATION'}
                </p>
                <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-[#141413] mb-3">
                  {imgFailed
                    ? '외부 이미지를 불러오지 못했습니다'
                    : detail.imageStatus === 'missing_attribution'
                      ? 'CC BY-SA 4.0 표시 조건이 충족되지 않았습니다'
                      : detail.imageStatus === 'missing_url'
                        ? '등록된 이미지 주소가 없습니다'
                        : '이미지 이용 조건이 확인되지 않았습니다'}
                </h2>
                <p className="text-sm text-[#5C5852] leading-relaxed max-w-lg">
                  {imgFailed
                    ? `허용 라이선스(${detail.imageLicense || '확인됨'})가 확인된 작품이지만 외부 미술관 이미지 서버 응답 오류로 이미지를 표시하지 못했습니다. 다시 시도하거나 공식 미술관 작품 페이지에서 직접 확인해 주세요.`
                    : detail.imageStatus === 'missing_attribution'
                      ? 'CC BY-SA 4.0 작품은 저작자 표시와 실제 출처 링크가 모두 확인된 경우에만 이미지를 표시합니다.'
                      : detail.imageStatus === 'missing_url'
                        ? '허용 라이선스가 확인된 작품이나 데이터베이스에 이미지 URL이 등록되어 있지 않습니다.'
                        : `ARTCHIVE는 허용 라이선스(Public Domain, CC0, 출처 확인된 CC BY-SA 4.0)가 검증된 작품 이미지만 표시합니다. 현재 라이선스 상태(${detail.imageLicense || '미확인'})에 따라 원본 이미지는 소장 미술관의 공식 작품 페이지에서 직접 확인하실 수 있습니다.`}
                </p>
              </div>

              <div className="pt-8 mt-8 border-t border-[#E4DFD5] flex flex-wrap items-center gap-3">
                {imgFailed && (
                  <button
                    type="button"
                    onClick={() => setImgFailed(false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#141413] bg-[#FFFFFF] text-[#141413] text-xs font-medium hover:bg-[#FBF9F5] transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>이미지 다시 불러오기</span>
                  </button>
                )}
                {detail.sourceUrl ? (
                  <a
                    href={detail.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#141413] text-[#FBF9F5] text-xs font-medium hover:bg-[#2A2927] transition-colors"
                  >
                    <span>공식 미술관 작품 페이지에서 보기</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <p className="text-xs text-[#8A847B]">
                    등록된 공식 작품 페이지 링크가 없습니다.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Curatorial Ledger */}
        <div className="lg:col-span-5 space-y-8">
          <div className="border-b border-[#E4DFD5] pb-6">
            <p className="text-xs tracking-widest text-[#6B6861] mb-2">
              {detail.styleNameKr || detail.styleName || 'ARCHIVAL WORK'}
            </p>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] leading-tight">
              {detail.title}
            </h1>
            <p className="text-base font-medium text-[#2A2927] mt-2">{detail.artistName}</p>
            {detail.artistMeta && (
              <p className="text-xs text-[#6B6861] mt-1 tabular-nums">{detail.artistMeta}</p>
            )}
          </div>

          {/* Interactive Like & Save to Collection Controls */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onToggleLike(detail.id)}
              aria-pressed={isLiked}
              className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 border text-xs font-medium transition-colors cursor-pointer ${
                isLiked
                  ? 'border-[#141413] bg-[#141413] text-[#FBF9F5]'
                  : 'border-[#141413] bg-[#FFFFFF] text-[#141413] hover:bg-[#F4F0E8]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
              <span>{isLiked ? '좋아요 완료' : '좋아요'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenSaveModal(detail)}
              aria-pressed={isSaved}
              className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 border text-xs font-medium transition-colors cursor-pointer ${
                isSaved
                  ? 'border-[#141413] bg-[#141413] text-[#FBF9F5]'
                  : 'border-[#141413] bg-[#FFFFFF] text-[#141413] hover:bg-[#F4F0E8]'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
              <span>{isSaved ? '컬렉션에 저장됨' : '컬렉션 저장'}</span>
            </button>
          </div>

          {/* Accession Metadata */}
          <div>
            <h2 className="text-xs tracking-widest text-[#6B6861] mb-3">작품 기본 정보</h2>
            <dl className="divide-y divide-[#E4DFD5] border-y border-[#E4DFD5] text-sm">
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#6B6861] shrink-0">제작연도</dt>
                <dd className="text-[#141413] text-right tabular-nums">
                  {detail.yearDisplay || '정보 없음'}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#6B6861] shrink-0">소장 미술관</dt>
                <dd className="text-[#141413] text-right">
                  {detail.museumName || '정보 없음'}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#6B6861] shrink-0">미술 사조</dt>
                <dd className="text-[#141413] text-right">
                  {detail.styleNameKr || detail.styleName || '정보 없음'}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#6B6861] shrink-0">이미지 이용 조건</dt>
                <dd className="text-[#141413] text-right">
                  {detail.imageLicense || '미확인'}
                </dd>
              </div>
              {detail.isOnView !== null && (
                <div className="py-3 flex justify-between gap-4">
                  <dt className="text-[#6B6861] shrink-0">현재 전시 여부</dt>
                  <dd className="text-[#141413] text-right">
                    {detail.isOnView
                      ? `전시 중${detail.gallery ? ` (${detail.gallery})` : ''}`
                      : '미전시'}
                  </dd>
                </div>
              )}
              {detail.sourceUrl && (
                <div className="py-3 flex justify-between gap-4">
                  <dt className="text-[#6B6861] shrink-0">공식 작품 페이지</dt>
                  <dd className="text-right">
                    <a
                      href={detail.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#141413] underline underline-offset-4 hover:text-[#1E3A5F]"
                    >
                      <span>미술관 페이지 열기</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {/* 5 Color Palette & Saturation/Lightness Graphs */}
          <div>
            <h2 className="text-xs tracking-widest text-[#6B6861] mb-3">
              색감 분석 (주요 5색 · 평균 채도 및 명도)
            </h2>
            {hasColorAnalysis ? (
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-4 space-y-5">
                {detail.colors.length > 0 ? (
                  <>
                    {/* Stacked Ratio Graph */}
                    <div>
                      <div className="flex h-4 w-full overflow-hidden border border-[#E4DFD5]">
                        {detail.colors.slice(0, 5).map((color, idx) => (
                          <div
                            key={`stack-${color.hex}-${idx}`}
                            style={{
                              backgroundColor: color.hex,
                              flexGrow: color.ratio > 0 ? color.ratio : 0.2,
                            }}
                            title={`${color.hex} (${toPercentValue(color.ratio)}%)`}
                          />
                        ))}
                      </div>
                    </div>

                    {/* 5 Swatch Cards with HEX & Individual Ratio */}
                    <div className="grid grid-cols-5 gap-2">
                      {detail.colors.slice(0, 5).map((color, idx) => (
                        <div key={`${color.hex}-${idx}`} className="border border-[#E4DFD5]">
                          <div
                            className="h-12 w-full"
                            style={{ backgroundColor: color.hex }}
                            aria-label={`색상 ${color.hex}`}
                          />
                          <div className="p-1.5 bg-[#FBF9F5]">
                            <p className="font-mono-tabular text-[10px] text-[#141413] truncate">
                              {color.hex}
                            </p>
                            <p className="font-mono-tabular text-[10px] text-[#6B6861] mt-0.5">
                              {toPercentValue(color.ratio)}%
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[#6B6861]">주요 색상 팔레트 분석 정보 없음</p>
                )}

                {/* Average Saturation & Lightness Meter Graphs */}
                {detail.colorStats && (
                  <div className="pt-4 border-t border-[#E4DFD5] space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#5C5852]">평균 채도</span>
                        <span className="font-mono-tabular text-[#141413]">{satStat.label}</span>
                      </div>
                      <div className="h-1.5 w-full bg-[#F4F0E8] overflow-hidden">
                        <div
                          className="h-full bg-[#141413]"
                          style={{ width: `${satStat.widthPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#5C5852]">평균 명도</span>
                        <span className="font-mono-tabular text-[#141413]">{lightStat.label}</span>
                      </div>
                      <div className="h-1.5 w-full bg-[#F4F0E8] overflow-hidden">
                        <div
                          className="h-full bg-[#6B6861]"
                          style={{ width: `${lightStat.widthPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-4 text-xs text-[#6B6861]">
                정보 없음
              </div>
            )}
          </div>

          {/* 9 Emotions Response Ratio Graph */}
          <div>
            <h2 className="text-xs tracking-widest text-[#6B6861] mb-3">
              감정별 응답 비율 (9개 감정)
            </h2>
            {detail.emotions.length > 0 ? (
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-4 space-y-2.5">
                {detail.emotions.map((emo) => {
                  const pct = toPercentValue(emo.ratio);
                  return (
                    <div key={`${emo.emotionId}-${emo.name}`} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#141413] font-medium">
                          {emo.nameKr}
                          {emo.name && emo.name !== emo.nameKr ? (
                            <span className="text-[#8A847B] font-normal ml-1.5">{emo.name}</span>
                          ) : null}
                        </span>
                        <span className="font-mono-tabular text-[#5C5852]">{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-[#F4F0E8] overflow-hidden">
                        <div
                          className="h-full bg-[#141413]"
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-4 text-xs text-[#6B6861]">
                정보 없음
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Similar Artworks / Emotion-Only Exploration */}
      <div className="mt-16 pt-10 border-t border-[#E4DFD5]">
        {detail.similarityMode === 'combined' ? (
          <>
            <div className="mb-7">
              <p className="text-xs tracking-widest text-[#6B6861] mb-1.5">SIMILAR WORKS</p>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                유사 작품 추천
              </h2>
              <p className="text-xs text-[#6B6861] mt-1">
                색감 유사도(50%) · 감정 유사도(30%) · 미술 사조 일치(20%) 종합 점수 기준 상위 {detail.similarArtworks.length}점
              </p>
            </div>
            <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
              {detail.similarArtworks.map((sim) => (
                <ArtworkCard
                  key={sim.id}
                  artwork={sim}
                  onSelect={onSelectArtwork}
                  isLiked={likedIds.has(sim.id)}
                  isSaved={savedArtworkIds.has(sim.id)}
                  onToggleLike={onToggleLike}
                  onOpenSaveModal={onOpenSaveModal}
                />
              ))}
            </div>
          </>
        ) : detail.similarityMode === 'emotion_only' ? (
          <>
            <div className="mb-7">
              <p className="text-xs tracking-widest text-[#6B6861] mb-1.5">EMOTION EXPLORATION</p>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                감정 기반 탐색
              </h2>
              <p className="text-xs text-[#6B6861] mt-1">
                기준 작품의 색감 분석 정보가 없어 종합 유사도 점수를 산출하지 않고, 감정 응답 분포가 유사한 작품을 별도로 제공합니다.
              </p>
            </div>
            <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
              {detail.similarArtworks.map((sim) => (
                <ArtworkCard
                  key={sim.id}
                  artwork={sim}
                  onSelect={onSelectArtwork}
                  isLiked={likedIds.has(sim.id)}
                  isSaved={savedArtworkIds.has(sim.id)}
                  onToggleLike={onToggleLike}
                  onOpenSaveModal={onOpenSaveModal}
                />
              ))}
            </div>
          </>
        ) : (
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-8 text-center text-xs text-[#6B6861]">
            유사 작품을 계산할 수 있는 분석 정보가 없습니다.
          </div>
        )}
      </div>
    </section>
  );
};
