import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { ArtworkSummary } from '../types/artchive';

interface ArtworkCardProps {
  artwork: ArtworkSummary;
  onSelect: (id: string) => void;
  recommendationBreakdown?: {
    total: number;
    color: number;
    emotion: number;
    style: number;
  };
}

function formatPercent(ratio: number): string {
  const pct = Math.round(ratio * 1000) / 10;
  return `${pct}%`;
}

export const ArtworkCard: React.FC<ArtworkCardProps> = ({
  artwork,
  onSelect,
  recommendationBreakdown,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const canShowImage = artwork.rightsVerified && Boolean(artwork.imageUrl) && !imgFailed;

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
        <div className="overflow-hidden bg-[#F4F0E8] border border-[#E4DFD5]">
          <img
            src={artwork.imageUrl}
            alt={`${artwork.title} (${artwork.artistName})`}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-auto block transition-transform duration-300 ease-out group-hover:scale-[1.015]"
          />
        </div>
      ) : (
        <div className="bg-[#F4F0E8] border border-[#E4DFD5] p-6 flex flex-col justify-between min-h-[210px]">
          <div>
            <p className="text-[11px] tracking-widest text-[#6B6861] mb-2">
              {imgFailed ? '이미지 로드 불가' : '이미지 이용 조건 미확인'}
            </p>
            <p className="font-editorial text-lg font-medium text-[#141413] leading-snug">
              {artwork.title}
            </p>
            <p className="text-xs text-[#5C5852] mt-1">{artwork.artistName}</p>
          </div>

          <div className="pt-5 mt-5 border-t border-[#E4DFD5]">
            <p className="text-xs text-[#6B6861] leading-relaxed mb-3">
              이용 조건이 확인된 작품 이미지만 표시합니다.
            </p>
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
      )}

      {/* Color Palette Strip (0..1 color_ratio weighted) */}
      <div className="mt-2.5">
        {artwork.colors.length > 0 ? (
          <div
            className="flex h-2 w-full overflow-hidden border border-[#E4DFD5]"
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
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] px-2.5 py-2 mb-1.5 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#141413]">추천 점수</span>
              <span className="font-mono-tabular font-semibold text-[#1E3A5F]">
                {recommendationBreakdown.total.toFixed(1)}점
              </span>
            </div>
            <p className="font-mono-tabular text-[10px] text-[#6B6861]">
              색감 {formatPercent(recommendationBreakdown.color)} · 감정{' '}
              {formatPercent(recommendationBreakdown.emotion)} · 사조{' '}
              {formatPercent(recommendationBreakdown.style)}
            </p>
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
          {(artwork.yearDisplay || artwork.museumName) && artwork.styleName && (
            <span aria-hidden="true">·</span>
          )}
          {artwork.styleName && <span>{artwork.styleName}</span>}
        </div>
        {artwork.topEmotion && (
          <p className="text-[11px] text-[#5C5852] tabular-nums pt-0.5">
            주요 감정 {artwork.topEmotion.nameKr} {formatPercent(artwork.topEmotion.ratio)}
          </p>
        )}
      </div>
    </article>
  );
};
