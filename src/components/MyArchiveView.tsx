import React, { useCallback, useEffect, useState } from 'react';
import { FolderPlus, Pencil, Trash2, Check, X, Globe, Lock, Heart, ExternalLink } from 'lucide-react';
import type { ArtworkSummary, UserArchiveResponse, UserCollection } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface MyArchiveViewProps {
  refreshKey: string;
  likedIds: Set<string>;
  savedArtworkIds: Set<string>;
  onToggleLike: (artworkId: string) => void;
  onOpenSaveModal: (artwork: ArtworkSummary) => void;
  onOpenAccountModal: () => void;
  onSelectArtwork: (id: string) => void;
  onOpenPublicCollection: (collectionId: string) => void;
  onArchiveChanged: () => Promise<void>;
  onGoToExplore: () => void;
}

export const MyArchiveView: React.FC<MyArchiveViewProps> = ({
  refreshKey,
  likedIds,
  savedArtworkIds,
  onToggleLike,
  onOpenSaveModal,
  onOpenAccountModal,
  onSelectArtwork,
  onOpenPublicCollection,
  onArchiveChanged,
  onGoToExplore,
}) => {
  const [data, setData] = useState<UserArchiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);

  // Create collection form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit collection inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Visibility toggle state
  const [togglingVisibilityId, setTogglingVisibilityId] = useState<string | null>(null);

  // Delete confirmation inline state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Removing single artwork from collection
  const [removingKey, setRemovingKey] = useState<string | null>(null);

  const loadArchive = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/me/archive');
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || '아카이브를 불러오지 못했습니다.');
      }
      const json: UserArchiveResponse = await res.json();
      setData(json);
      setSelectedCollectionId((prev) => {
        if (prev && json.collections.some((c) => c.id === prev)) return prev;
        return json.collections[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '아카이브 조회 오류');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadArchive();
  }, [loadArchive, refreshKey]);

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = createName.trim();
    if (!trimmed) {
      setActionError('컬렉션 이름을 입력해 주세요.');
      return;
    }
    setCreating(true);
    setActionError(null);
    try {
      const res = await fetch('/api/me/collections', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          name: trimmed,
          description: createDesc.trim() || null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '컬렉션을 생성하지 못했습니다.');
      }
      setCreateName('');
      setCreateDesc('');
      setShowCreateForm(false);
      if (payload.collectionId) {
        setSelectedCollectionId(payload.collectionId);
      }
      await loadArchive();
      await onArchiveChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '컬렉션 생성 오류');
    } finally {
      setCreating(false);
    }
  };

  const startEditing = (col: UserCollection) => {
    setEditingId(col.id);
    setEditName(col.name);
    setEditDesc(col.description || '');
    setConfirmDeleteId(null);
    setActionError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent, collectionId: string) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) {
      setActionError('컬렉션 이름은 비워둘 수 없습니다.');
      return;
    }
    setSavingEdit(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/me/collections/${encodeURIComponent(collectionId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          name: trimmed,
          description: editDesc.trim() || null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '컬렉션 정보를 수정하지 못했습니다.');
      }
      setEditingId(null);
      await loadArchive();
      await onArchiveChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '컬렉션 수정 오류');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteCollection = async (collectionId: string) => {
    setDeletingId(collectionId);
    setActionError(null);
    try {
      const res = await fetch(`/api/me/collections/${encodeURIComponent(collectionId)}`, {
        method: 'DELETE',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '컬렉션을 삭제하지 못했습니다.');
      }
      setConfirmDeleteId(null);
      if (selectedCollectionId === collectionId) {
        setSelectedCollectionId(null);
      }
      await loadArchive();
      await onArchiveChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '컬렉션 삭제 오류');
    } finally {
      setDeletingId(null);
    }
  };

  const handleRemoveArtwork = async (collectionId: string, artworkId: string) => {
    const key = `${collectionId}:${artworkId}`;
    setRemovingKey(key);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/me/collections/${encodeURIComponent(collectionId)}/artworks/${encodeURIComponent(artworkId)}`,
        {
          method: 'DELETE',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
        }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '컬렉션에서 작품을 제거하지 못했습니다.');
      }
      await loadArchive();
      await onArchiveChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '작품 제거 오류');
    } finally {
      setRemovingKey(null);
    }
  };

  const handleToggleVisibility = async (col: UserCollection, nextPublic: boolean) => {
    if (col.isPublic === nextPublic) return;
    setActionError(null);
    if (!data?.savedToDb) {
      setActionError(
        '비회원 세션의 임시 컬렉션은 공개할 수 없습니다. 개인 DB 계정으로 로그인해 주세요.'
      );
      return;
    }

    setTogglingVisibilityId(col.id);
    try {
      const res = await fetch(
        `/api/me/collections/${encodeURIComponent(col.id)}/visibility`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ isPublic: nextPublic }),
        }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '컬렉션 공개 설정을 변경하지 못했습니다.');
      }
      await loadArchive();
      await onArchiveChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '공개 설정 변경 오류');
    } finally {
      setTogglingVisibilityId(null);
    }
  };

  if (loading) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="border-b border-[#E4DFD5] pb-7 mb-8">
          <div className="h-4 w-48 bg-[#EFEAE0] mb-3" />
          <div className="h-9 w-64 bg-[#EFEAE0]" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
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
          <p className="text-sm text-[#8C3B2B]">{error || '아카이브 데이터를 불러올 수 없습니다.'}</p>
        </div>
      </section>
    );
  }

  const activeCollection =
    data.collections.find((c) => c.id === selectedCollectionId) ?? data.collections[0] ?? null;

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Header */}
      <div className="border-b border-[#E4DFD5] pb-7 mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            MY ARCHIVE · PERSONAL COLLECTIONS
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            나의 아카이브
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-2xl">
            <strong className="text-[#141413]">{data.user.displayName}</strong>님의 개인 미술
            컬렉션 보드입니다. 테마별 컬렉션을 만들고 마음에 드는 작품을 자유롭게 모아 보세요.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 shrink-0">
          <div className="text-xs text-[#5C5852] tabular-nums">
            <span>
              컬렉션 <strong className="text-[#141413]">{data.totalCollections}</strong>개
            </span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span>
              저장 작품 <strong className="text-[#141413]">{data.totalSavedArtworks}</strong>건
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowCreateForm((prev) => !prev);
              setActionError(null);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>새 컬렉션 만들기</span>
          </button>
        </div>
      </div>

      {/* Persistence Banner */}
      <div
        className={`mb-8 border px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
          data.savedToDb
            ? 'border-[#E4DFD5] bg-[#FFFFFF] text-[#5C5852]'
            : 'border-[#D4CEC2] bg-[#F4F0E8] text-[#141413]'
        }`}
      >
        <span>{data.persistenceNotice}</span>
        {!data.savedToDb && (
          <button
            type="button"
            onClick={onOpenAccountModal}
            className="text-xs font-medium text-[#141413] underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            개인 DB 계정으로 저장하기
          </button>
        )}
      </div>

      {actionError && (
        <div className="mb-6 border border-[#8C3B2B] bg-[#FFF8F5] px-4 py-3 text-xs text-[#8C3B2B]">
          {actionError}
        </div>
      )}

      {/* Create Collection Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateCollection}
          className="mb-10 border border-[#141413] bg-[#FFFFFF] p-5 sm:p-6 max-w-xl space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-xl font-semibold text-[#141413]">새 컬렉션 만들기</h2>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              aria-label="생성 양식 닫기"
              className="p-1 text-[#6B6861] hover:text-[#141413] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[#5C5852] mb-1">컬렉션 이름</label>
            <input
              type="text"
              required
              maxLength={80}
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="예: 고요한 바다와 푸른 색감"
              className="w-full px-3 py-2 text-sm bg-[#FBF9F5] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#5C5852] mb-1">설명 (선택)</label>
            <input
              type="text"
              maxLength={300}
              value={createDesc}
              onChange={(e) => setCreateDesc(e.target.value)}
              placeholder="이 컬렉션에 모으고 싶은 분위기나 주제"
              className="w-full px-3 py-2 text-xs bg-[#FBF9F5] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
            />
          </div>
          <p className="text-xs text-[#6B6861]">
            새 컬렉션은 기본 비공개로 생성되며, 개인 DB 계정 로그인 후 원할 때 공개로 전환할 수 있습니다.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] disabled:opacity-50 cursor-pointer"
            >
              {creating ? '생성 중...' : '컬렉션 생성'}
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-xs text-[#5C5852] hover:text-[#141413] cursor-pointer"
            >
              취소
            </button>
          </div>
        </form>
      )}

      {/* Collections Grid (Boards with Representative Cover Images) */}
      {data.collections.length > 0 ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-14">
            {data.collections.map((col) => {
              const isSelected = activeCollection?.id === col.id;
              const isEditing = editingId === col.id;
              const isConfirmDelete = confirmDeleteId === col.id;
              const covers = col.coverImages.slice(0, 4);

              return (
                <div
                  key={col.id}
                  className={`border bg-[#FFFFFF] flex flex-col justify-between transition-colors ${
                    isSelected ? 'border-[#141413]' : 'border-[#E4DFD5] hover:border-[#8A847B]'
                  }`}
                >
                  {/* Cover Mosaic */}
                  <button
                    type="button"
                    onClick={() => setSelectedCollectionId(col.id)}
                    className="block w-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413]"
                  >
                    <div className="h-44 bg-[#F4F0E8] border-b border-[#E4DFD5] overflow-hidden">
                      {covers.length === 0 ? (
                        <div className="h-full w-full flex items-center justify-center text-xs text-[#8A847B]">
                          저장된 작품 없음
                        </div>
                      ) : covers.length === 1 ? (
                        <img
                          src={covers[0]}
                          alt={col.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="grid grid-cols-2 grid-rows-2 h-full w-full gap-px bg-[#E4DFD5]">
                          {Array.from({ length: 4 }).map((_, i) =>
                            covers[i] ? (
                              <img
                                key={`${col.id}-cover-${i}`}
                                src={covers[i]}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover bg-[#F4F0E8]"
                              />
                            ) : (
                              <div key={`${col.id}-empty-${i}`} className="bg-[#F4F0E8]" />
                            )
                          )}
                        </div>
                      )}
                    </div>
                  </button>

                  {/* Metadata & Inline Edit / Delete */}
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    {isEditing ? (
                      <form onSubmit={(e) => handleSaveEdit(e, col.id)} className="space-y-2.5">
                        <input
                          type="text"
                          required
                          maxLength={80}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-sm bg-[#FBF9F5] border border-[#141413] text-[#141413] focus:outline-none"
                        />
                        <input
                          type="text"
                          maxLength={300}
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="설명 (선택)"
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FBF9F5] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
                        />
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>{savingEdit ? '저장 중' : '저장'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 text-xs text-[#5C5852] hover:text-[#141413] cursor-pointer"
                          >
                            취소
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div
                          onClick={() => setSelectedCollectionId(col.id)}
                          className="cursor-pointer"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <h2 className="font-editorial text-xl font-semibold text-[#141413] truncate">
                              {col.name}
                            </h2>
                            <span className="font-mono-tabular text-xs text-[#6B6861] shrink-0">
                              {col.artworkCount}점
                            </span>
                          </div>
                          {col.description && (
                            <p className="text-xs text-[#5C5852] mt-1.5 line-clamp-2">
                              {col.description}
                            </p>
                          )}
                          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-[#6B6861]">
                            <span className="inline-flex items-center gap-1">
                              {col.isPublic ? (
                                <>
                                  <Globe className="w-3 h-3 text-[#141413]" />
                                  <span className="text-[#141413] font-medium">공개</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3 h-3" />
                                  <span>비공개</span>
                                </>
                              )}
                            </span>
                            {col.isPublic && (
                              <span className="inline-flex items-center gap-1 font-mono-tabular">
                                <Heart className="w-3 h-3" />
                                <span>{col.likeCount}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Visibility Toggle (Authenticated DB Owner Only) */}
                        <div className="pt-3 mt-3 border-t border-[#E4DFD5] flex items-center justify-between gap-2">
                          <div
                            className="inline-flex border border-[#E4DFD5] bg-[#FBF9F5]"
                            role="group"
                            aria-label={`${col.name} 공개 범위`}
                          >
                            <button
                              type="button"
                              disabled={!data.savedToDb || togglingVisibilityId === col.id}
                              onClick={() => handleToggleVisibility(col, false)}
                              className={`px-2.5 py-1 text-[11px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                !col.isPublic
                                  ? 'bg-[#141413] text-[#FBF9F5] font-medium'
                                  : 'text-[#5C5852] hover:text-[#141413]'
                              }`}
                            >
                              비공개
                            </button>
                            <button
                              type="button"
                              disabled={!data.savedToDb || togglingVisibilityId === col.id}
                              onClick={() => handleToggleVisibility(col, true)}
                              className={`px-2.5 py-1 text-[11px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                col.isPublic
                                  ? 'bg-[#141413] text-[#FBF9F5] font-medium'
                                  : 'text-[#5C5852] hover:text-[#141413]'
                              }`}
                            >
                              공개
                            </button>
                          </div>

                          {!data.savedToDb ? (
                            <span className="text-[11px] text-[#8A847B]">비회원 비공개 전용</span>
                          ) : col.isPublic ? (
                            <button
                              type="button"
                              onClick={() => onOpenPublicCollection(col.id)}
                              className="inline-flex items-center gap-1 text-[11px] text-[#141413] underline underline-offset-4 cursor-pointer"
                            >
                              <span>공개 페이지</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : null}
                        </div>

                        <div className="pt-3 mt-3 border-t border-[#E4DFD5] flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedCollectionId(col.id)}
                            className={`text-xs font-medium cursor-pointer ${
                              isSelected
                                ? 'text-[#141413] underline underline-offset-4'
                                : 'text-[#5C5852] hover:text-[#141413]'
                            }`}
                          >
                            {isSelected ? '보고 있는 컬렉션' : '작품 보기'}
                          </button>

                          {isConfirmDelete ? (
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-[#8C3B2B]">삭제할까요?</span>
                              <button
                                type="button"
                                disabled={deletingId === col.id}
                                onClick={() => handleDeleteCollection(col.id)}
                                className="px-2 py-1 text-[11px] font-medium bg-[#8C3B2B] text-[#FBF9F5] cursor-pointer"
                              >
                                삭제
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[11px] text-[#5C5852] cursor-pointer"
                              >
                                취소
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditing(col)}
                                aria-label={`${col.name} 수정`}
                                className="p-1.5 text-[#5C5852] hover:text-[#141413] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(col.id);
                                  setEditingId(null);
                                }}
                                aria-label={`${col.name} 삭제`}
                                className="p-1.5 text-[#5C5852] hover:text-[#8C3B2B] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Collection Gallery */}
          {activeCollection && (
            <div className="pt-10 border-t border-[#E4DFD5]">
              <div className="mb-7 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <p className="text-xs tracking-widest text-[#6B6861] mb-1">
                    SELECTED COLLECTION · {activeCollection.isPublic ? '공개' : '비공개'}
                  </p>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                    {activeCollection.name}
                  </h2>
                  {activeCollection.description && (
                    <p className="text-sm text-[#5C5852] mt-1.5 max-w-2xl">
                      {activeCollection.description}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {activeCollection.isPublic && (
                    <button
                      type="button"
                      onClick={() => onOpenPublicCollection(activeCollection.id)}
                      className="inline-flex items-center gap-1 text-xs text-[#141413] underline underline-offset-4 cursor-pointer"
                    >
                      <span>공개 페이지 보기</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <span className="text-xs font-medium text-[#141413] tabular-nums">
                    저장 작품 {activeCollection.artworkCount}점 · 좋아요 {activeCollection.likeCount}
                  </span>
                </div>
              </div>

              {activeCollection.artworks.length > 0 ? (
                <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 sm:gap-6">
                  {activeCollection.artworks.map((aw) => {
                    const isRemoving = removingKey === `${activeCollection.id}:${aw.id}`;
                    return (
                      <ArtworkCard
                        key={`${activeCollection.id}-${aw.id}`}
                        artwork={aw}
                        onSelect={onSelectArtwork}
                        isLiked={likedIds.has(aw.id)}
                        isSaved={savedArtworkIds.has(aw.id)}
                        onToggleLike={onToggleLike}
                        onOpenSaveModal={onOpenSaveModal}
                        extraAction={
                          <button
                            type="button"
                            disabled={isRemoving}
                            onClick={() => handleRemoveArtwork(activeCollection.id, aw.id)}
                            className="text-[11px] text-[#6B6861] hover:text-[#8C3B2B] underline underline-offset-4 cursor-pointer disabled:opacity-50"
                          >
                            {isRemoving ? '제거 중...' : '이 컬렉션에서 삭제'}
                          </button>
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="border border-[#E4DFD5] bg-[#FFFFFF] py-12 px-6 text-center">
                  <p className="text-sm text-[#5C5852] mb-5">
                    이 컬렉션에 저장된 작품이 아직 없습니다. 작품 탐색에서 북마크 버튼을 눌러 작품을
                    추가해 보세요.
                  </p>
                  <button
                    type="button"
                    onClick={onGoToExplore}
                    className="px-5 py-2.5 text-xs font-medium border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-[#FBF9F5] transition-colors cursor-pointer"
                  >
                    작품 둘러보기
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] py-16 px-6 text-center max-w-xl mx-auto">
          <h2 className="font-editorial text-2xl font-semibold text-[#141413] mb-2">
            아직 만든 개인 컬렉션이 없습니다
          </h2>
          <p className="text-sm text-[#5C5852] mb-6 leading-relaxed">
            상단의 &ldquo;새 컬렉션 만들기&rdquo;를 누르거나 작품 카드의 저장 아이콘을 눌러 첫
            번째 컬렉션을 만들어 보세요.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="px-5 py-2.5 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] transition-colors cursor-pointer"
            >
              첫 컬렉션 만들기
            </button>
            <button
              type="button"
              onClick={onGoToExplore}
              className="px-5 py-2.5 text-xs font-medium border border-[#141413] text-[#141413] hover:bg-[#F4F0E8] transition-colors cursor-pointer"
            >
              작품 먼저 둘러보기
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
