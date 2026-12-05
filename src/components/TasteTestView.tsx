import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, RotateCcw } from 'lucide-react';
import type {
  ArtworkSummary,
  TasteTestResultResponse,
  TasteTestStartResponse,
  TasteTestStep,
} from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';
import { pickTopPreference, resolveEmotionArchetype } from '../utils/artTasteType';

interface TasteTestViewProps {
  likedIds: Set<string>;
  savedArtworkIds: Set<string>;
  onToggleLike: (artworkId: string) => void;
  onOpenSaveModal: (artwork: ArtworkSummary) => void;
  onOpenAccountModal: () => void;
  onBackToExplore: () => void;
  onSelectArtwork: (id: string) => void;
  onGoToMyTaste: () => void;
  onGoToForYou: () => void;
  onTestCompleted: () => Promise<void>;
}

function formatScorePct(score: number): string {
  const pct = Math.round(score * 10000) / 100;
  return `${pct.toFixed(2).replace(/\.00$/, '')}%`;
}

export const TasteTestView: React.FC<TasteTestViewProps> = ({
  likedIds,
  savedArtworkIds,
  onToggleLike,
  onOpenSaveModal,
  onOpenAccountModal,
  onBackToExplore,
  onSelectArtwork,
  onGoToMyTaste,
  onGoToForYou,
  onTestCompleted,
}) => {
  const [sessionToken, setSessionToken] = useState<string>('');
  const [steps, setSteps] = useState<TasteTestStep[]>([]);
  const [minSelections, setMinSelections] = useState<number>(3);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<TasteTestResultResponse | null>(null);

  const lastShownIdsRef = useRef<string[]>([]);

  const loadQuestions = useCallback(async (excludePrev = false) => {
    setLoading(true);
    setError(null);
    setSubmitError(null);
    setResult(null);
    setSelectedIds([]);
    setCurrentStepIndex(0);

    try {
      const params = new URLSearchParams();
      params.set('seed', String(Date.now() % 1000000000));
      if (excludePrev && lastShownIdsRef.current.length > 0) {
        params.set('exclude', lastShownIdsRef.current.join(','));
      }

      const res = await fetch(`/api/taste-test/questions?${params.toString()}`);
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || '취향 테스트 작품을 불러오지 못했습니다.');
      }
      const data: TasteTestStartResponse = await res.json();
      setSessionToken(data.sessionToken);
      setSteps(data.steps);
      setMinSelections(data.minSelections || 3);
      lastShownIdsRef.current = data.steps.flatMap((st) => st.artworks.map((a) => a.id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : '취향 테스트를 시작하는 중 오류가 발생했습니다.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQuestions(false);
  }, [loadQuestions]);

  const toggleArtworkSelection = (artworkId: string) => {
    setSubmitError(null);
    setSelectedIds((prev) =>
      prev.includes(artworkId)
        ? prev.filter((id) => id !== artworkId)
        : [...prev, artworkId]
    );
  };

  const handleSubmitTest = async () => {
    if (selectedIds.length < minSelections) {
      setSubmitError(`취향 분석을 위해 최소 ${minSelections}개 이상의 작품을 선택해 주세요.`);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/taste-test/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ artworkIds: selectedIds }),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || '취향 결과를 계산하는 중 오류가 발생했습니다.');
      }

      const data: TasteTestResultResponse = await res.json();
      setResult(data);
      await onTestCompleted();
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '취향 결과 제출에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextOrSkip = () => {
    if (currentStepIndex < steps.length - 1) {
      setCurrentStepIndex((prev) => prev + 1);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const handlePrevStep = () => {
    if (currentStepIndex > 0) {
      setSubmitError(null);
      setCurrentStepIndex((prev) => prev - 1);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  if (loading) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="border-b border-[#E4DFD5] pb-7 mb-8">
          <div className="h-4 w-48 bg-[#EFEAE0] mb-3" />
          <div className="h-9 w-72 bg-[#EFEAE0]" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-72 bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  if (error || steps.length === 0) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-12">
        <button
          type="button"
          onClick={onBackToExplore}
          className="inline-flex items-center gap-2 text-xs text-[#5C5852] hover:text-[#141413] mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>작품 탐색으로 돌아가기</span>
        </button>
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm text-[#8C3B2B] mb-5">
            {error || '테스트 작품을 불러올 수 없습니다.'}
          </p>
          <button
            type="button"
            onClick={() => loadQuestions(false)}
            className="px-5 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors cursor-pointer"
          >
            다시 시도
          </button>
        </div>
      </section>
    );
  }

  // ============================================================================
  // Result Screen
  // ============================================================================
  if (result) {
    const topEmotion = pickTopPreference(result.emotionPreferences);
    const archetype = resolveEmotionArchetype(topEmotion);

    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToExplore}
            className="inline-flex items-center gap-2 text-xs text-[#5C5852] hover:text-[#141413] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>작품 탐색으로 돌아가기</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => loadQuestions(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#E4DFD5] text-[#141413] bg-[#FFFFFF] hover:border-[#141413] transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>다시 테스트하기</span>
            </button>
            <button
              type="button"
              onClick={onGoToMyTaste}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#141413] text-[#141413] bg-[#FFFFFF] hover:bg-[#F4F0E8] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>나의 취향 페이지</span>
            </button>
            <button
              type="button"
              onClick={onGoToForYou}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>맞춤 추천 더 보기</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Result Header */}
        <div className="border-b border-[#E4DFD5] pb-7 mb-8">
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            TASTE DISCOVERY RESULT · {result.selectedArtworks.length} SELECTED WORKS
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            나의 미술 취향 리포트
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-2xl">
            직접 고르신 {result.selectedArtworks.length}점의 작품이 가진 색감, 감정, 화풍 데이터를
            집계해 나만의 감상 기준을 정리했습니다.
          </p>
        </div>

        {/* Art Taste Type Result Highlight (Reusing exact same archetype logic as MyTasteView) */}
        <article
          aria-label="나의 미술 취향 유형"
          className="mb-8 border border-[#E4DFD5] border-t-2 border-t-[#1F3D31] bg-[#FFFFFF] p-6 sm:p-8 lg:p-10"
        >
          <p className="text-xs font-semibold tracking-[0.14em] text-[#1F3D31] mb-2.5">
            당신의 미술 취향은
          </p>
          {archetype ? (
            <>
              <h2 className="font-editorial text-2xl sm:text-3xl lg:text-[36px] font-semibold text-[#141413] leading-snug tracking-tight">
                {archetype.title}
              </h2>
              <div className="w-10 h-[2px] bg-[#1F3D31] my-5" aria-hidden="true" />
              <p className="text-sm sm:text-[15px] text-[#5C5852] leading-[1.85] max-w-3xl">
                {archetype.description}
              </p>
            </>
          ) : (
            <>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413] leading-snug tracking-tight">
                취향 유형을 분류할 수 없습니다
              </h2>
              <div className="w-10 h-[2px] bg-[#1F3D31] my-5" aria-hidden="true" />
              <p className="text-sm text-[#5C5852] leading-[1.8] max-w-3xl">
                현재 집계된 감정 선호도에서 지정된 대표 감정 유형과 일치하는 항목이 확인되지
                않았습니다. 아래의 색감·감정·사조 세부 지표에서 감상 경향을 확인하실 수 있습니다.
              </p>
            </>
          )}
        </article>

        {/* DB Save vs Session-Only Distinction Banner */}
        <div
          className={`mb-10 border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs leading-relaxed ${
            result.savedToDb
              ? 'border-[#141413] bg-[#FFFFFF] text-[#141413]'
              : 'border-[#D4CEC2] bg-[#F4F0E8] text-[#141413]'
          }`}
        >
          <div>
            <p className="font-semibold mb-1">
              {result.savedToDb
                ? '데이터베이스(TiDB) 저장 완료'
                : '비인증 시연 세션 결과 (DB 미저장)'}
            </p>
            <p className="text-[#5C5852]">{result.saveNotice}</p>
          </div>
          {!result.savedToDb && (
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="px-4 py-2 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] whitespace-nowrap shrink-0 cursor-pointer"
            >
              개인 DB 계정으로 저장하기
            </button>
          )}
        </div>

        {/* 3 Taste Visualizations: Color, Emotion, Art Style */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-14">
          {/* 1. Color Preference */}
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
            <div>
              <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">COLOR PREFERENCE</p>
              <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-2">
                색감 취향
              </h2>
              <p className="text-xs text-[#6B6861] mb-5 leading-relaxed">
                선택한 작품들에서 추출된 주요 색상 계열이 차지하는 비중입니다. 가장 비율이 높은
                색감일수록 평소 시선이 자주 머무는 색조입니다.
              </p>

              {result.colorPreferences.length > 0 ? (
                <>
                  <div
                    className="flex h-6 w-full overflow-hidden border border-[#E4DFD5] mb-6"
                    aria-label="선호 색감 팔레트 비율"
                  >
                    {result.colorPreferences.map((cp) => (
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
                    {result.colorPreferences.map((cp) => {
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
                <p className="text-xs text-[#6B6861]">집계된 색감 데이터가 없습니다.</p>
              )}
            </div>
          </div>

          {/* 2. Emotion Preference */}
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
            <div>
              <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">EMOTION PREFERENCE</p>
              <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-2">
                감정 취향
              </h2>
              <p className="text-xs text-[#6B6861] mb-5 leading-relaxed">
                다른 감상자들이 이 작품들을 보며 주로 느꼈던 정서 비율의 평균입니다. 어떤 분위기의
                그림에 끌리는지 보여줍니다.
              </p>

              {result.emotionPreferences.length > 0 ? (
                <div className="space-y-3">
                  {result.emotionPreferences.map((ep) => {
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
                          <div className="h-full bg-[#141413]" style={{ width: `${widthPct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#6B6861]">집계된 감정 데이터가 없습니다.</p>
              )}
            </div>

            <p className="text-[11px] text-[#5C5852] leading-relaxed pt-5 mt-6 border-t border-[#E4DFD5]">
              이 감정 비율은 이용자가 선택한 작품에 대한 ArtEmis 감상자 응답을 바탕으로 추정한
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
                마음에 든 작품들이 어느 시대와 표현 방식(인상주의, 사실주의 등)에 속해 있는지
                비율로 정리했습니다.
              </p>

              {result.stylePreferences.length > 0 ? (
                <div className="space-y-3.5">
                  {result.stylePreferences.map((sp) => {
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
                          <div className="h-full bg-[#1E3A5F]" style={{ width: `${widthPct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#6B6861]">집계된 미술 사조 데이터가 없습니다.</p>
              )}
            </div>

            <p className="text-[11px] text-[#6B6861] pt-5 mt-6 border-t border-[#E4DFD5]">
              미술 사조를 잘 몰라도 앞으로 취향에 맞는 작품을 찾는 길잡이로 활용할 수 있습니다.
            </p>
          </div>
        </div>

        {/* Selected Artworks Collection */}
        <div className="pt-10 border-t border-[#E4DFD5] mb-14">
          <div className="mb-7 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <div>
              <p className="text-xs tracking-widest text-[#6B6861] mb-1">SELECTED WORKS</p>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                직접 선택한 작품 목록
              </h2>
            </div>
            <span className="text-xs text-[#6B6861] tabular-nums">
              총 {result.selectedArtworks.length}점
            </span>
          </div>

          <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
            {result.selectedArtworks.map((aw) => (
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

        {/* TOP 10 Personalized Recommendations */}
        <div className="pt-10 border-t border-[#E4DFD5]">
          <div className="mb-7 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div>
              <p className="text-xs tracking-widest text-[#6B6861] mb-1">
                PERSONALIZED RECOMMENDATIONS · TOP 10
              </p>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                개인 맞춤 추천 작품 TOP 10
              </h2>
              <p className="text-xs text-[#5C5852] mt-1.5">
                선택하신 작품을 제외하고, 색감(50%)·감정(30%)·사조(20%) 취향 점수가 가장 잘 맞는
                작품 10점을 추천합니다.
              </p>
            </div>
            <span className="text-xs text-[#5C5852] font-mono-tabular shrink-0">
              추천 공식: 색감 50% · 감정 30% · 사조 20%
            </span>
          </div>

          {result.recommendations.length > 0 ? (
            <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
              {result.recommendations.map((item) => (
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
            <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 text-center text-xs text-[#6B6861]">
              추천할 작품을 찾지 못했습니다.
            </div>
          )}
        </div>
      </section>
    );
  }

  // ============================================================================
  // 5-Step Interactive Selection View
  // ============================================================================
  const currentStep = steps[currentStepIndex];
  const isFirstStep = currentStepIndex === 0;
  const isLastStep = currentStepIndex === steps.length - 1;
  const progressPct = ((currentStepIndex + 1) / steps.length) * 100;
  const selectedCountOnCurrentStep = currentStep.artworks.filter((aw) =>
    selectedIds.includes(aw.id)
  ).length;
  const meetsMinimum = selectedIds.length >= minSelections;

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Top Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToExplore}
          className="inline-flex items-center gap-2 text-xs text-[#5C5852] hover:text-[#141413] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>작품 탐색으로 돌아가기</span>
        </button>

        <div className="flex items-center gap-4 text-xs text-[#5C5852] tabular-nums">
          <span>
            진행 <strong className="text-[#141413]">{currentStep.stepNumber}</strong> /{' '}
            {steps.length} 단계
          </span>
          <span aria-hidden="true">·</span>
          <span>
            전체 선택{' '}
            <strong className={meetsMinimum ? 'text-[#141413]' : 'text-[#8C3B2B]'}>
              {selectedIds.length}
            </strong>
            개 (최소 {minSelections}개)
          </span>
        </div>
      </div>

      {/* Progress Indicator */}
      <div className="w-full h-1 bg-[#E4DFD5] mb-8 overflow-hidden" aria-hidden="true">
        <div
          className="h-full bg-[#141413] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Step Prompt Header */}
      <div className="border-b border-[#E4DFD5] pb-6 mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            STEP 0{currentStep.stepNumber} OF 0{steps.length} · VISUAL TASTE DISCOVERY
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            {currentStep.promptTitle}
          </h1>
          <p className="text-sm text-[#5C5852] mt-2">
            {currentStep.promptSubtitle} (복수 선택 또는 건너뛰기 가능)
          </p>
        </div>

        <p className="text-xs text-[#6B6861] tabular-nums shrink-0">
          현재 단계에서 <strong className="text-[#141413]">{selectedCountOnCurrentStep}</strong>점
          선택됨
        </p>
      </div>

      {/* 4 Artworks Grid (Original Aspect Ratio, No Emotion/Color Analysis Exposed) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 items-start mb-10">
        {currentStep.artworks.map((art) => {
          const isSelected = selectedIds.includes(art.id);
          return (
            <button
              key={art.id}
              type="button"
              onClick={() => toggleArtworkSelection(art.id)}
              aria-pressed={isSelected}
              className={`group text-left w-full bg-[#FFFFFF] border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413] ${
                isSelected
                  ? 'border-[#141413] ring-1 ring-[#141413]'
                  : 'border-[#E4DFD5] hover:border-[#141413]'
              }`}
            >
              <div className="relative bg-[#F4F0E8] overflow-hidden">
                <img
                  src={art.imageUrl}
                  alt={`${art.title} — ${art.artistName}`}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-auto block transition-opacity duration-200 group-hover:opacity-95"
                />

                <div
                  className={`absolute top-2.5 right-2.5 w-7 h-7 border flex items-center justify-center transition-colors ${
                    isSelected
                      ? 'bg-[#141413] border-[#141413] text-[#FBF9F5]'
                      : 'bg-[#FBF9F5]/90 border-[#141413]/40 text-transparent group-hover:border-[#141413]'
                  }`}
                  aria-hidden="true"
                >
                  <Check className="w-4 h-4 stroke-[2.25]" />
                </div>
              </div>

              <div className="p-3 sm:p-4 border-t border-[#E4DFD5]/80">
                <h2 className="font-editorial text-sm sm:text-[16px] leading-snug font-medium text-[#141413]">
                  {art.title}
                </h2>
                <p className="text-xs text-[#5C5852] mt-1">
                  {art.artistName}
                  {art.yearDisplay ? ` · ${art.yearDisplay}` : ''}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {submitError && (
        <div className="mb-6 border border-[#8C3B2B] bg-[#FFF8F5] px-4 py-3 text-xs text-[#8C3B2B]">
          {submitError}
        </div>
      )}

      {/* Navigation Footer */}
      <div className="border-t border-[#E4DFD5] pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handlePrevStep}
            disabled={isFirstStep || submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium border border-[#E4DFD5] bg-[#FFFFFF] text-[#141413] hover:border-[#141413] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>이전 단계</span>
          </button>

          {!isLastStep && (
            <button
              type="button"
              onClick={handleNextOrSkip}
              disabled={submitting}
              className="px-4 py-2.5 text-xs text-[#5C5852] hover:text-[#141413] transition-colors cursor-pointer"
            >
              건너뛰기
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {!isLastStep ? (
            <button
              type="button"
              onClick={handleNextOrSkip}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors cursor-pointer"
            >
              <span>다음 단계</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmitTest}
              disabled={!meetsMinimum || submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <span>{submitting ? '취향을 분석하는 중...' : '취향 결과 보기'}</span>
              {!submitting && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
