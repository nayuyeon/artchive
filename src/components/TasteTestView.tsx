import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, RotateCcw } from 'lucide-react';
import type {
  DemoUser,
  TasteTestResultResponse,
  TasteTestStartResponse,
  TasteTestStep,
} from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface TasteTestViewProps {
  onBackToExplore: () => void;
  onSelectArtwork: (id: string) => void;
  onGoToMyTaste: (demoUser: DemoUser | null) => void;
}

function formatScorePct(score: number): string {
  const pct = Math.round(score * 10000) / 100;
  return `${pct.toFixed(2).replace(/\.00$/, '')}%`;
}

export const TasteTestView: React.FC<TasteTestViewProps> = ({
  onBackToExplore,
  onSelectArtwork,
  onGoToMyTaste,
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

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSubmitError(null);
    setResult(null);
    setSelectedIds([]);
    setCurrentStepIndex(0);

    try {
      const res = await fetch('/api/taste-test/questions');
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || '취향 테스트 작품을 불러오지 못했습니다.');
      }
      const data: TasteTestStartResponse = await res.json();
      setSessionToken(data.sessionToken);
      setSteps(data.steps);
      setMinSelections(data.minSelections || 3);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : '취향 테스트를 시작하는 중 오류가 발생했습니다.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQuestions();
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
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : '취향 결과 제출에 실패했습니다.'
      );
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

  // Loading state
  if (loading) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="border-b border-[#E4DFD5] pb-7 mb-8">
          <div className="h-4 w-48 bg-[#EFEAE0] mb-3" />
          <div className="h-9 w-72 bg-[#EFEAE0]" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-80 bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  // Error state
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
            onClick={loadQuestions}
            className="px-5 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors cursor-pointer"
          >
            다시 시도
          </button>
        </div>
      </section>
    );
  }

  // ============================================================================
  // Result View
  // ============================================================================
  if (result) {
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

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={loadQuestions}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#141413] text-[#141413] bg-[#FFFFFF] hover:bg-[#F4F0E8] transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>다시 테스트하기</span>
            </button>
            <button
              type="button"
              onClick={() => onGoToMyTaste(result.demoUser)}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>나의 취향 페이지로 이동</span>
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
            직접 선택한 {result.selectedArtworks.length}점의 작품을 바탕으로 실제 색감 점유율,
            감정 분포, 미술 사조 비중을 집계하고 맞춤 추천 작품을 찾았습니다.
          </p>
        </div>

        {/* Persistence Notice */}
        <div
          className={`mb-10 border px-4 py-3 text-xs leading-relaxed ${
            result.savedToDb
              ? 'border-[#141413] bg-[#FFFFFF] text-[#141413]'
              : 'border-[#8C3B2B] bg-[#FFF8F5] text-[#8C3B2B]'
          }`}
        >
          {result.saveNotice}
        </div>

        {/* 3 Taste Analysis Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-14">
          {/* 1. Color Preference */}
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
            <div>
              <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">COLOR PREFERENCE</p>
              <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-4">
                색감 취향
              </h2>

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
                <p className="text-xs text-[#6B6861]">집계된 색감 데이터가 없습니다.</p>
              )}
            </div>

            <p className="text-[11px] text-[#6B6861] pt-5 mt-6 border-t border-[#E4DFD5]">
              선택한 작품들의 <code className="font-mono-tabular">artwork_color</code> 계열 점유율을
              합산한 비율입니다.
            </p>
          </div>

          {/* 2. Emotion Preference */}
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
            <div>
              <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">EMOTION PREFERENCE</p>
              <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-4">
                감정 취향
              </h2>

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
              감정 취향은 선택한 작품에 대한 ArtEmis 감상자 응답 비율을 바탕으로 추정한 값이며,
              개인의 심리 상태나 성격을 진단하는 도구가 아닙니다.
            </p>
          </div>

          {/* 3. Art Style Preference */}
          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 flex flex-col justify-between">
            <div>
              <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">STYLE PREFERENCE</p>
              <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-4">
                미술 사조 취향
              </h2>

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
              선택한 작품들이 속한 <code className="font-mono-tabular">art_style</code> 분포
              비중입니다.
            </p>
          </div>
        </div>

        {/* Selected Artworks Collection */}
        <div className="pt-10 border-t border-[#E4DFD5] mb-14">
          <div className="mb-7 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <div>
              <p className="text-xs tracking-widest text-[#6B6861] mb-1">SELECTED WORKS</p>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                내가 선택한 작품 모음
              </h2>
            </div>
            <span className="text-xs text-[#6B6861] tabular-nums">
              총 {result.selectedArtworks.length}점
            </span>
          </div>

          <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-6">
            {result.selectedArtworks.map((aw) => (
              <ArtworkCard key={aw.id} artwork={aw} onSelect={onSelectArtwork} />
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
                취향 기반 맞춤 추천 작품 TOP 10
              </h2>
              <p className="text-xs text-[#5C5852] mt-1.5">
                선택하지 않은 전체 DB 작품 가운데 색감 유사도(50%)·감정 유사도(30%)·미술 사조
                선호도(20%) 합산 점수 상위 10점입니다.
              </p>
            </div>
            <span className="text-xs text-[#5C5852] font-mono-tabular shrink-0">
              추천 공식: 색감 50% · 감정 30% · 사조 20%
            </span>
          </div>

          {result.recommendations.length > 0 ? (
            <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-6">
              {result.recommendations.map((item) => (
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 items-start mb-10">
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
                  loading="lazy"
                  className="w-full h-auto block transition-opacity duration-200 group-hover:opacity-95"
                />

                {/* Minimalist Selection Corner Marker */}
                <div
                  className={`absolute top-3 right-3 w-7 h-7 border flex items-center justify-center transition-colors ${
                    isSelected
                      ? 'bg-[#141413] border-[#141413] text-[#FBF9F5]'
                      : 'bg-[#FBF9F5]/90 border-[#141413]/40 text-transparent group-hover:border-[#141413]'
                  }`}
                  aria-hidden="true"
                >
                  <Check className="w-4 h-4 stroke-[2.25]" />
                </div>
              </div>

              <div className="p-4 border-t border-[#E4DFD5]/80">
                <h2 className="font-editorial text-[16px] leading-snug font-medium text-[#141413]">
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
          {!meetsMinimum && (
            <span className="text-xs text-[#6B6861]">
              결과를 보려면 {minSelections - selectedIds.length}개 더 선택해 주세요.
            </span>
          )}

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
