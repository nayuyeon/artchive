import React, { useEffect, useState } from 'react';
import type { UserArchiveResponse } from '../types/artchive';
import { ArtworkCard } from './ArtworkCard';

interface MyArchiveViewProps {
  userId: number;
  onSelectArtwork: (id: string) => void;
}

export const MyArchiveView: React.FC<MyArchiveViewProps> = ({ userId, onSelectArtwork }) => {
  const [data, setData] = useState<UserArchiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/users/${userId}/archive`);
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error || '아카이브를 불러오지 못했습니다.');
        }
        const json: UserArchiveResponse = await res.json();
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '아카이브 조회 오류');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (loading) {
    return (
      <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="border-b border-[#E4DFD5] pb-7 mb-8">
          <div className="h-4 w-48 bg-[#EFEAE0] mb-3" />
          <div className="h-9 w-64 bg-[#EFEAE0]" />
        </div>
        <div className="h-64 bg-[#F4F0E8] border border-[#E4DFD5] animate-pulse" />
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

  return (
    <section className="max-w-[1600px] mx-auto px-4 sm:px-8 py-8 sm:py-12">
      {/* Header */}
      <div className="border-b border-[#E4DFD5] pb-7 mb-10 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest text-[#6B6861] mb-2">
            MY ARCHIVE · PERSONAL COLLECTIONS
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight">
            나의 아카이브
          </h1>
          <p className="text-sm text-[#5C5852] mt-2 max-w-2xl">
            <strong className="text-[#141413]">{data.user.username}</strong>님이 저장한 개인 컬렉션 목록입니다. 현재 단계에서는 읽기 전용 조회만 지원합니다.
          </p>
        </div>

        <div className="text-xs text-[#5C5852] tabular-nums">
          <span>
            컬렉션 <strong className="text-[#141413]">{data.totalCollections}</strong>개
          </span>
          <span aria-hidden="true" className="mx-2">·</span>
          <span>
            저장 작품 관계 <strong className="text-[#141413]">{data.totalSavedArtworks}</strong>건
          </span>
        </div>
      </div>

      {/* Collections List */}
      {data.collections.length > 0 ? (
        <div className="space-y-14">
          {data.collections.map((col, idx) => (
            <div
              key={col.id}
              className={idx > 0 ? 'pt-10 border-t border-[#E4DFD5]' : undefined}
            >
              <div className="mb-7 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <p className="font-mono-tabular text-[11px] text-[#6B6861] mb-1">
                    COLLECTION {String(idx + 1).padStart(2, '0')}
                  </p>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#141413]">
                    {col.name}
                  </h2>
                  {col.description && (
                    <p className="text-sm text-[#5C5852] mt-1.5 max-w-2xl">{col.description}</p>
                  )}
                </div>
                <span className="text-xs font-medium text-[#141413] tabular-nums shrink-0">
                  저장 작품 {col.artworkCount}점
                </span>
              </div>

              {col.artworks.length > 0 ? (
                <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-6">
                  {col.artworks.map((aw) => (
                    <ArtworkCard
                      key={`${col.id}-${aw.id}`}
                      artwork={aw}
                      onSelect={onSelectArtwork}
                    />
                  ))}
                </div>
              ) : (
                <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-8 text-center text-xs text-[#6B6861]">
                  이 컬렉션에 저장된 작품이 없습니다.
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-12 text-center text-sm text-[#6B6861]">
          등록된 컬렉션이 없습니다.
        </div>
      )}
    </section>
  );
};
