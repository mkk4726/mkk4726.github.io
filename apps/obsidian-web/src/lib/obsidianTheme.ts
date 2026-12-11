/**
 * Vault Pocket faithful theme tokens mirrored from the owner's Obsidian CSS snippets:
 * - heading-title-colors.css
 * - northstar-board-colors.css
 * - status-pills.css
 * - note-layout.css
 * - folder-explorer.css
 * - reading-polish.css
 */

const NORTHSTAR_RULES: Array<{ match: string; color: string }> = [
  // Ordered weak -> strong so multi-NorthStar rows inherit the domain North Star color
  { match: 'Atomic Habits', color: '#8a8a8a' },
  { match: 'Building wealth', color: '#d4a72c' },
  { match: 'Great Vibe', color: '#e05fa0' },
  { match: '마음근육 키우기', color: '#3fa66b' },
  { match: 'Enriching the mind', color: '#a0785a' },
  { match: 'Improving English level', color: '#2bb3b1' },
  { match: '건강한 몸 만들기', color: '#e0524b' },
  { match: '음악', color: '#e8893a' },
  { match: 'To make successful career path', color: '#7c6bd6' },
  { match: 'Building expertise', color: '#3b82d6' },
];

export function getNorthStarColor(rawKey: string): string | null {
  if (!rawKey) return null;
  let matched: string | null = null;
  for (const rule of NORTHSTAR_RULES) {
    if (rawKey.includes(rule.match)) {
      matched = rule.color;
    }
  }
  return matched;
}

export function getFolderAccentColor(folderPath: string): string | null {
  if (!folderPath) return null;
  // Sub-area overrides inside Development/
  if (folderPath === 'Development/English' || folderPath.startsWith('Development/English/')) {
    return '#2bb3b1';
  }
  if (
    folderPath === 'Development/운동' ||
    folderPath.startsWith('Development/운동/') ||
    folderPath === 'Development/건강' ||
    folderPath.startsWith('Development/건강/')
  ) {
    return '#e0524b';
  }
  if (folderPath === 'Development/패션' || folderPath.startsWith('Development/패션/')) {
    return '#e05fa0';
  }
  if (
    folderPath === 'Development/Book' ||
    folderPath.startsWith('Development/Book/') ||
    folderPath === 'Development/Movie & Series' ||
    folderPath.startsWith('Development/Movie & Series/')
  ) {
    return '#b88c6a';
  }

  const root = folderPath.split('/')[0];
  switch (root) {
    case 'Career':
      return '#7c6bd6';
    case 'Core':
      return '#3b82d6';
    case 'Development':
      return '#3fa66b';
    case 'Guitar':
      return '#e8893a';
    case 'Wealth':
      return '#d4a72c';
    case '일상과 목표':
      return '#2bb3b1';
    case 'Classes':
    case 'Templates':
    case '자료':
    case 'scripts':
      return '#8a94a6';
    default:
      return null;
  }
}

export interface PropertyPillStyle {
  bg: string;
  color: string;
}

export function getPropertyPillStyle(propKey: string, rawValue: string): PropertyPillStyle | null {
  const key = propKey.replace(/^note\./, '');
  const val = rawValue.trim();
  if (!val) return null;

  if (key === '상태') {
    if (val === 'Not started') return { bg: 'rgba(138, 138, 138, 0.24)', color: 'var(--muted)' };
    if (val === 'Not Started') return { bg: 'rgba(59, 130, 214, 0.22)', color: '#3b82d6' };
    if (val === 'In Progress' || val === '하는 중') {
      return { bg: 'rgba(232, 137, 58, 0.24)', color: '#e8893a' };
    }
    if (val === 'Done' || val === '다 함') {
      return { bg: 'rgba(63, 166, 107, 0.24)', color: '#3fa66b' };
    }
    if (val === 'Fail' || val === 'Failed' || val === '못함') {
      return { bg: 'rgba(224, 82, 75, 0.24)', color: '#e0524b' };
    }
    if (val === 'Hold') return { bg: 'rgba(212, 167, 44, 0.24)', color: '#d4a72c' };
  }

  if (key === '우선순위') {
    if (val === '0' || val === 'P0') return { bg: 'rgba(224, 82, 75, 0.24)', color: '#e0524b' };
    if (val === '1' || val === 'P1') return { bg: 'rgba(232, 137, 58, 0.22)', color: '#e8893a' };
    if (val === '2' || val === 'P2') return { bg: 'rgba(59, 130, 214, 0.22)', color: '#3b82d6' };
    if (val === '3' || val === 'P3') return { bg: 'rgba(138, 138, 138, 0.24)', color: 'var(--muted)' };
  }

  if (key === '목표반영') {
    if (val === '반영 완료') return { bg: 'rgba(63, 166, 107, 0.24)', color: '#3fa66b' };
    if (val === '확인 필요' || val === '대기') {
      return { bg: 'rgba(232, 137, 58, 0.24)', color: '#e8893a' };
    }
    if (val === '해당 없음') return { bg: 'rgba(138, 138, 138, 0.22)', color: 'var(--muted)' };
  }

  if (key === '몰입도') {
    if (val === '5' || val === '4') return { bg: 'rgba(63, 166, 107, 0.24)', color: '#3fa66b' };
    if (val === '3') return { bg: 'rgba(212, 167, 44, 0.24)', color: '#d4a72c' };
    if (val === '2' || val === '1') return { bg: 'rgba(224, 82, 75, 0.24)', color: '#e0524b' };
  }

  return null;
}
