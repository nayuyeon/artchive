import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Heart, Link2, Lock, Globe } from 'lucide-react';
import type { ArtworkSummary, PublicCollectionDetail } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface PublicCollectionDetailViewProps {
  collectionId: string;
  isAuthenticated: boolean;
  likedIds: Set<string>;
  savedArtworkIds: Set<string>;
  onToggleLike: (artworkId: string) => void;
  onOpenSaveModal: (artwork: ArtworkSummary) => void;
  onSelectArtwork: (id: string) => void;
  onBack: () => void;
  onOpenAccountModal: () => void;
  onCollectionLikeChanged: () => void;
}

export const PublicCollectionDetailView: React.FC<PublicCollectionDetailViewProps> = ({
  collectionId,
  isAuthenticated,
  likedIds,
  savedArtworkIds,
  onToggleLike,
  onOpenSaveModal,
  onSelectArtwork,
  onBack,
  onOpenAccountModal,
  onCollectionLikeChanged,
}) => {
  const [detail, setDetail] = useState<PublicCollectionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [togglingLike, setTogglingLike] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    setErrorStatus(null);
    try {
      const res = await fetch(`/api/collections/${encodeURIComponent(collectionId)}`);
      if (!res.ok) {
        setErrorStatus(res.status);
        const payload = await res.json().catch(() => ({}));
        throw new Error(
          payload.error ||
            (res.status === 403
              ? '비공개 컬렉션은 소유자만 열람할 수 있습니다.'
              : '컬렉션 상세 정보를 불러오지 못했습니다.')
        );
      }
      const json: PublicCollectionDetail = await res.json();
      setDetail(json);
    } catch (err) {
      setDetail(null);
      setError(err instanceof Error ? err.message : '컬렉션 조회 오류');
    } finally {
      setLoading(false);
    }
  }, [collectionId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail, isAuthenticated]);

  const handleToggleCollectionLike = async () => {
    if (!detail) return;
    setActionError(null);

    if (!isAuthenticated) {
      setActionError('컬렉션 좋아요는 개인 DB 계정으로 로그인한 뒤 이용할 수 있습니다.');
      onOpenAccountModal();
      return;
    }
    if (detail.isOwner) {
      return;
    }

    setTogglingLike(true);
    try {
      const res = await fetch(`/api/collections/${encodeURIComponent(detail.id)}/like`, {
        method: detail.isLikedByMe ? 'DELETE' : 'PUT',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '컬렉션 좋아요 처리에 실패했습니다.');
      }
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              isLikedByMe: Boolean(payload.isLikedByMe),
              likeCount: Number(payload.likeCount ?? prev.likeCount),
            }
          : prev
      );
      onCollectionLikeChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '컬렉션 좋아요 오류');
    } finally {
      setTogglingLike(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!detail) return;
    const shareUrl = `${window.location.origin}/?collection=${encodeURIComponent(detail.id)}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = shareUrl;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setActionError('링크 복사에 실패했습니다. 주소창의 URL을 복사해 주세요.');
    }
  };

  if (loading) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="h-5 w-44 bg-[#EFEAE0] mb-6" />
        <div className="border-b border-[#E4DFD5] pb-8 mb-8 space-y-3">
          <div className="h-9 w-80 bg-[#EFEAE0]" />
          <div className="h-4 w-64 bg-[#EFEAE0]" />
        </div>
        <div className="columns-2 md:columns-3 lg:columns-4 gap-6">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="mb-6 h-64 bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  if (error || !detail) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-10">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#5C5852] hover:text-[#141413] mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>컬렉션 탐색으로 돌아가기</span>
        </button>

        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-10 sm:p-12 max-w-xl mx-auto text-center space-y-4">
          {errorStatus === 403 && <Lock className="w-5 h-5 text-[#6B6861] mx-auto" />}
          <h1 className="font-editorial text-2xl font-semibold text-[#141413]">
            {errorStatus === 403
              ? '비공개 컬렉션입니다'
              : '컬렉션을 찾을 수 없습니다'}
          </h1>
          <p className="text-sm text-[#5C5852] leading-relaxed">
            {error || '요청하신 컬렉션을 열람할 수 없습니다.'}
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors cursor-pointer"
            >
              공개 컬렉션 보러 가기
            </button>
            {errorStatus === 403 && !isAuthenticated && (
              <button
                type="button"
                onClick={onOpenAccountModal}
                className="px-5 py-2.5 text-xs font-medium border border-[#141413] text-[#141413] hover:bg-[#F4F0E8] transition-colors cursor-pointer"
              >
                소유자 계정 로그인
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs font-medium text-[#5C5852] hover:text-[#141413] mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>컬렉션 탐색으로 돌아가기</span>
      </button>

      {/* Collection Header */}
      <div className="border-b border-[#E4DFD5] pb-8 mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-3 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs tracking-widest text-[#6B6861]">
            <span className="inline-flex items-center gap-1.5">
              {detail.isPublic ? (
                <>
                  <Globe className="w-3.5 h-3.5" />
                  <span>PUBLIC COLLECTION</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>PRIVATE COLLECTION (소유자 열람)</span>
                </>
              )}
            </span>
          </div>

          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            {detail.name}
          </h1>

          {detail.description && (
            <p className="text-sm text-[#5C5852] leading-relaxed">{detail.description}</p>
          )}

          <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#5C5852]">
            <span>
              큐레이터 <strong className="text-[#141413]">{detail.ownerNickname}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">저장 작품 {detail.artworkCount}점</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">좋아요 {detail.likeCount}</span>

            {isAuthenticated && !detail.isOwner && (
              <>
                <span aria-hidden="true">·</span>
                {detail.tasteSimilarityStatus === 'computed' && detail.tasteSimilarity ? (
                  <span className="text-[#141413] font-medium font-mono-tabular">
                    취향 유사도 {detail.tasteSimilarity.total.toFixed(1)}% (색감{' '}
                    {detail.tasteSimilarity.color.toFixed(0)}% · 감정{' '}
                    {detail.tasteSimilarity.emotion.toFixed(0)}% · 사조{' '}
                    {detail.tasteSimilarity.style.toFixed(0)}%)
                  </span>
                ) : (
                  <span className="text-[#8A847B]">취향 분석 정보 부족</span>
                )}
              </>
            )}
          </div>
        </div>

        {/* Actions: Collection Like & Copy Share Link */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {detail.isOwner ? (
            <span className="px-3.5 py-2.5 text-xs text-[#6B6861] border border-[#E4DFD5] bg-[#FFFFFF]">
              내 컬렉션은 좋아요할 수 없습니다
            </span>
          ) : (
            <button
              type="button"
              disabled={togglingLike}
              onClick={handleToggleCollectionLike}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                detail.isLikedByMe
                  ? 'border-[#8C3B2B] bg-[#8C3B2B] text-[#FBF9F5]'
                  : 'border-[#141413] bg-[#FFFFFF] text-[#141413] hover:bg-[#F4F0E8]'
              }`}
            >
              <Heart
                className={`w-3.5 h-3.5 ${detail.isLikedByMe ? 'fill-[#FBF9F5]' : ''}`}
              />
              <span>
                {detail.isLikedByMe ? '컬렉션 좋아요 취소' : '컬렉션 좋아요'}
              </span>
              <span className="font-mono-tabular">({detail.likeCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyShareLink}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border border-[#E4DFD5] hover:border-[#141413] bg-[#FFFFFF] text-[#141413] transition-colors cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#141413]" />
                <span>링크가 복사되었습니다</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5" />
                <span>공유 링크 복사</span>
              </>
            )}
          </button>
        </div>
      </div>

      {actionError && (
        <div className="mb-6 border border-[#8C3B2B] bg-[#FFF8F5] px-4 py-3 text-xs text-[#8C3B2B]">
          {actionError}
        </div>
      )}

      {/* Artworks Masonry Grid (Visitors can Heart & Bookmark artworks into their own collections) */}
      {detail.artworks.length > 0 ? (
        <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
          {detail.artworks.map((aw) => (
            <ArtworkCard
              key={`${detail.id}-${aw.id}`}
              artwork={aw}
              onSelect={onSelectArtwork}
              isLiked={likedIds.has(aw.id)}
              isSaved={savedArtworkIds.has(aw.id)}
              onToggleLike={onToggleLike}
              onOpenSaveModal={onOpenSaveModal}
            />
          ))}
        </div>
      ) : (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] py-14 px-6 text-center max-w-xl mx-auto">
          <p className="text-sm text-[#5C5852]">
            이 컬렉션에는 아직 저장된 작품이 없습니다.
          </p>
        </div>
      )}
    </section>
  );
};
