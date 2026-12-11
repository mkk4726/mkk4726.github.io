import { describe, expect, it } from 'vitest';
import { getIsoWeekInfo, getKoreanWeekday, shiftDateISO } from '../dates';
import {
  appendQuickLogEntry,
  buildDailyNoteTemplate,
  toggleCheckboxAtLine,
} from '../dailyTemplate';
import {
  extractWikilinkLabels,
  parseFrontmatter,
  updateFrontmatterScalar,
} from '../frontmatter';
import { merge3Way } from '../merge3';
import { parseWikilinkInner, resolveVaultTarget, sanitizeExternalUrl } from '../wikilink';
import type { TreeEntry } from '../../types';

describe('dates', () => {
  it('computes ISO week matching Obsidian Templater GGGG-[W]WW', () => {
    expect(getIsoWeekInfo('2026-12-11').label).toBe('2026-W50');
    expect(getIsoWeekInfo('2026-12-14').label).toBe('2026-W51');
  });

  it('shifts dates and computes Korean weekdays', () => {
    expect(shiftDateISO('2026-12-11', 1)).toBe('2026-12-12');
    expect(getKoreanWeekday('2026-12-12')).toBe('토');
  });
});

describe('dailyTemplate & quickLog & checkbox', () => {
  it('generates exact daily note structure with week/month links', () => {
    const md = buildDailyNoteTemplate('2026-12-12');
    expect(md).toContain('날짜: 2026-12-12');
    expect(md).toContain('주간기록 2026-W50');
    expect(md).toContain('월간기록 2026-12|2026년 12월 월간기록');
    expect(md).toContain('![[일상과 목표/할 일/날짜별 할 일.base#북극성별 보드]]');
  });

  it('appends Quick Log entries right inside ## 잡다한 기록들 before ## 하루 회고', () => {
    const md = buildDailyNoteTemplate('2026-12-12');
    const first = appendQuickLogEntry(md, '히드로 도착, 컨택리스 탑승', '16:15');
    expect(first).toContain('## 잡다한 기록들\n\n- 16:15 히드로 도착, 컨택리스 탑승\n\n## 하루 회고');

    const second = appendQuickLogEntry(first, '민박 체크인 완료');
    expect(second).toContain('- 16:15 히드로 도착, 컨택리스 탑승\n- 민박 체크인 완료\n\n## 하루 회고');
  });

  it('toggles only the targeted checkbox line', () => {
    const src = '# 체크\n- [ ] 여권\n- [x] ETA\n- [ ] 어댑터\n';
    const toggled = toggleCheckboxAtLine(src, 2);
    expect(toggled).toBe('# 체크\n- [x] 여권\n- [x] ETA\n- [ ] 어댑터\n');
    const untoggled = toggleCheckboxAtLine(toggled, 3);
    expect(untoggled).toBe('# 체크\n- [x] 여권\n- [ ] ETA\n- [ ] 어댑터\n');
  });
});

describe('frontmatter', () => {
  it('parses frontmatter and updates scalar preserving rest of document', () => {
    const src = '---\n유형: 할일\n날짜: 2026-12-12\n상태: Not Started\n우선순위: "1"\n---\n\n본문 유지\n';
    const parsed = parseFrontmatter(src);
    expect(parsed.frontmatter['상태']).toBe('Not Started');
    expect(parsed.bodyStartLine).toBe(7);

    const updated = updateFrontmatterScalar(src, '상태', 'Done');
    expect(updated).toContain('상태: Done');
    expect(updated).toContain('우선순위: "1"');
    expect(updated).toContain('본문 유지');
  });

  it('extracts labels from wikilink array properties', () => {
    expect(
      extractWikilinkLabels(['[[일상과 목표/북극성/Enriching the mind|Enriching the mind]]']),
    ).toEqual(['Enriching the mind']);
  });
});

describe('merge3Way', () => {
  it('auto-merges non-overlapping edits cleanly', () => {
    const base = '## 다짐\n기존 다짐\n\n## 잡다한 기록들\n- 09:00 시작\n\n## 하루 회고\n- \n';
    const local = '## 다짐\n기존 다짐\n\n## 잡다한 기록들\n- 09:00 시작\n- 15:00 런던 도착\n\n## 하루 회고\n- \n';
    const remote = '## 다짐\nPC에서 수정한 다짐\n\n## 잡다한 기록들\n- 09:00 시작\n\n## 하루 회고\n- \n';

    const res = merge3Way(base, local, remote);
    expect(res.ok).toBe(true);
    expect(res.merged).toContain('PC에서 수정한 다짐');
    expect(res.merged).toContain('- 15:00 런던 도착');
  });

  it('detects overlapping same-line edits as conflict', () => {
    const base = 'line1\nline2\nline3';
    const local = 'line1\nlocal edit\nline3';
    const remote = 'line1\nremote edit\nline3';

    const res = merge3Way(base, local, remote);
    expect(res.ok).toBe(false);
  });
});

describe('wikilink & url sanitizer', () => {
  it('handles escaped table wikilinks [[path\\|alias]]', () => {
    const parsed = parseWikilinkInner('Development/여행/영국여행/예약/라이언 킹 예매\\|라이언 킹 예매', false);
    expect(parsed.targetPath).toBe('Development/여행/영국여행/예약/라이언 킹 예매');
    expect(parsed.alias).toBe('라이언 킹 예매');
  });

  it('resolves exact and basename targets', () => {
    const entries: TreeEntry[] = [
      {
        path: 'Development/여행/영국여행/예약/비행기.md',
        repoPath: 'posts/Development/여행/영국여행/예약/비행기.md',
        sha: 'abc',
        size: 100,
        folder: 'Development/여행/영국여행/예약',
        basename: '비행기',
        ext: 'md',
      },
    ];
    expect(resolveVaultTarget('Development/여행/영국여행/예약/비행기', entries)?.path).toBe(
      'Development/여행/영국여행/예약/비행기.md',
    );
    expect(resolveVaultTarget('비행기', entries)?.path).toBe(
      'Development/여행/영국여행/예약/비행기.md',
    );
  });

  it('blocks dangerous URL schemes', () => {
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeExternalUrl('https://www.google.com/maps')).toBe('https://www.google.com/maps');
  });
});
