import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileImage,
  FileText,
  MapPin,
  Plane,
  Ticket,
} from 'lucide-react';
import { formatDateISO, UK_TRIP_DAYS } from '../lib/dates';
import { sanitizeExternalUrl } from '../lib/wikilink';
import { useVault } from '../hooks/useVault';
import { NoteView } from './NoteView';

export const TripTab: React.FC = () => {
  const {
    config,
    treeEntries,
    cachedAssetPaths,
    openNote,
    openVoucher,
  } = useVault();

  const todayISO = useMemo(() => formatDateISO(new Date(), config.timezone), [config.timezone]);

  const initialDay = useMemo(() => {
    const match = UK_TRIP_DAYS.find((d) => d.date === todayISO);
    return match ? match.date : UK_TRIP_DAYS[0].date;
  }, [todayISO]);

  const [selectedDay, setSelectedDay] = useState<string>(initialDay);
  const [showVouchers, setShowVouchers] = useState<boolean>(false);

  const tripRoot = config.tripFolder.replace(/\/+$/, '');
  const activeTripDay = UK_TRIP_DAYS.find((d) => d.date === selectedDay) ?? UK_TRIP_DAYS[0];
  const activeDayPath = `${tripRoot}/일정/${activeTripDay.noteFilename}`;

  const voucherEntries = useMemo(() => {
    const prefix = `${tripRoot}/예약/`;
    return treeEntries
      .filter(
        (e) =>
          e.path.startsWith(prefix) &&
          ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'svg'].includes(e.ext),
      )
      .sort((a, b) => {
        if (a.ext === 'pdf' && b.ext !== 'pdf') return -1;
        if (a.ext !== 'pdf' && b.ext === 'pdf') return 1;
        return a.basename.localeCompare(b.basename, 'ko');
      });
  }, [treeEntries, tripRoot]);

  const quickLinks = useMemo(() => {
    const candidates = [
      { label: '영국여행 허브', rel: '영국여행.md' },
      { label: '준비 체크리스트', rel: '준비/✅ 영국여행 준비 체크리스트.md' },
      { label: '준비물 · 구매', rel: '준비/영국여행 준비물 · 구매 체크리스트.md' },
      { label: '비행기', rel: '예약/비행기.md' },
      { label: '숙소', rel: '예약/숙소.md' },
      { label: '라이언 킹', rel: '예약/라이언 킹 예매.md' },
      { label: '해리포터 투어', rel: '예약/해리포터 스튜디오 투어 예약.md' },
      { label: 'eSIM', rel: '예약/eSIM.md' },
      { label: '안전 가이드', rel: '런던/🛡️ 안전 가이드.md' },
      { label: '돈 아끼는 팁', rel: '런던/💷 돈 아끼는 꿀팁.md' },
      { label: '숙소 먹거리', rel: '런던/🛒 숙소 근처 마트·먹거리.md' },
      { label: '펍·밴드', rel: '펍·밴드/펍·밴드.md' },
      { label: '장소 목록', rel: '장소/장소 목록.md' },
    ];
    const pathSet = new Set(treeEntries.map((e) => e.path));
    return candidates
      .map((c) => ({ label: c.label, fullPath: `${tripRoot}/${c.rel}` }))
      .filter((c) => pathSet.has(c.fullPath));
  }, [treeEntries, tripRoot]);

  const safePublicUrl = sanitizeExternalUrl(config.publicScheduleUrl);

  return (
    <div className="space-y-4 pb-8">
      {/* Trip Header Card */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--trip)]">
              <Plane className="h-3.5 w-3.5" />
              2026.12.12 — 12.22 · LONDON
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-[var(--ink)]">영국여행 허브</h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowVouchers((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                showVouchers
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--accent)]'
              }`}
            >
              <Ticket className="h-3.5 w-3.5" />
              바우처 · PDF ({voucherEntries.length})
            </button>

            {safePublicUrl && (
              <a
                href={safePublicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <MapPin className="h-3.5 w-3.5" />
                일정표
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {/* Voucher Drawer */}
        {showVouchers && (
          <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--ink)]">예약 바우처 · PDF · 티켓 이미지</span>
              <span className="text-[11px] text-[var(--muted)]">
                탭해서 오프라인 뷰어로 열기
              </span>
            </div>
            {voucherEntries.length === 0 ? (
              <p className="py-3 text-center text-xs text-[var(--muted)]">
                `예약/` 폴더에서 PDF나 이미지를 찾지 못했습니다.
              </p>
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {voucherEntries.map((entry) => {
                  const cached = cachedAssetPaths.has(entry.path);
                  const isPdf = entry.ext === 'pdf';
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => openVoucher(entry)}
                      className="flex items-center gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left transition-colors hover:border-[var(--accent)]"
                    >
                      {isPdf ? (
                        <FileText className="h-4 w-4 shrink-0 text-red-500" />
                      ) : (
                        <FileImage className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-[var(--ink)]">
                          {entry.basename}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[var(--muted)]">
                          <span>{entry.ext.toUpperCase()}</span>
                          <span>·</span>
                          <span>
                            {entry.size > 1024 * 1024
                              ? `${(entry.size / (1024 * 1024)).toFixed(1)} MB`
                              : `${Math.max(1, Math.round(entry.size / 1024))} KB`}
                          </span>
                        </div>
                      </div>
                      {cached && (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[var(--success)]"
                          aria-label="오프라인 저장됨"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Quick Links Row */}
        {quickLinks.length > 0 && (
          <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
            {quickLinks.map((item) => (
              <button
                key={item.fullPath}
                type="button"
                onClick={() => openNote(item.fullPath)}
                className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 11-day Trip Date Strip */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {UK_TRIP_DAYS.map((day) => {
          const active = day.date === selectedDay;
          const isToday = day.date === todayISO;
          return (
            <button
              key={day.date}
              type="button"
              onClick={() => setSelectedDay(day.date)}
              className={`flex min-w-[78px] shrink-0 flex-col items-start rounded-xl border px-3 py-2 text-left transition-all ${
                active
                  ? 'border-[var(--trip)] bg-[var(--trip)] text-white shadow-sm'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--trip)]/60'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1 font-mono text-xs font-bold">
                <span>{day.shortLabel}</span>
                <span className={active ? 'opacity-85' : 'text-[var(--muted)]'}>{day.weekday}</span>
              </div>
              <span
                className={`mt-0.5 truncate text-[11px] ${
                  active ? 'text-white/90' : 'text-[var(--muted)]'
                }`}
              >
                {isToday ? '오늘 · ' : ''}
                {day.tag}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Day Schedule Note */}
      <NoteView path={activeDayPath} />
    </div>
  );
};
