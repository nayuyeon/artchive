import React, { useState } from 'react';
import { X, Database, LogOut, UserCheck, UserPlus } from 'lucide-react';
import type { MeStateResponse } from '../types/artchive';

interface AccountSessionModalProps {
  meState: MeStateResponse;
  onClose: () => void;
  onAuthUpdated: (nextState: MeStateResponse) => void;
  onOpenDeveloperConnection: () => void;
}

export const AccountSessionModal: React.FC<AccountSessionModalProps> = ({
  meState,
  onClose,
  onAuthUpdated,
  onOpenDeveloperConnection,
}) => {
  const [tab, setTab] = useState<'register' | 'login'>('register');
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [passcode, setPasscode] = useState('');
  const [migrateGuestData, setMigrateGuestData] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ nickname, email, passcode, migrateGuestData }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '계정 생성에 실패했습니다.');
      }
      onAuthUpdated(payload.state);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '계정 생성 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email, passcode }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '로그인에 실패했습니다.');
      }
      onAuthUpdated(payload.state);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '로그인 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || '로그아웃에 실패했습니다.');
      }
      onAuthUpdated(payload.state);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '로그아웃 처리 오류');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-session-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#FBF9F5] border border-[#141413] p-6 sm:p-7 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E4DFD5] pb-4 mb-5">
          <div>
            <p className="text-[11px] tracking-widest text-[#6B6861] mb-1">PROFILE & SESSION</p>
            <h2
              id="account-session-title"
              className="font-editorial text-2xl font-semibold text-[#141413]"
            >
              이용자 세션 및 DB 계정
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

        {/* Current Status Box */}
        <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-4 mb-6 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#6B6861]">현재 이용 상태</span>
            <span className="font-medium text-[#141413]">
              {meState.mode === 'user'
                ? `${meState.user.displayName} (DB 인증됨)`
                : '독립 시연 세션 (비인증)'}
            </span>
          </div>
          <p className="text-xs text-[#5C5852] leading-relaxed">{meState.persistenceNotice}</p>
          <div className="pt-2 border-t border-[#E4DFD5] flex items-center justify-between text-[11px] text-[#6B6861] tabular-nums">
            <span>좋아요 {meState.likedArtworkIds.length}점</span>
            <span>컬렉션 {meState.collections.length}개</span>
          </div>
        </div>

        {error && (
          <div className="mb-4 border border-[#8C3B2B] bg-[#FFF8F5] px-3 py-2 text-xs text-[#8C3B2B]">
            {error}
          </div>
        )}

        {meState.mode === 'user' ? (
          <div className="space-y-4">
            <div className="text-xs text-[#5C5852] space-y-1">
              <p>
                이메일: <strong className="text-[#141413]">{meState.email}</strong>
              </p>
              <p>
                다른 이용자의 취향과 컬렉션에는 접근할 수 없도록 서버에서 소유권을 검증합니다.
              </p>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleLogout}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-medium border border-[#141413] text-[#141413] bg-[#FFFFFF] hover:bg-[#F4F0E8] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>로그아웃 (새 시연 세션으로 전환)</span>
            </button>
          </div>
        ) : (
          <div>
            <p className="text-xs text-[#5C5852] mb-4 leading-relaxed">
              내 취향과 컬렉션을 TiDB에 영구 저장하려면 개인 계정을 만들거나 로그인하세요. 기존{' '}
              <code className="font-mono-tabular">user01~03</code> 계정은 시연용 원본 보존을 위해
              수정되지 않습니다.
            </p>

            {/* Register / Login Tabs */}
            <div className="grid grid-cols-2 border border-[#E4DFD5] bg-[#F4F0E8] p-1 mb-5">
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError(null);
                }}
                className={`py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  tab === 'register'
                    ? 'bg-[#FFFFFF] text-[#141413]'
                    : 'text-[#5C5852] hover:text-[#141413]'
                }`}
              >
                새 개인 DB 계정
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError(null);
                }}
                className={`py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  tab === 'login'
                    ? 'bg-[#FFFFFF] text-[#141413]'
                    : 'text-[#5C5852] hover:text-[#141413]'
                }`}
              >
                기존 계정 로그인
              </button>
            </div>

            {tab === 'register' ? (
              <form onSubmit={handleRegister} className="space-y-3">
                <div>
                  <label className="block text-xs text-[#5C5852] mb-1">닉네임</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={40}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="예: minji"
                    className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5C5852] mb-1">이메일</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5C5852] mb-1">
                    비밀번호 (6자 이상)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={72}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
                  />
                </div>
                {(meState.likedArtworkIds.length > 0 || meState.collections.length > 0) && (
                  <label className="flex items-start gap-2 pt-1 text-xs text-[#5C5852] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={migrateGuestData}
                      onChange={(e) => setMigrateGuestData(e.target.checked)}
                      className="mt-0.5 accent-[#141413]"
                    />
                    <span>
                      현재 시연 세션의 좋아요({meState.likedArtworkIds.length}점)·컬렉션(
                      {meState.collections.length}개)을 새 DB 계정으로 함께 저장
                    </span>
                  </label>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{submitting ? '생성 중...' : '개인 DB 계정 생성 및 저장 시작'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-3">
                <div>
                  <label className="block text-xs text-[#5C5852] mb-1">이메일</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#5C5852] mb-1">비밀번호</label>
                  <input
                    type="password"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#E4DFD5] text-[#141413] focus:outline-none focus:border-[#141413]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-medium bg-[#141413] text-[#FBF9F5] hover:bg-[#2A2927] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{submitting ? '확인 중...' : '개인 계정 로그인'}</span>
                </button>
              </form>
            )}
          </div>
        )}

        {/* Developer Diagnostics Access (Moved out of Main Nav) */}
        <div className="mt-7 pt-5 border-t border-[#E4DFD5] flex items-center justify-between">
          <span className="text-[11px] text-[#8A847B]">개발자용 설정</span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenDeveloperConnection();
            }}
            className="inline-flex items-center gap-1.5 text-xs text-[#5C5852] hover:text-[#141413] underline underline-offset-4 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>TiDB 연결 상태 확인</span>
          </button>
        </div>
      </div>
    </div>
  );
};
