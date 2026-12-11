import { describe, expect, it } from 'vitest';
import { getIsoWeekInfo, getKoreanWeekday, shiftDateISO } from '../dates';
import {
  buildSandboxedHtmlDoc,
  classifyViewerKind,
  parseDelimitedText,
} from '../fileViewer';
import {
  findMarkdownTableBlocks,
  splitMarkdownTableRow,
} from '../markdownTable';
import {
  getFolderAccentColor,
  getNorthStarColor,
  getPropertyPillStyle,
} from '../obsidianTheme';
import {
  appendQuickLogEntry,
  buildDailyNoteTemplate,
  toggleCheckboxAtLine,
} from '../dailyTemplate';
import {
  extractWikilinkLabels,
  parseFrontmatter,
  removeFrontmatterProperty,
  setFrontmatterProperty,
  updateFrontmatterScalar,
} from '../frontmatter';
import {
  collectTagsFromNotes,
  computeBacklinks,
  countWordsAndChars,
  extractOutline,
  extractOutgoingLinks,
  parseBookmarksJson,
} from '../obsidianMeta';
import {
  extractBaseCandidateFolders,
  parseBaseYaml,
  runBaseQuery,
} from '../baseEngine';
import { merge3Way } from '../merge3';
import { parseWikilinkInner, resolveVaultTarget, sanitizeExternalUrl } from '../wikilink';
import type { CachedNote, TreeEntry } from '../../types';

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

describe('frontmatter property editing & rawFrontmatter round-trip', () => {
  it('preserves exact rawFrontmatter + body === source', () => {
    const src = '---\n날짜: 2026-12-12\n상태: 하는 중\n점수: 8\n---\n\n# 본문\n내용\n';
    const parsed = parseFrontmatter(src);
    expect(parsed.rawFrontmatter + parsed.body).toBe(src);
  });

  it('sets and removes properties without corrupting body', () => {
    const src = '---\n날짜: 2026-12-12\n상태: Not Started\n---\n\n## 메모\n- 첫 줄\n';
    const updated = setFrontmatterProperty(src, 'tags', ['uk-trip', 'london']);
    const parsed = parseFrontmatter(updated);
    expect(parsed.frontmatter['tags']).toEqual(['uk-trip', 'london']);
    expect(parsed.body).toContain('## 메모\n- 첫 줄\n');

    const removed = removeFrontmatterProperty(updated, '상태');
    const parsedRemoved = parseFrontmatter(removed);
    expect(parsedRemoved.frontmatter['상태']).toBeUndefined();
    expect(parsedRemoved.frontmatter['날짜']).toBeDefined();
    expect(parsedRemoved.body).toContain('- 첫 줄');
  });
});

describe('obsidianMeta (outline, backlinks, tags, bookmarks, stats)', () => {
  it('extracts outline skipping frontmatter and code fences', () => {
    const md = [
      '---',
      'title: test',
      '---',
      '# 최상위',
      '```md',
      '## 코드 안 가짜 제목',
      '```',
      '## 잡다한 기록들',
      '### 세부 메모',
    ].join('\n');
    const outline = extractOutline(md);
    expect(outline.map((h) => ({ level: h.level, text: h.text, fullLine: h.fullLine }))).toEqual([
      { level: 1, text: '최상위', fullLine: 4 },
      { level: 2, text: '잡다한 기록들', fullLine: 8 },
      { level: 3, text: '세부 메모', fullLine: 9 },
    ]);
  });

  it('computes outgoing links, backlinks, and tags across cached notes', () => {
    const noteA: CachedNote = {
      path: 'Development/여행/영국여행/영국여행.md',
      content: '---\ntags:\n  - travel\n---\n[[2026-12-12 (토)]] 일정과 #런던 메모',
      remoteSha: 'a',
      syncedAt: 1,
      frontmatter: { tags: ['travel'] },
    };
    const noteB: CachedNote = {
      path: 'Development/여행/영국여행/일정/2026-12-12 (토).md',
      content: '상위 허브: [[Development/여행/영국여행/영국여행|영국여행]] #런던',
      remoteSha: 'b',
      syncedAt: 1,
      frontmatter: {},
    };

    const outgoing = extractOutgoingLinks(noteA.content, [], noteA.path);
    expect(outgoing.map((o) => o.targetPath)).toEqual(['2026-12-12 (토)']);

    const backlinksToB = computeBacklinks(noteB.path, [noteA, noteB]);
    expect(backlinksToB).toHaveLength(1);
    expect(backlinksToB[0].sourcePath).toBe(noteA.path);

    const tags = collectTagsFromNotes([noteA, noteB]);
    expect(tags.find((t) => t.tag === '런던')?.count).toBe(2);
    expect(tags.find((t) => t.tag === 'travel')?.count).toBe(1);
  });

  it('parses Obsidian bookmarks.json and counts words/chars', () => {
    const json = JSON.stringify({
      items: [
        { type: 'file', path: 'Development/여행/영국여행/영국여행.md' },
        { type: 'file', path: '일상과 목표/목표.base', title: '목표 보드' },
      ],
    });
    const bookmarks = parseBookmarksJson(json);
    expect(bookmarks).toHaveLength(2);
    expect(bookmarks[0].title).toBe('영국여행');
    expect(bookmarks[1].title).toBe('목표 보드');

    const stats = countWordsAndChars('---\na: 1\n---\n안녕 세상 hello');
    expect(stats.words).toBe(3);
    expect(stats.chars).toBe('안녕 세상 hello'.length);
  });
});

describe('baseEngine (Obsidian Bases YAML parser, filters & formulas)', () => {
  it('evaluates 날짜별 할 일.base filters and formulas with context this.날짜', () => {
    const baseYaml = `
filters:
  and:
    - or:
        - file.inFolder("일상과 목표/할 일")
    - file.ext == "md"
    - file.name != "가이드"
formulas:
  시간표시: if(note.우선순위, "P" + note.우선순위, "") + if(note.할당시간, "  ⏱ " + note.할당시간 + "분", "")
  목표이름: list(note.목표).map(value.asFile().basename).join(" · ")
views:
  - type: board-view
    name: 북극성별 보드
    filters:
      and:
        - if(날짜.isType("date"), 날짜, date(날짜.toString())).format("YYYY-MM-DD") == if(this.날짜.isType("date"), this.날짜, date(this.날짜.toString())).format("YYYY-MM-DD")
    sort:
      - property: 우선순위
        direction: ASC
`;
    const parsed = parseBaseYaml(baseYaml);
    expect(extractBaseCandidateFolders(parsed, parsed.views[0])).toEqual(['일상과 목표/할 일']);

    const notes: CachedNote[] = [
      {
        path: '일상과 목표/할 일/2026-12/아시아나 체크인.md',
        content: '',
        remoteSha: '1',
        syncedAt: 1,
        frontmatter: {
          날짜: '2026-12-11',
          상태: 'In Progress',
          우선순위: '1',
          할당시간: 20,
          목표: ['[[일상과 목표/목표/영국여행 준비|영국여행 준비]]'],
        },
      },
      {
        path: '일상과 목표/할 일/2026-12/어제 할 일.md',
        content: '',
        remoteSha: '2',
        syncedAt: 1,
        frontmatter: {
          날짜: '2026-12-10',
          상태: 'Done',
          우선순위: '2',
        },
      },
    ];

    const rows = runBaseQuery(parsed, parsed.views[0], notes, {
      path: '일상과 목표/작은 걸음들/기록/하루기록 2026-12-11.md',
      frontmatter: { 날짜: '2026-12-11' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].basename).toBe('아시아나 체크인');
    expect(rows[0].formulas['시간표시']).toBe('P1  ⏱ 20분');
    expect(rows[0].formulas['목표이름']).toBe('영국여행 준비');
  });

  it('computes 목표.base 달성률 and 남은분량 formulas safely', () => {
    const baseYaml = `
filters:
  and:
    - file.inFolder("일상과 목표/목표")
    - 유형 == "목표"
formulas:
  달성률: if((note.측정방식 == "수량" || note.측정방식 == "단계") && note.목표치.isType("number") && note.목표치 > 0 && note.달성치.isType("number") && note.달성치 >= 0, min(100, max(0, note.달성치 / note.목표치 * 100)), null)
  남은양: if(note.목표치.isType("number") && note.달성치.isType("number"), max(0, note.목표치 - note.달성치), null)
  남은분량: if(formula.남은양.isEmpty(), "", formula.남은양 + " " + note.단위)
views:
  - type: table
    name: 진행 현황
    filters:
      and:
        - 상태 != "Done" && 상태 != "Fail"
`;
    const parsed = parseBaseYaml(baseYaml);
    const notes: CachedNote[] = [
      {
        path: '일상과 목표/목표/마음의 어휘력.md',
        content: '',
        remoteSha: 'a',
        syncedAt: 1,
        frontmatter: {
          유형: '목표',
          상태: 'In Progress',
          측정방식: '수량',
          목표치: 268,
          달성치: 134,
          단위: '쪽',
        },
      },
    ];
    const rows = runBaseQuery(parsed, parsed.views[0], notes);
    expect(rows).toHaveLength(1);
    expect(rows[0].progressPct).toBe(50);
    expect(rows[0].formulas['남은분량']).toBe('134 쪽');
  });
});

describe('fileViewer (sandboxed HTML & delimited parser)', () => {
  it('classifies viewable extensions cleanly', () => {
    expect(classifyViewerKind('html')).toBe('html');
    expect(classifyViewerKind('HTM')).toBe('html');
    expect(classifyViewerKind('csv')).toBe('csv');
    expect(classifyViewerKind('json')).toBe('json');
    expect(classifyViewerKind('canvas')).toBe('json');
    expect(classifyViewerKind('pdf')).toBe('pdf');
    expect(classifyViewerKind('png')).toBe('image');
    expect(classifyViewerKind('txt')).toBe('text');
    expect(classifyViewerKind('zip')).toBe('binary');
  });

  it('strips scripts and injects strict CSP meta into sandboxed HTML', () => {
    const html = '<html><head><title>Ticket</title></head><body><h1>London</h1><script>alert(1)</script></body></html>';
    const out = buildSandboxedHtmlDoc(html);
    expect(out).not.toContain('<script');
    expect(out).not.toContain('alert(1)');
    expect(out).toContain('Content-Security-Policy');
    expect(out).toContain('<h1>London</h1>');
  });

  it('parses quoted CSV fields with commas and escaped quotes', () => {
    const csv = '이름,메모,가격\n"런던 패스","빅벤, 타워브릿지 ""필수""",£95\n유로스타,예약완료,€70\n';
    const rows = parseDelimitedText(csv, ',');
    expect(rows).toEqual([
      ['이름', '메모', '가격'],
      ['런던 패스', '빅벤, 타워브릿지 "필수"', '£95'],
      ['유로스타', '예약완료', '€70'],
    ]);
  });
});

describe('markdownTable (GFM table parser for Live Preview)', () => {
  it('preserves pipes inside wikilinks and inline code when splitting cells', () => {
    const row = '| [[영국여행/예약/유로스타|유로스타]] | `a | b` | £70 \\| 확정 |';
    expect(splitMarkdownTableRow(row)).toEqual([
      '[[영국여행/예약/유로스타|유로스타]]',
      '`a | b`',
      '£70 | 확정',
    ]);
  });

  it('finds GFM table blocks with alignments while ignoring code fences', () => {
    const lines = [
      '# 일정',
      '| 날짜 | 일정 | 비용 |',
      '| :--- | :---: | ---: |',
      '| 12-12 | [[런던/빅벤|빅벤]] | £25 |',
      '| 12-13 | 타워브릿지 | £12 |',
      '',
      '```markdown',
      '| fake | table |',
      '| --- | --- |',
      '| x | y |',
      '```',
    ];
    const tables = findMarkdownTableBlocks(lines.length, (ln) => lines[ln - 1]);
    expect(tables).toHaveLength(1);
    expect(tables[0].startLine).toBe(2);
    expect(tables[0].endLine).toBe(5);
    expect(tables[0].headers).toEqual(['날짜', '일정', '비용']);
    expect(tables[0].alignments).toEqual(['left', 'center', 'right']);
    expect(tables[0].rows).toEqual([
      ['12-12', '[[런던/빅벤|빅벤]]', '£25'],
      ['12-13', '타워브릿지', '£12'],
    ]);
  });
});

describe('obsidianTheme (vault CSS snippet fidelity)', () => {
  it('resolves North Star swimlane color with strongest-priority override', () => {
    expect(getNorthStarColor('[[Atomic Habits]]')).toBe('#8a8a8a');
    expect(getNorthStarColor('[[Atomic Habits]], [[Building expertise]]')).toBe('#3b82d6');
    expect(getNorthStarColor('[[To make successful career path]]')).toBe('#7c6bd6');
    expect(getNorthStarColor('건강한 몸 만들기')).toBe('#e0524b');
    expect(getNorthStarColor('미분류')).toBeNull();
  });

  it('resolves folder accents including Development sub-area overrides', () => {
    expect(getFolderAccentColor('Career/Projects')).toBe('#7c6bd6');
    expect(getFolderAccentColor('Core/Notes')).toBe('#3b82d6');
    expect(getFolderAccentColor('Development/일반')).toBe('#3fa66b');
    expect(getFolderAccentColor('Development/English/Vocab')).toBe('#2bb3b1');
    expect(getFolderAccentColor('Development/운동/루틴')).toBe('#e0524b');
    expect(getFolderAccentColor('Guitar/Tabs')).toBe('#e8893a');
    expect(getFolderAccentColor('Wealth/ETF')).toBe('#d4a72c');
  });

  it('returns status, priority, 목표반영, and 몰입도 pill colors', () => {
    expect(getPropertyPillStyle('상태', 'In Progress')?.color).toBe('#e8893a');
    expect(getPropertyPillStyle('상태', 'Done')?.color).toBe('#3fa66b');
    expect(getPropertyPillStyle('상태', 'Not Started')?.color).toBe('#3b82d6');
    expect(getPropertyPillStyle('상태', 'Not started')?.color).toBe('var(--muted)');
    expect(getPropertyPillStyle('우선순위', '0')?.color).toBe('#e0524b');
    expect(getPropertyPillStyle('목표반영', '반영 완료')?.color).toBe('#3fa66b');
    expect(getPropertyPillStyle('몰입도', '5')?.color).toBe('#3fa66b');
    expect(getPropertyPillStyle('작성일', '2026-12-11')).toBeNull();
  });
});
