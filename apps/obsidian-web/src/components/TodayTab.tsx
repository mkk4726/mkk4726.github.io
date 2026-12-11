import React, { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  formatDateISO,
  getKoreanWeekday,
  resolveTimezone,
  shiftDateISO,
} from '../lib/dates';
import { useVault } from '../hooks/useVault';
import { NoteView } from './NoteView';
import { QuickLogBar } from './QuickLogBar';

const DAILY_SECTION_PILLS = [
  { label: '할 일', targetId: 'sec-같은-날짜의-할-일' },
  { label: '다짐', targetId: 'sec-오늘의-다짐' },
  { label: '성취', targetId: 'sec-성취-목록' },
  { label: '잡다한 기록', targetId: 'sec-잡다한-기록들' },
  { label: '회고', targetId: 'sec-하루-회고' },
  { label: '점수', targetId: 'sec-점수-근거' },
];

export const TodayTab: React.FC = () => {
  const { config, getDailyNotePath, createDailyNote } = useVault();

  const todayISO = useMemo(() => formatDateISO(new Date(), config.timezone), [config.timezone]);
  const [selectedDate, setSelectedDate] = useState<string>(todayISO);

  const weekday = getKoreanWeekday(selectedDate);
  const dailyPath = getDailyNotePath(selectedDate);
  const isToday = selectedDate === todayISO;
  const tzName = resolveTimezone(config.timezone);

  return (
    <div className="space-y-4 pb-24">
      {/* Date Navigation Strip */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
        <button
          type="button"
          onClick={() => setSelectedDate((d) => shiftDateISO(d, -1))}
          className="rounded-xl p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
          aria-label="이전 날짜"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center">
          <div className="flex items-center gap-2">
            <label className="relative flex cursor-pointer items-center gap-1.5 text-base font-bold tracking-tight text-[var(--ink)]">
              <Calendar className="h-4 w-4 text-[var(--accent)]" />
              <span className="font-mono">{selectedDate}</span>
              <span className="text-sm font-semibold text-[var(--muted)]">({weekday})</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                className="sr-only"
                aria-label="날짜 선택"
              />
            </label>
            {!isToday && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayISO)}
                className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]"
              >
                오늘
              </button>
            )}
          </div>
          <span className="text-[11px] text-[var(--muted)]">{tzName} 기준</span>
        </div>

        <button
          type="button"
          onClick={() => setSelectedDate((d) => shiftDateISO(d, 1))}
          className="rounded-xl p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
          aria-label="다음 날짜"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Daily Note */}
      <NoteView
        path={dailyPath}
        sectionPills={DAILY_SECTION_PILLS}
        emptyAction={{
          title: `하루기록 ${selectedDate} 노트가 아직 없습니다`,
          description:
            '기존 Vault의 하루기록 템플릿(주간·월간 링크, 할 일 보드, 다짐, 회고 구조) 그대로 바로 생성할 수 있습니다.',
          buttonLabel: `하루기록 ${selectedDate} 만들기`,
          onCreate: async () => {
            await createDailyNote(selectedDate);
          },
        }}
      />

      {/* Sticky Quick Log Bar */}
      <div className="fixed inset-x-0 bottom-[68px] z-20 mx-auto max-w-3xl px-3 md:bottom-4 md:left-[240px] md:right-0">
        <QuickLogBar dateISO={selectedDate} />
      </div>
    </div>
  );
};
