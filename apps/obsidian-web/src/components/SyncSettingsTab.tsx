import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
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
import { useVault } from '../hooks/useVault';

export const SyncSettingsTab: React.FC = () => {
  const {
    config,
    isConnected,
    isOnline,
    isSyncing,
    lastSyncAt,
    pendingOps,
    offlinePack,
    treeEntries,
    updateConfig,
    disconnectVault,
    syncNow,
    startOfflinePack,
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
  const [testing, setTesting] = useState(false);
  const [includeVouchers, setIncludeVouchers] = useState(true);
  const [showAdvancedPaths, setShowAdvancedPaths] = useState(false);
  const [cacheStats, setCacheStats] = useState({ notes: 0, assets: 0, assetBytes: 0 });

  useEffect(() => {
    setOwner(config.owner);
    setRepo(config.repo);
    setBranch(config.branch);
    setVaultRoot(config.vaultRoot);
    setPat(config.pat);
  }, [config.owner, config.repo, config.branch, config.vaultRoot, config.pat]);

  useEffect(() => {
    void getCacheStats().then(setCacheStats);
  }, [getCacheStats, noteRevision, offlinePack.active, isConnected]);

  const handleConnect = async (e: React.FormEvent) => {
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
      const info = await testRepositoryConnection(candidate);
      await updateConfig(candidate);
      pushToast(`연결 성공: ${info.fullName} (${info.private ? '비공개' : '공개'})`, 'success');
      await syncNow(true);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'GitHub 연결 실패 — 토큰 권한을 확인하세요.', 'error');
    } finally {
      setTesting(false);
    }
  };

  const progressPct =
    offlinePack.total > 0 ? Math.min(100, Math.round((offlinePack.done / offlinePack.total) * 100)) : 0;

  return (
    <div className="space-y-4 pb-8">
      {/* Connection Card */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--ink)]">GitHub Vault 연결</h2>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
              isConnected
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isConnected ? (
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

        <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs leading-relaxed text-[var(--muted)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
          <span>
            토큰은 이 브라우저의 로컬 저장소(IndexedDB)에만 저장되며, 오직{' '}
            <code className="font-mono text-[var(--ink)]">api.github.com</code>과 직접 통신합니다.
            GitHub Fine-grained PAT에서 <strong className="text-[var(--ink)]">obsidian-vault 1개 레포</strong>의{' '}
            <strong className="text-[var(--ink)]">Contents (Read and write)</strong> 권한만 부여해 발급하세요.
          </span>
        </p>

        <form onSubmit={(e) => void handleConnect(e)} className="mt-3 space-y-3">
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
            <span className="font-medium text-[var(--muted)]">Fine-grained Personal Access Token</span>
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
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
              연결 테스트 & 동기화
            </button>

            {isConnected && (
              <button
                type="button"
                onClick={() => void disconnectVault()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/8 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-500/15 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                연결 해제
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Offline Pack Card */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">오프라인 팩 (런던 지하철 · 비행기 모드)</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              영국여행 전체 노트 + 최근 30일 하루기록 + 이번 달 할 일을 IndexedDB에 미리 저장합니다.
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
            <div className="text-[11px] text-[var(--muted)]">캐시된 바우처</div>
          </div>
        </div>

        <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
          <input
            type="checkbox"
            checked={includeVouchers}
            onChange={(e) => setIncludeVouchers(e.target.checked)}
            className="h-4 w-4 rounded accent-[var(--accent)]"
          />
          <span>`예약/` 폴더 PDF 바우처 · E-ticket · 이미지도 함께 오프라인 저장</span>
        </label>

        {offlinePack.active && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span>{offlinePack.phase}</span>
              <span className="font-mono">
                {offlinePack.done}/{offlinePack.total} ({progressPct}%)
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--trip)] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isConnected || !isOnline || offlinePack.active}
            onClick={() => void startOfflinePack(includeVouchers)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--trip)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
          >
            {offlinePack.active ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            오프라인 팩 지금 받기
          </button>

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
                  <span className="shrink-0 rounded-full bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)] border border-[var(--border)]">
                    {op.status}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Preferences */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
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
    </div>
  );
};
