import React, { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { ArtworkSummary, CollectionBrief } from '../types/artchive';

interface SaveToCollectionModalProps {
  artwork: ArtworkSummary;
  collections: CollectionBrief[];
  savedToDb: boolean;
  onClose: () => void;
  onToggleArtworkInCollection: (collectionId: string, shouldAdd: boolean) => Promise<void>;
  onCreateCollectionAndSave: (name: string, description: string | null) => Promise<void>;
}

export const SaveToCollectionModal: React.FC<SaveToCollectionModalProps> = ({
  artwork,
  collections,
  savedToDb,
  onClose,
  onToggleArtworkInCollection,
  onCreateCollectionAndSave,
}) => {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleToggle = async (collectionId: string, currentlySaved: boolean) => {
    setBusyId(collectionId);
    setError(null);
    try {
      await onToggleArtworkInCollection(collectionId, !currentlySaved);
    } catch (err) {
      setError(err instanceof Error ? err.message : '컬렉션 저장 상태를 변경하지 못했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setError('새 컬렉션 이름을 입력해 주세요.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      await onCreateCollectionAndSave(trimmed, newDesc.trim() || null);
      setNewName('');
      setNewDesc('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '새 컬렉션을 만들지 못했습니다.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-collection-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#FBF9F5] border border-[#141413] p-6 sm:p-7 max-h-[88vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E4DFD5] pb-4 mb-5">
          <div>
            <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">SAVE TO COLLECTION</p>
            <h2
              id="save-collection-title"
              className="font-editorial text-2xl font-semibold text-[#141413]"
            >
              컬렉션에 작품 저장
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="창 닫기"
            className="p-1.5 text-[#5C5852] hover:text-[#141413] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selected Artwork Preview */}
        <div className="flex items-center gap-3.5 pb-5 mb-5 border-b border-[#E4DFD5]">
          {artwork.rightsVerified && artwork.imageUrl ? (
            <img
              src={artwork.imageUrl}
              alt={artwork.title}
              referrerPolicy="no-referrer"
              className="w-14 h-14 object-cover bg-[#F4F0E8] border border-[#E4DFD5] shrink-0"
            />
          ) : (
            <div className="w-14 h-14 bg-[#F4F0E8] border border-[#E4DFD5] shrink-0" />
          )}
          <div className="min-w-0">
            <p className="font-editorial text-base font-medium text-[#141413] truncate">
              {artwork.title}
            </p>
            <p className="text-xs text-[#5C5852] truncate">{artwork.artistName}</p>
          </div>
        </div>

        {!savedToDb && (
          <p className="text-[11px] text-[#6B6861] mb-4">
            현재 비인증 시연 세션의 개인 컬렉션에 저장됩니다 (DB 미저장).
          </p>
        )}

        {error && (
          <div className="mb-4 border border-[#8C3B2B] bg-[#FFF8F5] px-3 py-2 text-xs text-[#8C3B2B]">
            {error}
          </div>
        )}

        {/* Existing Collections List */}
        <div className="mb-6">
          <p className="text-xs font-medium text-[#141413] mb-2.5">내 컬렉션 선택</p>
          {collections.length > 0 ? (
            <div className="divide-y divide-[#E4DFD5] border border-[#E4DFD5] bg-[#FFFFFF]">
              {collections.map((col) => {
                const isSaved = col.artworkIds.includes(artwork.id);
                const isBusy = busyId === col.id;
                return (
                  <button
                    key={col.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggle(col.id, isSaved)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F4F0E8]/60 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#141413] truncate">{col.name}</p>
                      <p className="text-[11px] text-[#6B6861] tabular-nums">
                        작품 {col.artworkCount}점
                        {col.description ? ` · ${col.description}` : ''}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs border shrink-0 transition-colors ${
                        isSaved
                          ? 'bg-[#141413] text-[#FBF9F5] border-[#141413]'
                          : 'bg-[#FBF9F5] text-[#141413] border-[#D4CEC2]'
                      }`}
                    >
                      {isSaved && <Check className="w-3 h-3" />}
                      <span>{isBusy ? '처리 중' : isSaved ? '저장됨' : '저장'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-[#6B6861] py-4 border border-[#E4DFD5] bg-[#FFFFFF] text-center">
              아직 만든 컬렉션이 없습니다. 아래에서 새 컬렉션을 만들어 보세요.
            </p>
          )}
        </div>

        {/* Create New Collection Inline */}
        <form onSubmit={handleCreate} className="pt-4 border-t border-[#E4DFD5] space-y-3">
          <p className="text-xs font-medium text-[#141413]">새 컬렉션 만들어 저장하기</p>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={80}
            placeholder="컬렉션 이름 (예: 푸른 빛의 밤)"
            className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] placeholder:text-[#8A847B] focus:outline-none focus:border-[#141413]"
          />
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            maxLength={300}
            placeholder="간단한 설명 (선택)"
            className="w-full px-3 py-2 text-xs bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] placeholder:text-[#8A847B] focus:outline-none focus:border-[#141413]"
          />
          <button
            type="submit"
            disabled={creating}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creating ? '생성 및 저장 중...' : '새 컬렉션에 바로 저장'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
