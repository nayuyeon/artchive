import React, { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { UserTasteResponse } from '../types/artchive';
import { buildArtTasteProfile } from '../utils/artTasteType';

interface ArtTasteTypeCardProps {
  data: UserTasteResponse;
  onSelectArtwork: (id: string) => void;
}

function formatScorePct(score: number): string {
  const pct = Math.round(score * 10000) / 100;
  return `${pct.toFixed(2).replace(/\.00$/, '')}%`;
}

export const ArtTasteTypeCard: React.FC<ArtTasteTypeCardProps> = ({ data, onSelectArtwork }) => {
  const profile = buildArtTasteProfile(data);
  const rep = profile.representativeArtwork;
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [rep?.id, rep?.imageUrl]);

  const canShowImage = Boolean(rep && rep.rightsVerified && rep.imageUrl && !imageFailed);

  return (
    <article
      aria-label="미술 취향 유형 결과 카드"
      className="mb-14 border border-[#E4DFD5] border-t-2 border-t-[#1F3D31] bg-[#FFFFFF]"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Representative Verified Artwork Plate */}
        <div className="lg:col-span-5 xl:col-span-4 bg-[#F4F0E8]/60 border-b lg:border-b-0 lg:border-r border-[#E4DFD5] p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <p className="text-[11px] tracking-[0.18em] text-[#1F3D31] font-medium mb-4">
              REPRESENTATIVE WORK
            </p>

            {canShowImage && rep ? (
              <button
                type="button"
                onClick={() => onSelectArtwork(rep.id)}
                className="group block w-full text-left bg-[#FFFFFF] border border-[#E4DFD5] p-3 transition-colors hover:border-[#1F3D31] cursor-pointer"
              >
                <div className="bg-[#F4F0E8] overflow-hidden">
                  <img
                    src={rep.imageUrl!}
                    alt={`${rep.title} — ${rep.artistName}`}
                    referrerPolicy="no-referrer"
                    onError={() => setImageFailed(true)}
                    className="w-full max-h-[340px] object-contain mx-auto block transition-opacity duration-200 group-hover:opacity-95"
                  />
                </div>
              </button>
            ) : (
              <div className="bg-[#FBF9F5] border border-[#E4DFD5] aspect-[4/3] px-6 py-8 flex flex-col items-center justify-center text-center">
                <div className="w-10 h-10 border border-[#D4CEC2] bg-[#F4F0E8] flex items-center justify-center text-[#6B6861] mb-3">
                  <ImageOff className="w-4 h-4" />
                </div>
                <p className="font-editorial text-lg font-medium text-[#141413] mb-1">
                  {rep ? '작품 이미지를 불러올 수 없습니다' : '대표 작품 이미지 확인 중'}
                </p>
                <p className="text-xs text-[#6B6861] leading-relaxed max-w-xs">
                  {rep
                    ? '일시적인 이미지 연결 오류로 대체 화면을 표시하고 있습니다.'
                    : '좋아요를 누른 작품 중 이미지 이용 조건이 확인된 작품이 등록되면 이곳에 전시됩니다.'}
                </p>
              </div>
            )}
          </div>

          {rep ? (
            <div className="mt-4 pt-4 border-t border-[#E4DFD5]/80 space-y-1">
              <button
                type="button"
                onClick={() => onSelectArtwork(rep.id)}
                className="font-editorial text-lg font-semibold text-[#141413] hover:underline underline-offset-4 text-left cursor-pointer block"
              >
                {rep.title}
              </button>
              <p className="text-xs text-[#5C5852]">
                {rep.artistName}
                {rep.yearDisplay ? ` · ${rep.yearDisplay}` : ''}
                {rep.styleNameKr || rep.styleName
                  ? ` · ${rep.styleNameKr || rep.styleName}`
                  : ''}
              </p>
              {canShowImage && rep.requiresAttribution && rep.imageLicense && (
                <p className="text-[11px] text-[#6B6861] pt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span>{rep.imageLicense}</span>
                  <span aria-hidden="true">·</span>
                  <span>저작자 {rep.artistName}</span>
                  {rep.sourceUrl && (
                    <>
                      <span aria-hidden="true">·</span>
                      <a
                        href={rep.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-4 text-[#141413] hover:text-[#1F3D31]"
                      >
                        출처 보기
                      </a>
                    </>
                  )}
                </p>
              )}
            </div>
          ) : (
            <div className="mt-4 pt-4 border-t border-[#E4DFD5]/80">
              <p className="text-xs text-[#6B6861]">
                이미지 이용 조건이 확인된 좋아요 작품이 아직 없습니다.
              </p>
            </div>
          )}
        </div>

        {/* Right: Art Type Title, Editorial Description & Top Preference Ledger */}
        <div className="lg:col-span-7 xl:col-span-8 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-8 bg-[#FBF9F5]/45">
          <div>
            <p className="text-[11px] tracking-[0.22em] font-semibold text-[#1F3D31] mb-3">
              YOUR ART TYPE
            </p>

            {profile.archetype ? (
              <>
                <h2 className="font-editorial text-2xl sm:text-3xl lg:text-[36px] font-semibold text-[#141413] leading-snug tracking-tight">
                  {profile.archetype.title}
                </h2>
                <div className="w-10 h-[2px] bg-[#1F3D31] my-5" aria-hidden="true" />
                <p className="text-sm sm:text-[15px] text-[#5C5852] leading-[1.85] max-w-2xl">
                  {profile.archetype.description}
                </p>
              </>
            ) : (
              <>
                <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413] leading-snug tracking-tight">
                  취향 유형을 분류할 수 없습니다
                </h2>
                <div className="w-10 h-[2px] bg-[#1F3D31] my-5" aria-hidden="true" />
                <p className="text-sm text-[#5C5852] leading-[1.8] max-w-2xl">
                  현재 집계된 감정 선호도에서 지정된 대표 감정 유형과 일치하는 항목이 확인되지
                  않았습니다. 아래의 색감·감정·사조 세부 지표와 좋아요 작품 목록에서 감상 경향을
                  확인하실 수 있습니다.
                </p>
              </>
            )}
          </div>

          {/* Top 3 Preference Ledger: Color, Emotion, Art Style */}
          <div className="pt-6 border-t border-[#E4DFD5]">
            <p className="text-[11px] tracking-[0.16em] text-[#6B6861] mb-3.5">
              PRIMARY PREFERENCE SUMMARY
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Top Color */}
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] px-4 py-4">
                <p className="text-[11px] text-[#6B6861] mb-2">가장 선호하는 색감</p>
                {profile.topColor ? (
                  <>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: profile.topColor.swatchHex || '#7A766F' }}
                      />
                      <span className="text-sm font-semibold text-[#141413] truncate">
                        {profile.topColor.label}
                      </span>
                    </div>
                    <p className="font-mono-tabular text-xs font-semibold text-[#1F3D31] mt-1.5">
                      {formatScorePct(profile.topColor.score)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#8A847B] mt-1">분석 정보 없음</p>
                )}
              </div>

              {/* Top Emotion */}
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] px-4 py-4">
                <p className="text-[11px] text-[#6B6861] mb-2">가장 선호하는 감정</p>
                {profile.topEmotion ? (
                  <>
                    <p className="text-sm font-semibold text-[#141413] truncate">
                      {profile.topEmotion.label}
                      {profile.topEmotion.subLabel &&
                      profile.topEmotion.subLabel !== profile.topEmotion.label ? (
                        <span className="text-xs font-normal text-[#8A847B] ml-1.5">
                          {profile.topEmotion.subLabel}
                        </span>
                      ) : null}
                    </p>
                    <p className="font-mono-tabular text-xs font-semibold text-[#1F3D31] mt-1.5">
                      {formatScorePct(profile.topEmotion.score)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#8A847B] mt-1">분석 정보 없음</p>
                )}
              </div>

              {/* Top Art Style (Korean style name preserved) */}
              <div className="border border-[#E4DFD5] bg-[#FFFFFF] px-4 py-4">
                <p className="text-[11px] text-[#6B6861] mb-2">가장 선호하는 미술 사조</p>
                {profile.topStyle ? (
                  <>
                    <p className="text-sm font-semibold text-[#141413] truncate">
                      {profile.topStyle.label}
                    </p>
                    <p className="font-mono-tabular text-xs font-semibold text-[#1F3D31] mt-1.5">
                      {formatScorePct(profile.topStyle.score)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#8A847B] mt-1">분석 정보 없음</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};
