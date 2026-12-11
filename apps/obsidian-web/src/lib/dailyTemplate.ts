import { getIsoWeekInfo } from './dates';

/**
 * Generates a daily note matching `posts/Templates/하루기록 템플릿.md` byte-for-byte in structure.
 */
export function buildDailyNoteTemplate(isoDate: string): string {
  const [yearStr, monthStr] = isoDate.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const { isoYear, label: weekLabel } = getIsoWeekInfo(isoDate);

  const parent = `[[일상과 목표/Review/주간/${isoYear}/주간기록 ${weekLabel}]]`;
  const weekLink = `[[일상과 목표/Review/주간/${isoYear}/주간기록 ${weekLabel}|주간기록 ${weekLabel}]]`;
  const monthLink = `[[일상과 목표/Review/월간/${year}/월간기록 ${yearStr}-${monthStr}|${year}년 ${month}월 월간기록]]`;

  const frontmatter = [
    '---',
    '유형: "하루기록"',
    `날짜: ${isoDate}`,
    '분야: "하루기록"',
    '상태: "하는 중"',
    '점수:',
    '평균몰입도:',
    '누수시간:',
    '한줄요약: ""',
    `상위기록: ${JSON.stringify(parent)}`,
    'tags: ["작은걸음들", "하루기록"]',
    '---',
    '',
  ].join('\n');

  return (
    frontmatter +
    `\n> 중요한 건 시스템! 하루에 조금씩이라도 좋은 시스템을 만들어 나가기\n>\n> **복리의 힘** — 돈만이 아니라 인생 전체에. 오늘의 작은 한 걸음이 시간을 만나 크게 불어난다.\n\n` +
    `[[일상과 목표/작은 걸음들/가이드|하루기록 작성 규칙]] · [[일상과 목표/목표/목표 진행 현황|목표 진행판]]\n\n` +
    `이번 주 ${weekLink} · 이번 달 ${monthLink}\n\n` +
    `## 오늘의 이미지\n\n` +
    `> 기억하고 싶은 장면의 사진이나 이미지를 여기에 붙여 넣거나 끌어다 놓으세요.\n\n` +
    `## 오늘 걸린 목표\n\n` +
    `> 오늘 할 일이 연결된 목표만 모은 간트. 배지는 그 목표의 오늘 할 일 개수, 점은 할 일을 한 날.\n\n` +
    `![[일상과 목표/목표.base#오늘 걸린 목표]]\n\n` +
    `## 같은 날짜의 할 일\n\n` +
    `> 북극성마다 한 줄, 칸은 상태. 카드를 옆 칸으로 끌면 상태가 바뀐다 (Bases Board 플러그인).\n\n` +
    `![[일상과 목표/할 일/날짜별 할 일.base#북극성별 보드]]\n\n` +
    `## 오늘 할 일 정하기\n\n` +
    `> 오늘 날짜의 업무·약속·마감과 매일 루틴을 확인해 등록한다. **아침일기·저녁회고는 항상**, 영어 말하기·현재 해리포터·독서·명상·피지컬·기타 루틴도 중복 없이 넣는다. 책·분량·일정이 애매하면 묻는다. 제안만 한 일을 성취목록에 대신 넣지 않는다.\n\n` +
    `- 오늘 쓸 수 있는 시간·컨디션:\n` +
    `- 이미 정해진 일정·마감:\n` +
    `- 현재 루틴과 오늘 분량:\n` +
    `- 내가 고른 시작 순서·시각:\n\n` +
    `## 오늘의 다짐!\n\n` +
    `## 성취 목록\n\n` +
    `1.\n` +
    `2.\n` +
    `3.\n\n` +
    `## 잡다한 기록들\n\n\n` +
    `## 하루 회고\n\n` +
    `> 저녁에 내가 적은 성취목록을 실제 실행과 비교한다.\n\n` +
    `### 약속별 실행 — 지킨 것·일부 한 것·못 한 것과 근거\n\n` +
    `- \n\n` +
    `### 가장 중요하게 고른 일에 시간을 썼는지\n\n` +
    `- \n\n` +
    `### 오늘 있었던 일과 느낀 점\n\n` +
    `- \n\n` +
    `### 감사한 일\n\n` +
    `- \n\n` +
    `### 내일 바꿀 행동 하나\n\n` +
    `- \n\n` +
    `## 점수 근거\n\n` +
    `> [!info] AI가 회고 후 채우는 칸\n` +
    `> [[일상과 목표/작은 걸음들/하루기록 점수 기준|점수 기준]]: 할 일 30 · 루틴 15 · 기록 15 · 오늘 목표 진행 40.\n` +
    `> 내가 직접 쓰거나 하겠다고 정한 약속과 실제 실행을 대조한다. 질문·빈칸·미확정 제안에는 작성·계획 점수를 주지 않는다.\n`
  );
}

/**
 * Appends a single Quick Log entry at the end of `## 잡다한 기록들` (before the next `## ` heading).
 * Falls back to creating `## 잡다한 기록들` at the end of the note if missing.
 */
export function appendQuickLogEntry(
  markdown: string,
  text: string,
  timestampHHMM?: string,
): string {
  const cleaned = text.trim();
  if (!cleaned) return markdown;

  const entryLine = timestampHHMM ? `- ${timestampHHMM} ${cleaned}` : `- ${cleaned}`;
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);

  const headingIdx = lines.findIndex((line) => /^##\s+잡다한 기록들\s*$/.test(line));
  if (headingIdx === -1) {
    const trimmedEnd = markdown.replace(/\s+$/, '');
    return `${trimmedEnd}${eol}${eol}## 잡다한 기록들${eol}${eol}${entryLine}${eol}`;
  }

  let nextHeadingIdx = lines.length;
  for (let i = headingIdx + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) {
      nextHeadingIdx = i;
      break;
    }
  }

  // Find the last non-empty content line before nextHeadingIdx
  let insertAfter = headingIdx;
  for (let i = nextHeadingIdx - 1; i > headingIdx; i--) {
    if (lines[i].trim() !== '') {
      insertAfter = i;
      break;
    }
  }

  const before = lines.slice(0, insertAfter + 1);
  const after = lines.slice(nextHeadingIdx);

  const resultLines =
    insertAfter === headingIdx
      ? [...before, '', entryLine, '', ...after]
      : [...before, entryLine, '', ...after];

  return resultLines.join(eol);
}

/**
 * Toggles a markdown task checkbox on a specific 1-based line number in the source markdown.
 */
export function toggleCheckboxAtLine(markdown: string, lineNumber: number): string {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);
  const idx = lineNumber - 1;
  if (idx < 0 || idx >= lines.length) return markdown;

  const line = lines[idx];
  const toggled = line.replace(
    /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])/,
    (_, prefix: string, state: string, suffix: string) =>
      `${prefix}${state === ' ' ? 'x' : ' '}${suffix}`,
  );
  if (toggled === line) return markdown;

  lines[idx] = toggled;
  return lines.join(eol);
}
