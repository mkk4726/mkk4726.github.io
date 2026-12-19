export const DEFAULT_MEMBER_ID = 'me';

export const SECTION_STATUSES = [
  { id: 'todo', label: '아직' },
  { id: 'almost', label: '거의' },
  { id: 'done', label: '됐다' }
];

export const STATUS_LABEL = {
  todo: '아직',
  almost: '거의',
  done: '됐다'
};

export function uid(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function nextStatus(current) {
  const order = ['todo', 'almost', 'done'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function formatTime(seconds, showTenths = false) {
  if (!Number.isFinite(seconds) || seconds < 0) return showTenths ? '0:00.0' : '0:00';
  const totalTenths = Math.floor(seconds * 10);
  const tenths = totalTenths % 10;
  const whole = Math.floor(totalTenths / 10);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  const base = `${mins}:${String(secs).padStart(2, '0')}`;
  return showTenths ? `${base}.${tenths}` : base;
}

export function parseTimeInput(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null;
  const str = String(raw ?? '').trim();
  if (!str) return null;
  if (/^\d+(\.\d+)?$/.test(str)) {
    return Number(str);
  }
  const parts = str.split(':').map((p) => p.trim());
  if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d+(\.\d+)?$/.test(parts[1])) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  if (
    parts.length === 3 &&
    /^\d+$/.test(parts[0]) &&
    /^\d+$/.test(parts[1]) &&
    /^\d+(\.\d+)?$/.test(parts[2])
  ) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  return null;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total}초`;
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}시간 ${mins}분` : `${hours}시간`;
  }
  return secs > 0 && mins < 10 ? `${mins}분 ${secs}초` : `${mins}분`;
}

export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function findSectionForTime(sections, timeSec) {
  if (!Array.isArray(sections) || !Number.isFinite(timeSec)) return null;
  const sorted = [...sections].sort((a, b) => a.startSec - b.startSec);
  return (
    sorted.find((s) => {
      const start = Number(s.startSec) || 0;
      const end = Number(s.endSec);
      if (!Number.isFinite(end) || end <= start) return false;
      return timeSec >= start && timeSec <= end;
    }) || null
  );
}

export function computeLoopBounds(a, b, duration = Infinity) {
  const maxDur = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const start = clamp(Math.min(a, b), 0, maxDur);
  const end = clamp(Math.max(a, b), 0, maxDur);
  if (end - start < 0.2) return null;
  return { a: start, b: end };
}

export function getUnresolvedBySong(songs, sections) {
  const bySong = new Map();
  for (const song of songs) {
    bySong.set(song.id, { song, sections: [] });
  }
  for (const sec of sections) {
    if (sec.status === 'done') continue;
    const entry = bySong.get(sec.songId);
    if (entry) entry.sections.push(sec);
  }
  const result = [];
  for (const entry of bySong.values()) {
    if (entry.sections.length > 0) {
      entry.sections.sort((a, b) => (a.startSec ?? 0) - (b.startSec ?? 0));
      result.push(entry);
    }
  }
  return result;
}

export function computePracticeStats(logs, dateKey = todayKey()) {
  let todaySec = 0;
  let totalSec = 0;
  const bySongSec = {};
  const todayBySongSec = {};

  for (const log of logs || []) {
    const dur = Math.max(0, Number(log.durationSec) || 0);
    if (!dur) continue;
    totalSec += dur;
    bySongSec[log.songId] = (bySongSec[log.songId] || 0) + dur;
    if (log.date === dateKey) {
      todaySec += dur;
      todayBySongSec[log.songId] = (todayBySongSec[log.songId] || 0) + dur;
    }
  }

  return { todaySec, totalSec, bySongSec, todayBySongSec };
}

export function buildExportJson({ songs, sections, markers, practiceLogs, exportedAt = new Date().toISOString() }) {
  const stats = computePracticeStats(practiceLogs);
  return {
    app: 'Rehearse',
    version: 1,
    exportedAt,
    summary: {
      songCount: songs.length,
      sectionCount: sections.length,
      unresolvedCount: sections.filter((s) => s.status !== 'done').length,
      todayPracticeSec: stats.todaySec,
      totalPracticeSec: stats.totalSec
    },
    songs: songs.map((song) => ({
      ...song,
      totalPracticeSec: stats.bySongSec[song.id] || 0,
      sections: sections
        .filter((s) => s.songId === song.id)
        .sort((a, b) => (a.startSec ?? 0) - (b.startSec ?? 0)),
      markers: markers
        .filter((m) => m.songId === song.id)
        .sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0))
    })),
    practiceLogs
  };
}

export function buildExportMarkdown({ songs, sections, markers, practiceLogs, dateKey = todayKey() }) {
  const stats = computePracticeStats(practiceLogs, dateKey);
  const lines = [];
  lines.push(`# Rehearse 연습 리포트 (${dateKey})`);
  lines.push('');
  lines.push(`- 오늘 총 연습 시간: **${formatDuration(stats.todaySec)}**`);
  lines.push(`- 누적 총 연습 시간: **${formatDuration(stats.totalSec)}**`);
  lines.push(`- 등록 곡 수: ${songs.length}곡 / 미해결 구간: ${sections.filter((s) => s.status !== 'done').length}개`);
  lines.push('');

  for (const song of songs) {
    const songSecs = sections
      .filter((s) => s.songId === song.id)
      .sort((a, b) => (a.startSec ?? 0) - (b.startSec ?? 0));
    const songMarkers = markers
      .filter((m) => m.songId === song.id)
      .sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0));
    const songTime = stats.bySongSec[song.id] || 0;

    lines.push(`## ${song.title}${song.artist ? ` - ${song.artist}` : ''}`);
    lines.push(`- BPM: ${song.bpm || '-'} | 누적 연습: ${formatDuration(songTime)}`);
    if (song.memo) lines.push(`- 메모: ${song.memo}`);

    if (songSecs.length > 0) {
      lines.push('');
      lines.push('### 구간');
      for (const sec of songSecs) {
        const range = `${formatTime(sec.startSec)}~${formatTime(sec.endSec)}`;
        const status = STATUS_LABEL[sec.status] || sec.status;
        const sheet = sec.sheetPart ? ` (악보: ${sec.sheetPart} p.${sec.sheetPage || 1})` : '';
        lines.push(`- [${status}] **${sec.name}** (${range})${sheet}`);
      }
    }

    if (songMarkers.length > 0) {
      lines.push('');
      lines.push('### 체크 마커');
      for (const m of songMarkers) {
        const sec = songSecs.find((s) => s.id === m.sectionId);
        const secTag = sec ? ` [${sec.name}]` : '';
        lines.push(`- ${formatTime(m.timeSec)}${secTag}${m.memo ? ` — ${m.memo}` : ''}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
