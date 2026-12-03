import React from 'react';
import { Check, AlertCircle, RefreshCw, ShieldCheck, Database } from 'lucide-react';
import type { HealthResponse } from '../types/artchive';

interface ConnectionGuideProps {
  health: HealthResponse | null;
  loading: boolean;
  onRetry: () => void;
  onBackToExplore?: () => void;
}

const REQUIRED_ENV_SPECS: {
  key: keyof HealthResponse['envStatus'];
  description: string;
  example: string;
}[] = [
  { key: 'TIDB_HOST', description: 'TiDB Cloud Serverless 클러스터 호스트 주소', example: 'gateway01.ap-northeast-1.prod.aws.tidbcloud.com' },
  { key: 'TIDB_PORT', description: 'TiDB Cloud TLS 포트 (미입력 시 기본값 4000)', example: '4000' },
  { key: 'TIDB_USER', description: '데이터베이스 읽기 전용 사용자 계정', example: 'xxxxxxxx.root' },
  { key: 'TIDB_PASSWORD', description: '서버 환경변수로만 관리되는 접속 비밀번호', example: '••••••••' },
  { key: 'TIDB_DATABASE', description: '기존 구축된 데이터베이스 이름', example: 'artchive' },
];

const EXISTING_SCHEMA_ITEMS = [
  { group: '작품 및 메타데이터 테이블', names: 'museum · artist · art_style · artwork' },
  { group: '색감 및 감정 분석 테이블', names: 'emotion · artwork_emotion · artwork_color · artwork_color_stats' },
  { group: '개인화 및 컬렉션 테이블 (인증 연동 예정)', names: 'users · user_feedback · collection · collection_artwork' },
  { group: '데이터베이스 VIEW', names: 'artwork_emotion_ratio · user_preference' },
];

export const ConnectionGuide: React.FC<ConnectionGuideProps> = ({
  health,
  loading,
  onRetry,
  onBackToExplore,
}) => {
  const isConnected = health?.connected === true;

  return (
    <section className="max-w-[1040px] mx-auto px-4 sm:px-8 py-10 sm:py-16">
      <div className="border-b border-[#E4DFD5] pb-8 mb-10">
        <p className="text-xs tracking-widest text-[#6B6861] mb-3">
          TIDB CLOUD · READ-ONLY ARCHIVE CONNECTION
        </p>
        <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#141413] tracking-tight mb-4">
          {isConnected
            ? 'TiDB Cloud 아카이브 데이터베이스가 연결되었습니다'
            : 'TiDB Cloud 데이터베이스 연결 설정 안내'}
        </h1>
        <p className="text-sm sm:text-base text-[#5C5852] max-w-2xl leading-relaxed">
          {isConnected
            ? 'TLS 인증서 검증이 활성화된 읽기 전용 연결을 통해 기존 artchive 데이터베이스의 실제 소장품 데이터를 조회하고 있습니다.'
            : 'ARTCHIVE는 가짜 작품 데이터나 임의의 감정·색감 수치를 생성하지 않습니다. 기존에 구축된 TiDB Cloud artchive 데이터베이스의 접속 정보를 서버 환경변수로 설정하면 실제 작품 탐색이 시작됩니다.'}
        </p>
      </div>

      {/* Live /api/health Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-12">
        <div className="lg:col-span-7 border border-[#E4DFD5] bg-[#FFFFFF] p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4 border-b border-[#E4DFD5] pb-4 mb-6">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-[#141413]" />
              <h2 className="text-base font-semibold text-[#141413]">
                서버 환경변수 및 /api/health 상태
              </h2>
            </div>
            <button
              type="button"
              onClick={onRetry}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-[#FBF9F5] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? '확인 중...' : '연결 다시 확인'}</span>
            </button>
          </div>

          <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#5C5852]">
            <span>
              연결 상태:{' '}
              <strong className="text-[#141413]">
                {isConnected
                  ? '정상 연결됨'
                  : health?.configured
                    ? '연결 오류'
                    : '환경변수 미입력'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              TLS 검증:{' '}
              <strong className="text-[#141413]">
                {health?.tlsVerified !== false ? '활성화 (TLSv1.2+)' : '비활성'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              조회 모드: <strong className="text-[#141413]">읽기 전용 (SELECT)</strong>
            </span>
          </div>

          {health?.error && (
            <div className="mb-6 p-4 border border-[#8C3B2B]/40 bg-[#F4F0E8] text-xs text-[#8C3B2B] flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold mb-1">데이터베이스 연결 실패</p>
                <p>{health.error}</p>
              </div>
            </div>
          )}

          <div className="divide-y divide-[#E4DFD5]">
            {REQUIRED_ENV_SPECS.map((spec) => {
              const isSet = health?.envStatus?.[spec.key] ?? false;
              const isPortOptional = spec.key === 'TIDB_PORT' && !isSet;
              return (
                <div key={spec.key} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <code className="font-mono-tabular text-xs font-medium text-[#141413]">
                        {spec.key}
                      </code>
                    </div>
                    <p className="text-xs text-[#5C5852] mt-1">{spec.description}</p>
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5 text-xs">
                    {isSet ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#141413]" />
                        <span className="font-medium text-[#141413]">설정됨</span>
                      </>
                    ) : isPortOptional ? (
                      <span className="text-[#6B6861]">기본값 4000</span>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 text-[#8C3B2B]" />
                        <span className="font-medium text-[#8C3B2B]">미입력</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right column: Setup instructions & Live counts */}
        <div className="lg:col-span-5 space-y-6">
          {isConnected && health?.counts ? (
            <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 sm:p-8">
              <h2 className="text-base font-semibold text-[#141413] border-b border-[#E4DFD5] pb-4 mb-5">
                실시간 아카이브 현황
              </h2>
              <dl className="grid grid-cols-2 gap-y-5 gap-x-4">
                <div>
                  <dt className="text-xs text-[#6B6861]">소장 작품</dt>
                  <dd className="font-mono-tabular text-2xl font-medium text-[#141413] mt-1">
                    {health.counts.artworks.toLocaleString('ko-KR')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B6861]">작가 레코드</dt>
                  <dd className="font-mono-tabular text-2xl font-medium text-[#141413] mt-1">
                    {health.counts.artists.toLocaleString('ko-KR')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B6861]">미술관</dt>
                  <dd className="font-mono-tabular text-2xl font-medium text-[#141413] mt-1">
                    {health.counts.museums.toLocaleString('ko-KR')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B6861]">미술 사조</dt>
                  <dd className="font-mono-tabular text-2xl font-medium text-[#141413] mt-1">
                    {health.counts.styles.toLocaleString('ko-KR')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B6861]">감정 관계</dt>
                  <dd className="font-mono-tabular text-2xl font-medium text-[#141413] mt-1">
                    {health.counts.emotions.toLocaleString('ko-KR')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B6861]">컬러 팔레트</dt>
                  <dd className="font-mono-tabular text-2xl font-medium text-[#141413] mt-1">
                    {health.counts.colors.toLocaleString('ko-KR')}
                  </dd>
                </div>
              </dl>
              {onBackToExplore && (
                <button
                  type="button"
                  onClick={onBackToExplore}
                  className="mt-7 w-full py-2.5 px-4 bg-[#141413] text-[#FBF9F5] text-xs font-medium hover:bg-[#2A2927] transition-colors cursor-pointer"
                >
                  작품 탐색으로 이동
                </button>
              )}
            </div>
          ) : (
            <div className="border border-[#E4DFD5] bg-[#F4F0E8] p-6 sm:p-8">
              <div className="flex items-center gap-2 mb-4">
                <ShieldCheck className="w-4 h-4 text-[#141413]" />
                <h2 className="text-base font-semibold text-[#141413]">연결 방법</h2>
              </div>
              <ol className="space-y-3 text-xs sm:text-sm text-[#5C5852] leading-relaxed list-decimal list-inside">
                <li>
                  실행 환경의 <strong className="text-[#141413]">Secrets (환경변수)</strong> 설정에서{' '}
                  <code className="font-mono-tabular text-xs text-[#141413]">TIDB_HOST</code>,{' '}
                  <code className="font-mono-tabular text-xs text-[#141413]">TIDB_PORT</code>,{' '}
                  <code className="font-mono-tabular text-xs text-[#141413]">TIDB_USER</code>,{' '}
                  <code className="font-mono-tabular text-xs text-[#141413]">TIDB_PASSWORD</code>,{' '}
                  <code className="font-mono-tabular text-xs text-[#141413]">TIDB_DATABASE</code> 값을 등록합니다.
                </li>
                <li>
                  서버는 클라이언트 브라우저로 접속 정보를 절대 노출하지 않으며, 백엔드{' '}
                  <code className="font-mono-tabular text-xs text-[#141413]">mysql2/promise</code> 풀을 통해 TLS 인증서를 검증합니다.
                </li>
                <li>
                  설정 반영 후 좌측 상단의 <strong className="text-[#141413]">연결 다시 확인</strong> 버튼을 누르면 즉시 작품 탐색 화면이 열립니다.
                </li>
              </ol>
            </div>
          )}

          <div className="border border-[#E4DFD5] bg-[#FFFFFF] p-6 sm:p-8">
            <h2 className="text-sm font-semibold text-[#141413] border-b border-[#E4DFD5] pb-3 mb-4">
              연동 대상 기존 스키마 (artchive)
            </h2>
            <div className="space-y-3.5">
              {EXISTING_SCHEMA_ITEMS.map((item) => (
                <div key={item.group}>
                  <p className="text-xs font-medium text-[#141413]">{item.group}</p>
                  <p className="font-mono-tabular text-[11px] text-[#6B6861] mt-0.5 leading-relaxed">
                    {item.names}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
