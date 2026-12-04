import React, { useEffect, useState } from 'react';
import { Bookmark, ExternalLink, Heart, RotateCw } from 'lucide-react';
import type { ArtworkSummary } from '../types/artchive';

interface ArtworkCardProps {
  artwork: ArtworkSummary;
  onSelect: (id: string) => void;
  isLiked?: boolean;
  isSaved?: boolean;
  onToggleLike?: (artworkId: string) => void;
  onOpenSaveModal?: (artwork: ArtworkSummary) => void;
  extraAction?: React.ReactNode;
  recommendationBreakdown?: {
    total: number;
    color: number;
    emotion: number;
    style: number;
    reason?: string;
  };
}

function formatPercent(ratio: number): string {
  const pct = Math.round(ratio * 1000) / 10;
  return `${pct}%`;
}

export const ArtworkCard: React.FC<ArtworkCardProps> = ({
  artwork,
  onSelect,
  isLiked = false,
  isSaved = false,
  onToggleLike,
  onOpenSaveModal,
  extraAction,
  recommendationBreakdown,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [artwork.imageUrl]);

  const canShowImage = artwork.rightsVerified && Boolean(artwork.imageUrl) && !imgFailed;
  const hasActions = Boolean(onToggleLike || onOpenSaveModal);
  const keepActionsVisible = isLiked || isSaved;

  return (
    <article
      onClick={() => onSelect(artwork.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(artwork.id);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`${artwork.title} — ${artwork.artistName} 상세 보기`}
      className="break-inside-avoid mb-8 group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#141413]"
    >
      {/* Visual Frame: Original Aspect Ratio Preserved */}
      {canShowImage && artwork.imageUrl ? (
        <div className="relative overflow-hidden bg-[#F4F0E8]">
          <img
            src={artwork.imageUrl}
            alt={`${artwork.title} (${artwork.artistName})`}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-auto block transition-transform duration-300 ease-out group-hover:scale-[1.015]"
          />

          {hasActions && (
            <div
              className={`absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 transition-opacity duration-150 ${
                keepActionsVisible
                  ? 'opacity-100'
                  : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
              }`}
            >
              {onToggleLike && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLike(artwork.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                    }
                  }}
                  aria-label={isLiked ? '좋아요 취소' : '작품 좋아요'}
                  aria-pressed={isLiked}
                  className={`w-9 h-9 flex items-center justify-center border transition-colors cursor-pointer ${
                    isLiked
                      ? 'bg-[#141413] border-[#141413] text-[#FBF9F5]'
                      : 'bg-[#FBF9F5]/92 border-[#D4CEC2] text-[#141413] hover:bg-[#FFFFFF] hover:border-[#141413]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                </button>
              )}

              {onOpenSaveModal && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenSaveModal(artwork);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                    }
                  }}
                  aria-label={isSaved ? '컬렉션에 저장됨' : '컬렉션에 저장'}
                  aria-pressed={isSaved}
                  className={`w-9 h-9 flex items-center justify-center border transition-colors cursor-pointer ${
                    isSaved
                      ? 'bg-[#141413] border-[#141413] text-[#FBF9F5]'
                      : 'bg-[#FBF9F5]/92 border-[#D4CEC2] text-[#141413] hover:bg-[#FFFFFF] hover:border-[#141413]'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="relative bg-[#F4F0E8] border border-[#E4DFD5] p-5 flex flex-col justify-between min-h-[210px]">
          {hasActions && (
            <div className="flex items-center justify-end gap-1.5 mb-3">
              {onToggleLike && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLike(artwork.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                    }
                  }}
                  aria-label={isLiked ? '좋아요 취소' : '작품 좋아요'}
                  aria-pressed={isLiked}
                  className={`w-9 h-9 flex items-center justify-center border transition-colors cursor-pointer ${
                    isLiked
                      ? 'bg-[#141413] border-[#141413] text-[#FBF9F5]'
                      : 'bg-[#FFFFFF] border-[#D4CEC2] text-[#141413] hover:border-[#141413]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                </button>
              )}
              {onOpenSaveModal && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenSaveModal(artwork);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                    }
                  }}
                  aria-label={isSaved ? '컬렉션에 저장됨' : '컬렉션에 저장'}
                  aria-pressed={isSaved}
                  className={`w-9 h-9 flex items-center justify-center border transition-colors cursor-pointer ${
                    isSaved
                      ? 'bg-[#141413] border-[#141413] text-[#FBF9F5]'
                      : 'bg-[#FFFFFF] border-[#D4CEC2] text-[#141413] hover:border-[#141413]'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                </button>
              )}
            </div>
          )}

          <div>
            <p className="text-[11px] tracking-widest text-[#6B6861] mb-2">
              {imgFailed
                ? '이미지 로드 실패'
                : artwork.imageStatus === 'missing_attribution'
                  ? 'CC BY-SA 4.0 조건 미충족'
                  : artwork.imageStatus === 'missing_url'
                    ? '이미지 URL 미등록'
                    : '이미지 이용 조건 미확인'}
            </p>
            <p className="font-editorial text-lg font-medium text-[#141413] leading-snug">
              {artwork.title}
            </p>
            <p className="text-xs text-[#5C5852] mt-1">{artwork.artistName}</p>
          </div>

          <div className="pt-4 mt-4 border-t border-[#E4DFD5] space-y-2">
            <p className="text-xs text-[#6B6861] leading-relaxed">
              {imgFailed
                ? `허용 라이선스(${artwork.imageLicense || '확인됨'}) 작품이지만 외부 이미지 서버 응답 오류로 불러오지 못했습니다.`
                : artwork.imageStatus === 'missing_attribution'
                  ? 'CC BY-SA 4.0 표기에 필요한 저작자 또는 공식 출처 링크가 부족해 표시하지 않습니다.'
                  : artwork.imageStatus === 'missing_url'
                    ? '허용 라이선스 작품이나 등록된 이미지 주소가 없습니다.'
                    : '허용 라이선스(Public Domain · CC0 등)가 확인된 작품 이미지만 표시합니다.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {imgFailed && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setImgFailed(false);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#141413] underline underline-offset-4 hover:text-[#1E3A5F] cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>다시 불러오기</span>
                </button>
              )}
              {artwork.sourceUrl ? (
                <a
                  href={artwork.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#141413] underline underline-offset-4 hover:text-[#1E3A5F]"
                >
                  <span>공식 작품 페이지</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-xs text-[#8A847B]">공식 페이지 링크 없음</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Color Palette Strip (0..1 color_ratio weighted) */}
      <div className="mt-2">
        {artwork.colors.length > 0 ? (
          <div
            className="flex h-1.5 w-full overflow-hidden"
            aria-label="추출된 컬러 팔레트"
          >
            {artwork.colors.slice(0, 5).map((color, idx) => (
              <div
                key={`${artwork.id}-color-${idx}`}
                style={{
                  backgroundColor: color.hex,
                  flexGrow: color.ratio > 0 ? color.ratio : 0.2,
                }}
                title={`${color.hex} (${formatPercent(color.ratio)})`}
              />
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-[#8A847B]">색감 분석 정보 없음</p>
        )}
      </div>

      {/* Editorial Caption — Original Title & Artist preserved */}
      <div className="mt-2.5 space-y-1">
        {recommendationBreakdown ? (
          <div className="border-l-2 border-[#141413] pl-2.5 py-0.5 mb-1.5 space-y-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-[#141413]">추천 적합도</span>
              <span className="font-mono-tabular font-semibold text-[#1E3A5F]">
                {recommendationBreakdown.total.toFixed(1)}점
              </span>
            </div>
            <p className="font-mono-tabular text-[10px] text-[#6B6861]">
              색감 {formatPercent(recommendationBreakdown.color)} · 감정{' '}
              {formatPercent(recommendationBreakdown.emotion)} · 사조{' '}
              {formatPercent(recommendationBreakdown.style)}
            </p>
            {recommendationBreakdown.reason && (
              <p className="text-[11px] text-[#5C5852] leading-snug pt-0.5">
                {recommendationBreakdown.reason}
              </p>
            )}
          </div>
        ) : typeof artwork.similarityScore === 'number' ? (
          <p className="font-mono-tabular text-[11px] font-medium text-[#1E3A5F]">
            종합 유사도 {artwork.similarityScore.toFixed(1)}점
          </p>
        ) : null}

        {typeof artwork.emotionOverlapScore === 'number' && (
          <p className="font-mono-tabular text-[11px] font-medium text-[#5C5852]">
            감정 일치도 {artwork.emotionOverlapScore.toFixed(1)}%
          </p>
        )}

        <h3 className="font-editorial text-[17px] font-semibold text-[#141413] leading-snug group-hover:underline underline-offset-4">
          {artwork.title}
        </h3>
        <p className="text-xs font-medium text-[#2A2927]">{artwork.artistName}</p>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#6B6861] tabular-nums">
          {artwork.yearDisplay && <span>{artwork.yearDisplay}</span>}
          {artwork.yearDisplay && artwork.museumName && <span aria-hidden="true">·</span>}
          {artwork.museumName && <span>{artwork.museumName}</span>}
          {(artwork.yearDisplay || artwork.museumName) &&
            (artwork.styleNameKr || artwork.styleName) && <span aria-hidden="true">·</span>}
          {(artwork.styleNameKr || artwork.styleName) && (
            <span>{artwork.styleNameKr || artwork.styleName}</span>
          )}
        </div>
        {artwork.topEmotion && (
          <p className="text-[11px] text-[#5C5852] tabular-nums pt-0.5">
            주요 감정 {artwork.topEmotion.nameKr} {formatPercent(artwork.topEmotion.ratio)}
          </p>
        )}

        {canShowImage && artwork.requiresAttribution && artwork.imageLicense && (
          <p className="text-[11px] text-[#5C5852] pt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>{artwork.imageLicense}</span>
            <span aria-hidden="true">·</span>
            <span>저작자 {artwork.artistName}</span>
            {artwork.sourceUrl && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={artwork.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="underline underline-offset-4 text-[#141413] hover:text-[#1E3A5F]"
                >
                  출처 보기
                </a>
              </>
            )}
          </p>
        )}

        {extraAction && (
          <div className="pt-2" onClick={(e) => e.stopPropagation()}>
            {extraAction}
          </div>
        )}
      </div>
    </article>
  );
};
