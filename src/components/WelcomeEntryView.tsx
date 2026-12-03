import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { ArchiveCounts } from '../types/artchive';

interface WelcomeEntryViewProps {
  counts: ArchiveCounts | null;
  onStartTasteTest: () => void;
  onExploreFirst: () => void;
}

export const WelcomeEntryView: React.FC<WelcomeEntryViewProps> = ({
  counts,
  onStartTasteTest,
  onExploreFirst,
}) => {
  return (
    <section className="max-w-[1120px] mx-auto px-4 sm:px-8 py-14 sm:py-24">
      <div className="border-y border-[#E4DFD5] py-12 sm:py-16">
        <p className="text-xs tracking-widest text-[#6B6861] mb-4">
          PERSONAL ART ARCHIVE · WELCOME
        </p>
        <h1 className="font-editorial text-4xl sm:text-5xl lg:text-[54px] font-semibold text-[#141413] tracking-tight leading-[1.15] max-w-3xl">
          작품을 고르는 시선으로
          <br />
          나만의 미술 취향을 발견하세요
        </h1>
        <p className="text-sm sm:text-base text-[#5C5852] mt-6 max-w-2xl leading-relaxed">
          미술 사조나 어려운 용어를 몰라도 괜찮습니다. 마음에 드는 작품 몇 점을 고르면 색감과
          감정, 시대적 취향을 분석하고 어울리는 소장품을 추천해 드립니다.
        </p>

        <div className="mt-10 flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
          <button
            type="button"
            onClick={onStartTasteTest}
            className="inline-flex items-center justify-center gap-2.5 px-7 py-3.5 text-sm font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413]"
          >
            <span>나의 미술 취향 찾기</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onExploreFirst}
            className="inline-flex items-center justify-center gap-2 px-7 py-3.5 text-sm font-medium border border-[#141413] text-[#141413] bg-[#FFFFFF] hover:bg-[#F4F0E8] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413]"
          >
            <span>작품 먼저 둘러보기</span>
          </button>
        </div>

        {counts && (
          <div className="mt-12 pt-6 border-t border-[#E4DFD5] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#6B6861] tabular-nums">
            <span>
              소장 작품 <strong className="text-[#141413] font-medium">{counts.artworks.toLocaleString('ko-KR')}</strong>점
            </span>
            <span aria-hidden="true">·</span>
            <span>
              작가 <strong className="text-[#141413] font-medium">{counts.artists.toLocaleString('ko-KR')}</strong>명
            </span>
            <span aria-hidden="true">·</span>
            <span>
              미술관 <strong className="text-[#141413] font-medium">{counts.museums.toLocaleString('ko-KR')}</strong>곳
            </span>
            <span aria-hidden="true">·</span>
            <span>
              미술 사조 <strong className="text-[#141413] font-medium">{counts.styles.toLocaleString('ko-KR')}</strong>개
            </span>
          </div>
        )}
      </div>
    </section>
  );
};
