import React from 'react';
import { User } from 'lucide-react';
import type { MeStateResponse } from '../types/artchive';

export type NavTab =
  | 'welcome'
  | 'explore'
  | 'tastetest'
  | 'foryou'
  | 'collections'
  | 'mytaste'
  | 'myarchive'
  | 'connection';

interface HeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  meState: MeStateResponse | null;
  onOpenAccountModal: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'explore', label: '작품 탐색' },
  { id: 'foryou', label: '맞춤 추천' },
  { id: 'collections', label: '컬렉션 탐색' },
  { id: 'mytaste', label: '나의 취향' },
  { id: 'myarchive', label: '나의 아카이브' },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  meState,
  onOpenAccountModal,
}) => {
  const sessionLabel =
    meState?.mode === 'user' ? meState.user.displayName : '시연 세션';

  return (
    <header className="sticky top-0 z-30 w-full bg-[#FBF9F5]/95 backdrop-blur-xs border-b border-[#E4DFD5]">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={() => onSelectTab('explore')}
          className="font-editorial text-2xl sm:text-[26px] font-semibold tracking-tight text-[#141413] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#141413]"
        >
          ARTCHIVE
        </button>

        <nav
          aria-label="주 메뉴"
          className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#5C5852]"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#141413] ${
                  isActive
                    ? 'text-[#141413] font-semibold'
                    : 'text-[#5C5852] hover:text-[#141413]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-[1px] h-[1.5px] bg-[#141413]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onOpenAccountModal}
          aria-label="이용자 세션 및 DB 계정 설정 열기"
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#FFFFFF] border border-[#E4DFD5] hover:border-[#141413] text-[#141413] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141413]"
        >
          <User className="w-3.5 h-3.5 text-[#5C5852]" />
          <span>{sessionLabel}</span>
        </button>
      </div>

      <nav
        aria-label="모바일 메뉴"
        className="lg:hidden border-t border-[#E4DFD5] bg-[#FBF9F5] px-4 py-1.5 flex items-center justify-between gap-3 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`px-1.5 py-0.5 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'text-[#141413] font-semibold underline underline-offset-4'
                  : 'text-[#5C5852]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
