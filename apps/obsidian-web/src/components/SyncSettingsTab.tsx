import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  ExternalLink,
  Eye,
  EyeOff,
  FolderCog,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { ThemeMode, TimezoneMode } from '../types';
import { testRepositoryConnection } from '../lib/github';
import {
  checkForPwaUpdate,
  getAppVersionInfo,
  getPwaState,
  subscribePwaState,
  type PwaUpdateStage,
} from '../lib/pwaUpdate';
import { useVault } from '../hooks/useVault';

const APP_SECRETS_URL = 'https://cursor.com/dashboard/apps/security/secrets';

export const SyncSettingsTab: React.FC = () => {
  const {
    config,
    authSource,
    serverConfigured,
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
  } = useVault();

  const [owner, setOwner] = useState(config.owner);
  const [repo, setRepo] = useState(config.repo);
  const [branch, setBranch] = useState(config.branch);
  const [vaultRoot, setVaultRoot] = useState(config.vaultRoot);
  const [pat, setPat] = useState(config.pat);
  const [showPat, setShowPat] = useState(false);
  const [showManualPat, setShowManualPat] = useState(authSource === 'pat');
  const [testing, setTesting] = useState(false);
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
    setOwner(config.owner);
    setRepo(config.repo);
    setBranch(config.branch);
    setVaultRoot(config.vaultRoot);
    setPat(config.pat);
  }, [config.owner, config.repo, config.branch, config.vaultRoot, config.pat]);

  useEffect(() => {
    void getCacheStats().then(setCacheStats);
  }, [getCacheStats, noteRevision, isConnected]);

  const handleCheckServerSecret = async () => {
    setCheckingServer(true);
    try {
      const ok = await refreshServerStatus();
      if (ok) {
        pushToast('Cursor App Secret 연결 확인! Vault를 동기화합니다.', 'success');
        await syncNow(true);
      } else {
        pushToast('아직 OBSIDIAN_VAULT_TOKEN 시크릿이 등록되지 않았습니다.', 'warning');
      }
    } finally {
      setCheckingServer(false);
    }
  };

  const handleManualConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPat = pat.trim();
    if (!cleanedPat) {
      pushToast('GitHub Fine-grained PAT를 입력해 주세요.', 'warning');
      return;
    }

    const candidate = {
      ...config,
      owner: owner.trim() || 'mkk4726',
      repo: repo.trim() || 'obsidian-vault',
      branch: branch.trim() || 'main',
      vaultRoot: vaultRoot.trim().replace(/^\/+|\/+$/g, ''),
      pat: cleanedPat,
    };

    setTesting(true);
    try {
      const info = await testRepositoryConnection(candidate, false);
      await updateConfig(candidate);
      pushToast(`연결 성공: ${info.fullName} (${info.private ? '비공개' : '공개'})`, 'success');
      await syncNow(true);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'GitHub 연결 실패 — 토큰 권한을 확인하세요.', 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Primary Connection Card: Cursor Sign-in + App Secret */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--ink)]">Cursor 로그인 자동 연결</h2>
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
            {authSource === 'server' ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                자동 연결됨 ({config.owner}/{config.repo})
              </>
            ) : authSource === 'pat' ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                브라우저 PAT 연결됨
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
              <strong>{viewerName ? `${viewerName}님` : 'Cursor 계정'}</strong>으로 로그인되어{' '}
              <code className="font-mono">
                {config.owner}/{config.repo}
              </code>{' '}
              ({config.branch} / <code className="font-mono">{config.vaultRoot}/</code>)에 서버
              프록시로 안전하게 연결되어 있습니다.
            </p>
            <p className="mt-1 text-[var(--muted)]">
              GitHub 토큰은 브라우저로 내려가지 않으며, 폰·노트북 어디서나 Cursor 로그인만으로 바로
              사용할 수 있습니다.
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs leading-relaxed text-[var(--muted)]">
            <p>
              <strong className="text-[var(--ink)]">OBSIDIAN_VAULT_TOKEN</strong> 시크릿을 Cursor
              앱 시크릿에 한 번만 등록하면, 이후에는 모든 기기에서 토큰 입력 없이 Cursor 로그인만으로{' '}
              <code className="font-mono text-[var(--ink)]">mkk4726/obsidian-vault</code>가 자동
              연결됩니다.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                href={APP_SECRETS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95"
              >
                Apps &gt; App Secrets 열기
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                disabled={checkingServer || !isOnline}
                onClick={() => void handleCheckServerSecret()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
              >
                {checkingServer ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                연결 상태 다시 확인
              </button>
            </div>
          </div>
        )}

        {/* Optional Collapsible Manual Browser PAT Fallback */}
        {!serverConfigured && (
          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <button
              type="button"
              onClick={() => setShowManualPat((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
            >
              {showManualPat ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <KeyRound className="h-3.5 w-3.5" />
              대안: 이 브라우저에 직접 GitHub PAT 입력하기
            </button>

            {showManualPat && (
              <form onSubmit={(e) => void handleManualConnect(e)} className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <label className="block text-xs">
                    <span className="font-medium text-[var(--muted)]">Owner</span>
                    <input
                      type="text"
                      value={owner}
                      onChange={(e) => setOwner(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-xs text-[var(--ink)]"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-[var(--muted)]">Repo</span>
                    <input
                      type="text"
                      value={repo}
                      onChange={(e) => setRepo(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-xs text-[var(--ink)]"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-[var(--muted)]">Branch</span>
                    <input
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-xs text-[var(--ink)]"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-[var(--muted)]">Vault 루트</span>
                    <input
                      type="text"
                      value={vaultRoot}
                      onChange={(e) => setVaultRoot(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-xs text-[var(--ink)]"
                    />
                  </label>
                </div>

                <label className="block text-xs">
                  <span className="font-medium text-[var(--muted)]">
                    Fine-grained Personal Access Token (로컬 브라우저 전용)
                  </span>
                  <div className="relative mt-1">
                    <input
                      type={showPat ? 'text' : 'password'}
                      value={pat}
                      onChange={(e) => setPat(e.target.value)}
                      placeholder="github_pat_..."
                      autoComplete="off"
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] py-2 pl-3 pr-10 font-mono text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPat((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--ink)]"
                      aria-label="토큰 표시 전환"
                    >
                      {showPat ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={testing}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {testing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Cloud className="h-3.5 w-3.5" />
                    )}
                    PAT 연결 테스트 & 동기화
                  </button>

                  {config.pat.trim() && (
                    <button
                      type="button"
                      onClick={() => void disconnectPat()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/8 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-500/15 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      저장된 PAT 삭제
                    </button>
                  )}
                </div>
              </form>
            )}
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
                  <div className="truncate font-semibold text-[var(--ink)]">
                    {op.path.split('/').pop()}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                    {op.errorMessage || op.commitMessage}
                  </div>
                </div>
                {op.status === 'conflict' ? (
                  <button
                    type="button"
                    onClick={() => setActiveConflict(op)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    충돌 해결
                  </button>
                ) : (
                  <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                    {op.status}
                  </span>
                )}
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
              앱을 지우지 않아도 자동으로 새 버전을 받아옵니다. 바로 적용하려면 아래 버튼을 누르세요. (오프라인 저장 노트는 유지됩니다)
            </p>
          </div>
          {pwaState.needRefresh ? (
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={updateStage !== null}
            onClick={async () => {
              setUpdateFeedback(null);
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
                } else if (res.status === 'unsupported') {
                  setUpdateFeedback({
                    tone: 'info',
                    text: '이 환경에서는 PWA 서비스 워커가 비활성화되어 있습니다.',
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
