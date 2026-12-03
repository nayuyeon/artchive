import React from 'react';
import type { DemoUser } from '../types/artchive';

export type NavTab = 'explore' | 'tastetest' | 'foryou' | 'mytaste' | 'myarchive' | 'connection';

interface HeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  demoUsers: DemoUser[];
  selectedUserId: number;
  onSelectUser: (userId: number) => void;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'explore', label: '작품 탐색' },
  { id: 'foryou', label: '맞춤 추천' },
  { id: 'mytaste', label: '나의 취향' },
  { id: 'myarchive', label: '나의 아카이브' },
  { id: 'connection', label: '연결 상태' },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  demoUsers,
  selectedUserId,
  onSelectUser,
}) => {
  const userOptions =
    demoUsers.length > 0
      ? demoUsers
      : [
          { userId: 1, username: 'user01', displayName: 'user01' },
          { userId: 2, username: 'user02', displayName: 'user02' },
          { userId: 3, username: 'user03', displayName: 'user03' },
        ];

  return (
    <header className="sticky top-0 z-30 w-full bg-[#FBF9F5] border-b border-[#E4DFD5]">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-8 py-3 flex items-center justify-between gap-4 sm:gap-8">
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

        <div className="flex items-center gap-2.5 shrink-0">
          <label
            htmlFor="demo-user-select"
            className="hidden sm:inline text-[11px] text-[#6B6861] whitespace-nowrap"
          >
            시연용 프로필 선택
          </label>
          <select
            id="demo-user-select"
            aria-label="시연용 프로필 선택"
            value={selectedUserId}
            onChange={(e) => onSelectUser(Number(e.target.value))}
            className="px-3 py-1.5 text-xs font-medium bg-[#FFFFFF] border border-[#141413] text-[#141413] focus:outline-none focus:ring-1 focus:ring-[#141413] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {userOptions.map((u) => (
              <option key={u.userId} value={u.userId}>
                {u.username} (ID {u.userId})
              </option>
            ))}
          </select>
        </div>
      </div>

      <nav
        aria-label="모바일 메뉴"
        className="lg:hidden border-t border-[#E4DFD5] bg-[#FBF9F5] px-4 py-2 flex items-center justify-between gap-3 overflow-x-auto"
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
