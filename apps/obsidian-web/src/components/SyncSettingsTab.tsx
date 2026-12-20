import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  ExternalLink,
  FolderCog,
  Loader2,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { ThemeMode, TimezoneMode } from '../types';
import {
  checkForPwaUpdate,
  getAppVersionInfo,
  getPwaState,
  REDIRECT_BLOCKED_MESSAGE,
  subscribePwaState,
  type PwaUpdateStage,
} from '../lib/pwaUpdate';
import { useVault } from '../hooks/useVault';
import {
  copyText,
  isLoginRequiredPendingOp,
  pendingQueueLabel,
} from '../lib/pendingExport';

export const GATED_HOME_SCREEN_HINT =
  '홈 화면 아이콘은 Chrome 메뉴(⋮) → "홈 화면에 추가"로 만들 수 있습니다. 바로가기로 열리므로 실행할 때 인터넷 연결과 Cursor 로그인이 필요합니다. 이미 받아 둔 노트는 기기(IndexedDB)에 그대로 남습니다.';

export const CURSOR_APPS_URL = 'https://cursor.com';
export const STATIC_HOST_UNAVAILABLE_MESSAGE =
  '이 주소(GitHub Pages)에서는 Cursor ID 로그인이 동작하지 않습니다. Cursor Apps에 게시된 앱 주소로 열어야 자동 연결됩니다.';
export const UNAUTHORIZED_RELOAD_TOAST =
  '페이지를 새로고침하여 Cursor ID 로그인 화면으로 이동합니다.';

export function triggerGateLoginReload(
  pushToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void,
  reload: () => void = () => window.location.reload(),
  schedule: (fn: () => void, ms: number) => void = (fn, ms) => {
    window.setTimeout(fn, ms);
  },
): void {
  pushToast(UNAUTHORIZED_RELOAD_TOAST, 'info');
  schedule(reload, 350);
}

export const SyncSettingsTab: React.FC = () => {
  const {
    config,
    authSource,
    serverConfigured,
    serverStatusState,
    viewerName,
    isConnected,
    isOnline,
    isSyncing,
    lastSyncAt,
    pendingOps,
    treeEntries,
    updateConfig,
    disconnectPat,
    refreshServerStatus,
    syncNow,
    setActiveConflict,
    getCacheStats,
    pushToast,
    noteRevision,
    exportPendingOps,
    resetAppCachesPreservingQueue,
    resetLocalVaultData,
  } = useVault();

  const [checkingServer, setCheckingServer] = useState(false);
  const [showAdvancedPaths, setShowAdvancedPaths] = useState(false);
  const [cacheStats, setCacheStats] = useState({ notes: 0, assets: 0, assetBytes: 0 });
  const [pwaState, setPwaState] = useState(() => getPwaState());
  const [updateStage, setUpdateStage] = useState<PwaUpdateStage | null>(null);
  const [updateFeedback, setUpdateFeedback] = useState<{
    tone: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const appVersion = getAppVersionInfo();

  useEffect(() => subscribePwaState(setPwaState), []);

  useEffect(() => {
    void getCacheStats().then(setCacheStats);
  }, [getCacheStats, noteRevision, isConnected]);

  const handleCheckServerConnection = async () => {
    setCheckingServer(true);
    try {
      const state = await refreshServerStatus();
      if (state === 'configured') {
        pushToast('Cursor ID 연결 확인! Vault를 동기화합니다.', 'success');
        await syncNow(true);
      } else if (state === 'unauthorized' || state === 'sign_in_required') {
        triggerGateLoginReload(pushToast);
      } else {
        pushToast(STATIC_HOST_UNAVAILABLE_MESSAGE, 'warning');
      }
    } finally {
      setCheckingServer(false);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Primary Connection Card: Cursor ID Sign-in */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--ink)]">Cursor ID 로그인</h2>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
              authSource === 'server'
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : authSource === 'pat'
                  ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                  : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
            }`}
          >
            {serverStatusState === 'sign_in_required' || serverStatusState === 'unauthorized' ? (
              <>
                <CloudOff className="h-3.5 w-3.5" />
                로그인 필요
              </>
            ) : authSource === 'server' ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                자동 연결됨 ({config.owner}/{config.repo})
              </>
            ) : authSource === 'pat' ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                연결됨 ({config.owner}/{config.repo})
              </>
            ) : (
              <>
                <CloudOff className="h-3.5 w-3.5" />
                샘플 모드
              </>
            )}
          </span>
        </div>

        {serverConfigured ? (
          <div className="mt-3 rounded-xl bg-emerald-500/8 p-3 text-xs leading-relaxed text-[var(--ink)]">
            <p>
              <strong>{viewerName ? `${viewerName}님` : 'Cursor ID'}</strong>으로 로그인되어{' '}
              <code className="font-mono">
                {config.owner}/{config.repo}
              </code>{' '}
              ({config.branch} / <code className="font-mono">{config.vaultRoot}/</code>)에 자동
              연결되어 있습니다.
            </p>
            <p className="mt-1 text-[var(--muted)]">
              폰·노트북 어디서나 Cursor ID 로그인만으로 바로 Vault를 읽고 편집할 수 있습니다.
            </p>
          </div>
        ) : authSource === 'pat' ? (
          <div className="mt-3 space-y-2.5 rounded-xl bg-blue-500/8 p-3 text-xs leading-relaxed text-[var(--ink)]">
            <p>
              기존 저장된 설정으로{' '}
              <code className="font-mono">
                {config.owner}/{config.repo}
              </code>{' '}
              ({config.branch} / <code className="font-mono">{config.vaultRoot}/</code>)에 연결되어
              있습니다.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {serverStatusState === 'unavailable' ? (
                <a
                  href={CURSOR_APPS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Cursor Apps 열기 (cursor.com)
                </a>
              ) : serverStatusState === 'unauthorized' ? (
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => triggerGateLoginReload(pushToast)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Cursor ID 로그인 (새로고침)
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingServer || !isOnline}
                  onClick={() => void handleCheckServerConnection()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
                >
                  {checkingServer ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  연결 환경 확인
                </button>
              )}
              <button
                type="button"
                onClick={() => void disconnectPat()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/8 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-500/15 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                연결 해제
              </button>
            </div>
          </div>
        ) : serverStatusState === 'unavailable' ? (
          <div className="mt-3 space-y-2.5 rounded-xl bg-amber-500/8 p-3 text-xs leading-relaxed text-[var(--ink)]">
            <p>
              현재 <strong>샘플 모드</strong>로 보고 있습니다.
            </p>
            <p className="text-[var(--muted)]">{STATIC_HOST_UNAVAILABLE_MESSAGE}</p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                href={CURSOR_APPS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Cursor Apps 열기 (cursor.com)
              </a>
            </div>
          </div>
        ) : serverStatusState === 'unauthorized' || serverStatusState === 'sign_in_required' ? (
          <div className="mt-3 space-y-2.5 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs leading-relaxed text-[var(--muted)]">
            <p>
              Cursor ID 로그인이 만료되었거나 필요합니다. 미전송 노트는 기기에 남아 있습니다.
              아래 <strong className="text-[var(--ink)]">다시 로그인</strong>을 누르면 로그인 화면으로
              이동하고, 로그인 후 이 앱으로 돌아와 대기 큐를 다시 커밋합니다. 실제{' '}
              <code className="font-mono text-[var(--ink)]">
                {config.owner}/{config.repo}
              </code>{' '}
              Vault가 자동 연결됩니다.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => triggerGateLoginReload(pushToast)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
              >
                <LogIn className="h-3.5 w-3.5" />
                다시 로그인
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs leading-relaxed text-[var(--muted)]">
            <p>
              현재 <strong className="text-[var(--ink)]">샘플 모드</strong>로 보고 있습니다.
              온라인 상태에서 연결 환경을 확인하면 Cursor Apps 게시 주소인지 판별해 안내합니다.
              (GitHub Pages 정적 주소에서는 Cursor ID 로그인이 동작하지 않습니다.)
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={checkingServer || !isOnline}
                onClick={() => void handleCheckServerConnection()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
              >
                {checkingServer ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                연결 환경 확인
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Sync & Local Cache Status Card */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">동기화 · 로컬 캐시 상태</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              온라인에서 주요 노트와 바우처가 자동으로 캐시되며, 오프라인에서도 읽기·검색·편집할 수 있습니다.
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[var(--surface-subtle)] p-3 text-center">
          <div>
            <div className="font-mono text-base font-bold text-[var(--ink)]">
              {treeEntries.length.toLocaleString()}
            </div>
            <div className="text-[11px] text-[var(--muted)]">전체 인덱스</div>
          </div>
          <div>
            <div className="font-mono text-base font-bold text-[var(--ink)]">{cacheStats.notes}</div>
            <div className="text-[11px] text-[var(--muted)]">캐시된 노트</div>
          </div>
          <div>
            <div className="font-mono text-base font-bold text-[var(--ink)]">
              {cacheStats.assets}개
              <span className="ml-1 text-xs font-normal text-[var(--muted)]">
                ({(cacheStats.assetBytes / (1024 * 1024)).toFixed(1)}MB)
              </span>
            </div>
            <div className="text-[11px] text-[var(--muted)]">캐시된 파일</div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isConnected || !isOnline || isSyncing}
            onClick={() => void syncNow(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            인덱스 · 큐 동기화
          </button>
          <button
            type="button"
            onClick={() => void resetAppCachesPreservingQueue()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]"
          >
            앱 캐시·워커만 초기화 (대기 큐 보존)
          </button>
          <button
            type="button"
            onClick={() => void resetLocalVaultData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/8 px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-500/15 dark:text-red-400"
          >
            로컬 데이터 전체 초기화
          </button>
        </div>

        {lastSyncAt && (
          <p className="mt-2 font-mono text-[11px] text-[var(--muted)]">
            마지막 동기화: {new Date(lastSyncAt).toLocaleString('ko-KR')}
          </p>
        )}
      </section>

      {/* Pending Queue & Conflicts */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--ink)]">
            오프라인 대기 큐 ({pendingOps.length})
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {pendingOps.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void exportPendingOps('markdown')}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]"
                >
                  Markdown 내보내기
                </button>
                <button
                  type="button"
                  onClick={() => void exportPendingOps('json')}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]"
                >
                  JSON 내보내기
                </button>
              </>
            )}
            {pendingOps.length > 0 && isConnected && isOnline && (
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => void syncNow(false)}
                className="rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)]"
              >
                모두 커밋
              </button>
            )}
          </div>
        </div>

        {pendingOps.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--muted)]">
            대기 중인 변경사항이 없습니다. 모든 편집이 동기화된 상태입니다.
          </p>
        ) : (
          <div className="mt-2.5 space-y-2">
            {pendingOps.map((op) => (
              <div
                key={op.path}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[var(--ink)]" title={op.path}>
                    {op.path}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                    {pendingQueueLabel(op)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      void copyText(op.content).then(
                        () => pushToast(`${op.path.split('/').pop()} 본문을 복사했습니다.`, 'success'),
                        () => pushToast('본문을 복사하지 못했습니다.', 'error'),
                      );
                    }}
                    className="rounded-lg border border-[var(--border)] px-2 py-1 text-[11px] font-semibold text-[var(--ink)]"
                  >
                    복사
                  </button>
                  {op.status === 'conflict' ? (
                    <button
                      type="button"
                      onClick={() => setActiveConflict(op)}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      충돌 해결
                    </button>
                  ) : isLoginRequiredPendingOp(op) ? (
                    <button
                      type="button"
                      onClick={() => triggerGateLoginReload(pushToast)}
                      className="rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                    >
                      다시 로그인
                    </button>
                  ) : (
                    <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      {pendingQueueLabel(op)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Preferences */}
      <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-base font-bold text-[var(--ink)]">화면 · 타임존 설정</h2>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="font-medium text-[var(--muted)]">테마</span>
            <select
              value={config.theme}
              onChange={(e) => void updateConfig({ theme: e.target.value as ThemeMode })}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--ink)]"
            >
              <option value="system">시스템 설정 따르기</option>
              <option value="light">라이트 모드</option>
              <option value="dark">다크 모드</option>
            </select>
          </label>

          <label className="block text-xs">
            <span className="font-medium text-[var(--muted)]">오늘 날짜 · Quick Log 시각 기준</span>
            <select
              value={config.timezone}
              onChange={(e) => void updateConfig({ timezone: e.target.value as TimezoneMode })}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--ink)]"
            >
              <option value="auto">기기 로컬 타임존 자동 (추천)</option>
              <option value="Europe/London">런던 (Europe/London · GMT)</option>
              <option value="Asia/Seoul">서울 (Asia/Seoul · KST)</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={() => setShowAdvancedPaths((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
        >
          <FolderCog className="h-3.5 w-3.5" />
          Vault 폴더 경로 고급 설정 {showAdvancedPaths ? '접기' : '열기'}
        </button>

        {showAdvancedPaths && (
          <div className="grid gap-2.5 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs sm:grid-cols-2">
            <label className="block">
              <span className="text-[var(--muted)]">하루기록 폴더</span>
              <input
                type="text"
                value={config.dailyFolder}
                onChange={(e) => void updateConfig({ dailyFolder: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="text-[var(--muted)]">할 일 폴더</span>
              <input
                type="text"
                value={config.tasksFolder}
                onChange={(e) => void updateConfig({ tasksFolder: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="text-[var(--muted)]">영국여행 폴더</span>
              <input
                type="text"
                value={config.tripFolder}
                onChange={(e) => void updateConfig({ tripFolder: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="text-[var(--muted)]">공개 일정표 링크</span>
              <input
                type="url"
                value={config.publicScheduleUrl}
                onChange={(e) => void updateConfig({ publicScheduleUrl: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
              />
            </label>
          </div>
        )}
      </section>

      {/* PWA App Update Card */}
      <section className="space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">설치된 앱 업데이트 (PWA)</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {pwaState.blockedByRedirect
                ? '이 주소에서는 서비스 워커를 등록할 수 없어 자동 업데이트가 되지 않습니다. 아래 버튼으로 새로고침하면 최신 버전이 적용됩니다. (오프라인 저장 노트는 유지됩니다)'
                : '앱을 지우지 않아도 자동으로 새 버전을 받아옵니다. 바로 적용하려면 아래 버튼을 누르세요. (오프라인 저장 노트는 유지됩니다)'}
            </p>
          </div>
          {pwaState.blockedByRedirect ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              온라인 전용 (로그인 게이트)
            </span>
          ) : pwaState.registrationError ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-500/12 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300">
              서비스 워커 등록 실패
            </span>
          ) : pwaState.needRefresh ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              새 버전 있음
            </span>
          ) : pwaState.offlineReady ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              오프라인 준비됨
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs">
          <span className="font-medium text-[var(--muted)]">현재 앱 버전</span>
          <span className="font-mono font-semibold text-[var(--ink)]">{appVersion.display}</span>
        </div>

        {pwaState.blockedByRedirect ? (
          <div className="space-y-1.5 rounded-xl bg-amber-500/8 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
            <p>{REDIRECT_BLOCKED_MESSAGE}</p>
            <p className="text-[var(--muted)]">{GATED_HOME_SCREEN_HINT}</p>
            {pwaState.registrationError && (
              <p className="break-all font-mono text-[10px] text-[var(--muted)]">
                {pwaState.registrationError}
              </p>
            )}
          </div>
        ) : pwaState.registrationError ? (
          <p className="rounded-xl bg-red-500/8 px-3 py-2 text-xs leading-relaxed text-red-700 dark:text-red-300">
            서비스 워커 등록 실패: {pwaState.registrationError}
            <span className="mt-0.5 block text-[var(--muted)]">
              아래 업데이트 버튼을 누르면 등록을 다시 시도합니다.
            </span>
          </p>
        ) : pwaState.registering ? (
          <p className="text-xs text-[var(--muted)]">서비스 워커 등록 중…</p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={updateStage !== null}
            onClick={async () => {
              setUpdateFeedback(null);
              if (pwaState.blockedByRedirect) {
                setUpdateStage('activating');
                window.location.reload();
                return;
              }
              setUpdateStage('checking');
              try {
                const res = await checkForPwaUpdate({
                  onProgress: (stage) => setUpdateStage(stage),
                });
                if (res.status === 'updating') {
                  setUpdateFeedback({
                    tone: 'success',
                    text: '새 버전을 적용하고 새로고침합니다...',
                  });
                } else if (res.status === 'up-to-date') {
                  setUpdateFeedback({
                    tone: 'info',
                    text: `이미 최신 버전입니다 (${appVersion.display}).`,
                  });
                  pushToast('이미 최신 버전입니다.', 'info');
                } else if (res.status === 'offline') {
                  setUpdateFeedback({
                    tone: 'warning',
                    text: '오프라인 상태라 업데이트를 확인할 수 없습니다.',
                  });
                  pushToast('오프라인 상태라 업데이트를 확인할 수 없습니다.', 'warning');
                } else if (res.status === 'blocked-by-redirect') {
                  setUpdateFeedback({ tone: 'warning', text: res.message });
                } else if (res.status === 'unsupported') {
                  setUpdateFeedback({
                    tone: 'info',
                    text: '이 브라우저에서는 서비스 워커를 지원하지 않아 PWA 업데이트를 확인할 수 없습니다.',
                  });
                } else {
                  setUpdateFeedback({
                    tone: 'error',
                    text: res.message,
                  });
                  pushToast(res.message, 'error');
                }
              } finally {
                setUpdateStage(null);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] active:scale-[0.98] disabled:opacity-50"
          >
            {updateStage !== null ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-[var(--accent)]" />
            )}
            {updateStage === 'checking'
              ? '업데이트 확인 중...'
              : updateStage === 'downloading'
                ? '새 버전 다운로드 중...'
                : updateStage === 'activating'
                  ? '새 버전 적용 중...'
                  : pwaState.blockedByRedirect
                    ? '새로고침해서 최신 버전 받기'
                    : '지금 업데이트 확인 및 새로고침'}
          </button>
        </div>

        {updateFeedback && (
          <p
            className={`text-xs ${
              updateFeedback.tone === 'error'
                ? 'text-red-600 dark:text-red-400'
                : updateFeedback.tone === 'warning'
                  ? 'text-amber-700 dark:text-amber-300'
                  : updateFeedback.tone === 'success'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-[var(--muted)]'
            }`}
          >
            {updateFeedback.text}
          </p>
        )}
      </section>
    </div>
  );
};
