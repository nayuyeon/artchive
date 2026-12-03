import { useEffect, useState, useCallback } from 'react';
import type { DemoUser, HealthResponse } from './types/artchive';
import { Header, type NavTab } from './components/Header';
import { ConnectionGuide } from './components/ConnectionGuide';
import { ExploreView } from './components/ExploreView';
import { ArtworkDetailView } from './components/ArtworkDetailView';
import { MyTasteView } from './components/MyTasteView';
import { ForYouView } from './components/ForYouView';
import { MyArchiveView } from './components/MyArchiveView';
import { TasteTestView } from './components/TasteTestView';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('explore');
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<number>(1);
  const [demoUsers, setDemoUsers] = useState<DemoUser[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  const fetchDemoUsers = useCallback(async () => {
    try {
      const usersRes = await fetch('/api/users');
      if (usersRes.ok) {
        const usersJson = await usersRes.json();
        if (Array.isArray(usersJson.users)) {
          setDemoUsers(usersJson.users);
        }
      }
    } catch {
      // Ignore transient errors when refreshing demo users
    }
  }, []);

  const checkServerHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await fetch('/api/health');
      const data: HealthResponse = await res.json();
      setHealth(data);
      if (data.connected) {
        await fetchDemoUsers();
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
  }, [fetchDemoUsers]);

  useEffect(() => {
    checkServerHealth();
  }, [checkServerHealth]);

  const handleSelectTab = (tab: NavTab) => {
    setSelectedArtworkId(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSelectUser = (userId: number) => {
    setSelectedUserId(userId);
    setSelectedArtworkId(null);
  };

  const handleGoToMyTasteFromTest = async (demoUser: DemoUser | null) => {
    if (demoUser) {
      await fetchDemoUsers();
      setSelectedUserId(demoUser.userId);
    }
    setSelectedArtworkId(null);
    setActiveTab('mytaste');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const isConnected = health?.connected === true;

  return (
    <div className="min-h-screen flex flex-col bg-[#FBF9F5] text-[#141413]">
      <Header
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        demoUsers={demoUsers}
        selectedUserId={selectedUserId}
        onSelectUser={handleSelectUser}
      />

      <main className="flex-1 pt-2 sm:pt-4">
        {selectedArtworkId && isConnected ? (
          <ArtworkDetailView
            artworkId={selectedArtworkId}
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
        ) : activeTab === 'explore' && health ? (
          <ExploreView
            health={health}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onStartTasteTest={() => handleSelectTab('tastetest')}
          />
        ) : activeTab === 'tastetest' ? (
          <TasteTestView
            onBackToExplore={() => handleSelectTab('explore')}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
            onGoToMyTaste={handleGoToMyTasteFromTest}
          />
        ) : activeTab === 'mytaste' ? (
          <MyTasteView
            userId={selectedUserId}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
          />
        ) : activeTab === 'foryou' ? (
          <ForYouView
            userId={selectedUserId}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
          />
        ) : (
          <MyArchiveView
            userId={selectedUserId}
            onSelectArtwork={(id) => setSelectedArtworkId(id)}
          />
        )}
      </main>

      <footer className="border-t border-[#E4DFD5] mt-16">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#6B6861]">
          <span className="font-editorial text-sm font-medium text-[#141413]">ARTCHIVE</span>
          <span>개인 미술 취향 기반 작품 탐색 및 컬렉션 아카이브</span>
        </div>
      </footer>
    </div>
  );
}
