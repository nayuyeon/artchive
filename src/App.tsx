import { useEffect, useState, useCallback, useMemo } from 'react';
import type { ArtworkSummary, HealthResponse, MeStateResponse } from './types/artchive';
import { Header, type NavTab } from './components/Header';
import { ConnectionGuide } from './components/ConnectionGuide';
import { WelcomeEntryView } from './components/WelcomeEntryView';
import { ExploreView } from './components/ExploreView';
import { ArtworkDetailView } from './components/ArtworkDetailView';
import { MyTasteView } from './components/MyTasteView';
import { ForYouView } from './components/ForYouView';
import { MyArchiveView } from './components/MyArchiveView';
import { CollectionsExploreView } from './components/CollectionsExploreView';
import { PublicCollectionDetailView } from './components/PublicCollectionDetailView';
import { TasteTestView } from './components/TasteTestView';
import { SaveToCollectionModal } from './components/SaveToCollectionModal';
import { AccountSessionModal } from './components/AccountSessionModal';

function parseCollectionIdFromLocation(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const qVal = params.get('collection')?.trim();
    if (qVal) return qVal.slice(0, 64);
    const match = window.location.pathname.match(/^\/collections\/([^/]+)$/);
    if (match && match[1]) {
      return decodeURIComponent(match[1]).slice(0, 64);
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

export default function App() {
  const initialPublicCollectionId = useMemo(() => parseCollectionIdFromLocation(), []);
  const [activeTab, setActiveTab] = useState<NavTab>(
    initialPublicCollectionId ? 'collections' : 'explore'
  );
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const [selectedPublicCollectionId, setSelectedPublicCollectionId] = useState<string | null>(
    initialPublicCollectionId
  );
  const [meState, setMeState] = useState<MeStateResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [entryInitialized, setEntryInitialized] = useState(Boolean(initialPublicCollectionId));

  const [tasteVersion, setTasteVersion] = useState(0);
  const [archiveVersion, setArchiveVersion] = useState(0);
  const [communityVersion, setCommunityVersion] = useState(0);

  const [saveModalArtwork, setSaveModalArtwork] = useState<ArtworkSummary | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [toastError, setToastError] = useState<string | null>(null);

  const refreshMeState = useCallback(async (): Promise<MeStateResponse | null> => {
    try {
      const res = await fetch('/api/me/state');
      if (!res.ok) return null;
      const data: MeStateResponse = await res.json();
      setMeState(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const checkServerHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await fetch('/api/health');
      const data: HealthResponse = await res.json();
      setHealth(data);
      if (data.connected) {
        const state = await refreshMeState();
        if (!entryInitialized && state) {
          setEntryInitialized(true);
          const alreadySeen = sessionStorage.getItem('artchive_entry_seen') === '1';
          if (!state.hasCompletedTasteTest && !alreadySeen) {
            setActiveTab('welcome');
          }
        }
      }
    } catch {
      setHealth({
        status: 'error',
        configured: false,
        connected: false,
        tlsVerified: true,
        missingEnv: ['TIDB_HOST', 'TIDB_USER', 'TIDB_PASSWORD', 'TIDB_DATABASE'],
        envStatus: {
          TIDB_HOST: false,
          TIDB_PORT: false,
          TIDB_USER: false,
          TIDB_PASSWORD: false,
          TIDB_DATABASE: false,
        },
        counts: null,
        error: '서버 상태(/api/health)를 확인할 수 없습니다.',
      });
    } finally {
      setHealthLoading(false);
    }
  }, [entryInitialized, refreshMeState]);

  useEffect(() => {
    checkServerHealth();
  }, [checkServerHealth]);

  useEffect(() => {
    const onPopState = () => {
      const colId = parseCollectionIdFromLocation();
      setSelectedPublicCollectionId(colId);
      if (colId) {
        setSelectedArtworkId(null);
        setActiveTab('collections');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const likedIds = useMemo(
    () => new Set(meState?.likedArtworkIds ?? []),
    [meState?.likedArtworkIds]
  );

  const savedArtworkIds = useMemo(() => {
    const ids = new Set<string>();
    for (const col of meState?.collections ?? []) {
      for (const id of col.artworkIds) {
        ids.add(id);
      }
    }
    return ids;
  }, [meState?.collections]);

  const markEntrySeen = () => {
    try {
      sessionStorage.setItem('artchive_entry_seen', '1');
    } catch {
      // Ignore storage failures in restricted contexts
    }
  };

  const syncCollectionUrl = (collectionId: string | null) => {
    try {
      const targetUrl = collectionId
        ? `/?collection=${encodeURIComponent(collectionId)}`
        : '/';
      if (window.location.pathname + window.location.search !== targetUrl) {
        window.history.pushState({ collectionId }, '', targetUrl);
      }
    } catch {
      // Ignore history push failures in restricted iframe contexts
    }
  };

  const handleOpenPublicCollection = (collectionId: string) => {
    markEntrySeen();
    setSelectedArtworkId(null);
    setActiveTab('collections');
    setSelectedPublicCollectionId(collectionId);
    syncCollectionUrl(collectionId);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleClosePublicCollection = () => {
    setSelectedPublicCollectionId(null);
    syncCollectionUrl(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSelectTab = (tab: NavTab) => {
    if (tab !== 'welcome') {
      markEntrySeen();
    }
    setSelectedArtworkId(null);
    setSelectedPublicCollectionId(null);
    syncCollectionUrl(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleToggleLike = useCallback(
    async (artworkId: string) => {
      setToastError(null);
      const currentlyLiked = likedIds.has(artworkId);
      try {
        const res = await fetch(`/api/me/likes/${encodeURIComponent(artworkId)}`, {
          method: currentlyLiked ? 'DELETE' : 'PUT',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(payload.error || '좋아요 상태를 변경하지 못했습니다.');
        }
        if (payload.state) {
          setMeState(payload.state);
        } else {
          await refreshMeState();
        }
        setTasteVersion((v) => v + 1);
      } catch (err) {
        setToastError(err instanceof Error ? err.message : '좋아요 처리 중 오류가 발생했습니다.');
      }
    },
    [likedIds, refreshMeState]
  );

  const handleToggleArtworkInCollection = async (collectionId: string, shouldAdd: boolean) => {
    if (!saveModalArtwork) return;
    const url = `/api/me/collections/${encodeURIComponent(collectionId)}/artworks/${encodeURIComponent(
      saveModalArtwork.id
    )}`;
    const res = await fetch(url, {
      method: shouldAdd ? 'PUT' : 'DELETE',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || '컬렉션 저장 상태를 변경하지 못했습니다.');
    }
    if (payload.state) {
      setMeState(payload.state);
    } else {
      await refreshMeState();
    }
    setArchiveVersion((v) => v + 1);
  };

  const handleCreateCollectionAndSave = async (name: string, description: string | null) => {
    if (!saveModalArtwork) return;
    const createRes = await fetch('/api/me/collections', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ name, description }),
    });
    const createPayload = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !createPayload.collectionId) {
      throw new Error(createPayload.error || '새 컬렉션을 생성하지 못했습니다.');
    }

    const addRes = await fetch(
      `/api/me/collections/${encodeURIComponent(createPayload.collectionId)}/artworks/${encodeURIComponent(
        saveModalArtwork.id
      )}`,
      {
        method: 'PUT',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    );
    const addPayload = await addRes.json().catch(() => ({}));
    if (!addRes.ok) {
      throw new Error(addPayload.error || '새 컬렉션에 작품을 저장하지 못했습니다.');
    }
    if (addPayload.state) {
      setMeState(addPayload.state);
    } else {
      await refreshMeState();
    }
    setArchiveVersion((v) => v + 1);
  };

  const handleTestCompleted = async () => {
    markEntrySeen();
    await refreshMeState();
    setTasteVersion((v) => v + 1);
    setCommunityVersion((v) => v + 1);
  };

  const handleAuthUpdated = (nextState: MeStateResponse) => {
    setMeState(nextState);
    setTasteVersion((v) => v + 1);
    setArchiveVersion((v) => v + 1);
    setCommunityVersion((v) => v + 1);
  };

  const handleArchiveChanged = async () => {
    await refreshMeState();
    setArchiveVersion((v) => v + 1);
    setCommunityVersion((v) => v + 1);
  };

  const isConnected = health?.connected === true;
  const tasteRefreshKey = `${meState?.mode ?? 'guest'}-${meState?.user.userId ?? 'anon'}-${tasteVersion}`;
  const archiveRefreshKey = `${meState?.mode ?? 'guest'}-${meState?.user.userId ?? 'anon'}-${archiveVersion}`;
  const communityRefreshKey = `${meState?.mode ?? 'guest'}-${meState?.user.userId ?? 'anon'}-${tasteVersion}-${communityVersion}`;

  return (
    <div className="min-h-screen flex flex-col bg-[#FBF9F5] text-[#141413]">
      <Header
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        meState={meState}
        onOpenAccountModal={() => setAccountModalOpen(true)}
      />

      {toastError && (
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-8 pt-4">
          <div className="border border-[#8C3B2B] bg-[#FFF8F5] px-4 py-2.5 flex items-center justify-between gap-4 text-xs text-[#8C3B2B]">
            <span>{toastError}</span>
            <button
              type="button"
              onClick={() => setToastError(null)}
              className="underline underline-offset-4 cursor-pointer"
            >
              닫기
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 pt-2 sm:pt-4">
        {selectedArtworkId && isConnected ? (
          <ArtworkDetailView
            artworkId={selectedArtworkId}
            likedIds={likedIds}
            savedArtworkIds={savedArtworkIds}
            onToggleLike={handleToggleLike}
            onOpenSaveModal={(aw) => setSaveModalArtwork(aw)}
            onBack={() => setSelectedArtworkId(null)}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
          />
        ) : activeTab === 'connection' ? (
          <ConnectionGuide
            health={health}
            loading={healthLoading}
            onRetry={checkServerHealth}
            onBackToExplore={isConnected ? () => handleSelectTab('explore') : undefined}
          />
        ) : !isConnected ? (
          healthLoading && !health ? (
            <div className="max-w-[1600px] mx-auto px-4 sm:px-8 py-16 text-sm text-[#6B6861]">
              데이터베이스 연결 상태를 확인하는 중입니다...
            </div>
          ) : (
            <ConnectionGuide
              health={health}
              loading={healthLoading}
              onRetry={checkServerHealth}
            />
          )
        ) : activeTab === 'welcome' ? (
          <WelcomeEntryView
            counts={health?.counts ?? null}
            onStartTasteTest={() => handleSelectTab('tastetest')}
            onExploreFirst={() => handleSelectTab('explore')}
          />
        ) : activeTab === 'explore' && health ? (
          <ExploreView
            health={health}
            likedIds={likedIds}
            savedArtworkIds={savedArtworkIds}
            onToggleLike={handleToggleLike}
            onOpenSaveModal={(aw) => setSaveModalArtwork(aw)}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onStartTasteTest={() => handleSelectTab('tastetest')}
          />
        ) : activeTab === 'tastetest' ? (
          <TasteTestView
            likedIds={likedIds}
            savedArtworkIds={savedArtworkIds}
            onToggleLike={handleToggleLike}
            onOpenSaveModal={(aw) => setSaveModalArtwork(aw)}
            onOpenAccountModal={() => setAccountModalOpen(true)}
            onBackToExplore={() => handleSelectTab('explore')}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onGoToMyTaste={() => handleSelectTab('mytaste')}
            onGoToForYou={() => handleSelectTab('foryou')}
            onTestCompleted={handleTestCompleted}
          />
        ) : selectedPublicCollectionId ? (
          <PublicCollectionDetailView
            collectionId={selectedPublicCollectionId}
            isAuthenticated={meState?.mode === 'user'}
            likedIds={likedIds}
            savedArtworkIds={savedArtworkIds}
            onToggleLike={handleToggleLike}
            onOpenSaveModal={(aw) => setSaveModalArtwork(aw)}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onBack={handleClosePublicCollection}
            onOpenAccountModal={() => setAccountModalOpen(true)}
            onCollectionLikeChanged={() => setCommunityVersion((v) => v + 1)}
          />
        ) : activeTab === 'collections' ? (
          <CollectionsExploreView
            refreshKey={communityRefreshKey}
            onSelectCollection={handleOpenPublicCollection}
            onOpenAccountModal={() => setAccountModalOpen(true)}
          />
        ) : activeTab === 'mytaste' ? (
          <MyTasteView
            refreshKey={tasteRefreshKey}
            likedIds={likedIds}
            savedArtworkIds={savedArtworkIds}
            onToggleLike={handleToggleLike}
            onOpenSaveModal={(aw) => setSaveModalArtwork(aw)}
            onOpenAccountModal={() => setAccountModalOpen(true)}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onStartTasteTest={() => handleSelectTab('tastetest')}
            onGoToExplore={() => handleSelectTab('explore')}
          />
        ) : activeTab === 'foryou' ? (
          <ForYouView
            refreshKey={tasteRefreshKey}
            likedIds={likedIds}
            savedArtworkIds={savedArtworkIds}
            onToggleLike={handleToggleLike}
            onOpenSaveModal={(aw) => setSaveModalArtwork(aw)}
            onOpenAccountModal={() => setAccountModalOpen(true)}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onStartTasteTest={() => handleSelectTab('tastetest')}
            onGoToExplore={() => handleSelectTab('explore')}
          />
        ) : (
          <MyArchiveView
            refreshKey={archiveRefreshKey}
            likedIds={likedIds}
            savedArtworkIds={savedArtworkIds}
            onToggleLike={handleToggleLike}
            onOpenSaveModal={(aw) => setSaveModalArtwork(aw)}
            onOpenAccountModal={() => setAccountModalOpen(true)}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onOpenPublicCollection={handleOpenPublicCollection}
            onArchiveChanged={handleArchiveChanged}
            onGoToExplore={() => handleSelectTab('explore')}
          />
        )}
      </main>

      <footer className="border-t border-[#E4DFD5] mt-16">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#6B6861]">
          <span className="font-editorial text-sm font-medium text-[#141413]">ARTCHIVE</span>
          <div className="flex flex-wrap items-center gap-4">
            <span>개인 미술 취향 기반 작품 탐색 및 컬렉션 아카이브</span>
            <button
              type="button"
              onClick={() => handleSelectTab('connection')}
              className="text-[#8A847B] hover:text-[#141413] underline underline-offset-4 cursor-pointer"
            >
              개발자 설정 · DB 연결 상태
            </button>
          </div>
        </div>
      </footer>

      {saveModalArtwork && meState && (
        <SaveToCollectionModal
          artwork={saveModalArtwork}
          collections={meState.collections}
          savedToDb={meState.savedToDb}
          onClose={() => setSaveModalArtwork(null)}
          onToggleArtworkInCollection={handleToggleArtworkInCollection}
          onCreateCollectionAndSave={handleCreateCollectionAndSave}
        />
      )}

      {accountModalOpen && meState && (
        <AccountSessionModal
          meState={meState}
          onClose={() => setAccountModalOpen(false)}
          onAuthUpdated={handleAuthUpdated}
          onOpenDeveloperConnection={() => handleSelectTab('connection')}
        />
      )}
    </div>
  );
}
