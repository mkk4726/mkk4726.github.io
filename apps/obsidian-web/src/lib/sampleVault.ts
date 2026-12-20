import type { CachedAsset, CachedNote, TreeEntry } from '../types';
import { formatDateISO, getYearMonth } from './dates';
import { buildDailyNoteTemplate } from './dailyTemplate';
import { parseFrontmatter } from './frontmatter';

/**
 * Clean, generic sample vault shown when the user is not connected to a real vault
 * (e.g. on static GitHub Pages hosting or before signing in on the Cursor Apps host).
 * Contains zero private data from the user's actual vault.
 */
export function buildSampleVault(): {
  tree: TreeEntry[];
  notes: Record<string, CachedNote>;
  assets: Record<string, CachedAsset>;
} {
  const today = formatDateISO(new Date(), 'auto');
  const ym = getYearMonth(today);

  const sampleDaily = buildDailyNoteTemplate(today)
    .replace(
      '## 오늘의 다짐!\n\n',
      '## 오늘의 다짐!\n\n서두르지 말고 한 번에 하나씩 차분하게. 여행 준비도, 하루기록도 가볍게 이어가기.\n\n',
    )
    .replace(
      '## 성취 목록\n\n1.\n2.\n3.',
      '## 성취 목록\n\n1. 출발 전 필수 체크리스트 점검\n2. 오프라인 바우처 및 지도 저장 확인\n3. 저녁 회고 5분 기록하기',
    )
    .replace(
      '## 잡다한 기록들\n\n\n',
      '## 잡다한 기록들\n\n- 09:30 샘플 모드에서는 모든 편집·체크박스·Quick Log를 자유롭게 체험할 수 있습니다.\n- 14:10 Cursor Apps에 게시된 앱 주소로 열고 Cursor ID로 로그인하면 모든 기기에서 실제 Vault가 자동 연결됩니다. (GitHub Pages 정적 주소에서는 샘플 모드로만 동작합니다)\n\n```mermaid\nflowchart LR\n  아침[아침 다짐] --> 할일[오늘 할 일]\n  할일 --> 회고[저녁 회고]\n```\n\n> [!tip]- 샘플에서 확인할 것\n> 접이식 콜아웃과 **Mermaid** 다이어그램이 읽기 화면과 Live Preview에서 그려집니다.\n\n',
    );

  const files: Record<string, string> = {
    [`일상과 목표/작은 걸음들/기록/하루기록 ${today}.md`]: sampleDaily,

    [`일상과 목표/할 일/${ym}/샘플 - 출발 전 체크리스트 점검.md`]: `---
유형: 할일
날짜: ${today}
상태: In Progress
우선순위: "0"
할당시간: 20
목표:
  - "[[일상과 목표/목표/영국여행|영국여행]]"
북극성:
  - "[[일상과 목표/북극성/Enriching the mind|Enriching the mind]]"
tags:
  - 할일
---

## 메모

오늘 출발 전 최종 점검 항목입니다.

## 기록

- [x] 항공권·숙소 바우처 오프라인 저장 확인
- [ ] 보조배터리·어댑터(G타입) 가방에 넣기
- [ ] eSIM 활성화 방법 다시 읽기 → [[Development/여행/영국여행/예약/eSIM|eSIM 안내]]
`,

    [`일상과 목표/할 일/${ym}/샘플 - 아침 일기 5분.md`]: `---
유형: 할일
날짜: ${today}
상태: Done
우선순위: "1"
할당시간: 10
목표:
  - "[[일상과 목표/목표/아침저녁 일기|아침저녁 일기]]"
북극성:
  - "[[일상과 목표/북극성/Atomic Habits|Atomic Habits]]"
tags:
  - 할일
---

## 메모

가볍게 오늘의 다짐 한 줄 남기기.
`,

    [`일상과 목표/할 일/${ym}/샘플 - 런던 동선 복습.md`]: `---
유형: 할일
날짜: ${today}
상태: Not Started
우선순위: "1"
할당시간: 15
목표:
  - "[[일상과 목표/목표/영국여행|영국여행]]"
북극성:
  - "[[일상과 목표/북극성/Enriching the mind|Enriching the mind]]"
tags:
  - 할일
---

## 메모

첫날 공항 이동 경로와 숙소 주변 산책 코스 확인하기.
- [[Development/여행/영국여행/일정/2026-12-12 (토)|12/12 일정]]
`,

    'Development/여행/영국여행/영국여행.md': `---
제목: "영국여행 (샘플)"
유형: "영국여행"
tags: ["영국여행"]
---

> [!info] 샘플 데이터 안내
> 현재 **샘플 모드**로 보고 있습니다. GitHub Pages 정적 주소에서는 Cursor ID 로그인이 동작하지 않으며, Cursor Apps에 게시된 앱 주소로 열어 로그인해야 실제 \`obsidian-vault\`의 영국여행 노트가 자동 연결됩니다.

## 빠른 링크

| 구분 | 노트 | 메모 |
| --- | --- | --- |
| 첫날 일정 | [[Development/여행/영국여행/일정/2026-12-12 (토)\|12/12 도착 일정]] | 공항 이동 · 저녁 산책 |
| 둘째 날 | [[Development/여행/영국여행/일정/2026-12-13 (일)\|12/13 시차 적응]] | 박물관 · 소호 |
| 준비 체크리스트 | [[Development/여행/영국여행/준비/✅ 영국여행 준비 체크리스트\|준비 체크리스트]] | 탭해서 바로 체크 가능 |
| eSIM | [[Development/여행/영국여행/예약/eSIM\|eSIM 설정]] | 도착 직후 켜기 |

## 핵심 메모

- 12월 런던은 오후 4시 전후로 해가 지므로 야외 일정은 오전에 배치
- 대중교통은 컨택리스 카드 탭으로 일일 상한(Daily Cap) 적용
`,

    'Development/여행/영국여행/일정/2026-12-12 (토).md': `---
제목: 2026-12-12 (토)
유형: 여행일정
날짜: 2026-12-12
시간대: Europe/London
상태: 확정 일부
tags:
  - 영국여행
  - 여행일정
---

# 2026-12-12 (토) — 샘플 일정

> [!tip] 체크박스를 탭해 보세요
> 읽기 화면에서 바로 체크/해제가 되며, GitHub 연결 시 오프라인 큐에 저장되었다가 자동 커밋됩니다.

## 출발 전 체크리스트

- [x] 여권 및 전자여행허가(ETA) 확인
- [ ] 컨택리스 결제 카드 + 실물 카드 지참
- [ ] G타입 영국 어댑터 & 보조배터리 기내 수하물 확인
- [ ] 오프라인 지도 다운로드 확인

## 이동 타임라인

- 09:40 인천 출발 → 15:35 히드로 도착 (현지 시각)
- 16:30 피카딜리선으로 시내 이동 ([구글맵에서 런던 보기](https://www.google.com/maps/search/?api=1&query=London+Victoria+Station))
- 18:30 체크인 후 가벼운 저녁 산책 (빅벤 · 웨스트민스터 다리)

## 관련 노트

- [[Development/여행/영국여행/영국여행|영국여행 허브]]
- [[Development/여행/영국여행/준비/✅ 영국여행 준비 체크리스트|준비 체크리스트]]
- [[Development/여행/영국여행/예약/eSIM|eSIM 안내]]
`,

    'Development/여행/영국여행/일정/2026-12-13 (일).md': `---
제목: 2026-12-13 (일)
유형: 여행일정
날짜: 2026-12-13
시간대: Europe/London
상태: 확정
tags:
  - 영국여행
  - 여행일정
---

# 2026-12-13 (일) — 시차 적응 & 런던 중심

- [ ] 조식 후 테이트 브리튼 산책
- [ ] 트라팔가 광장 · 내셔널 갤러리 ([구글맵 열기](https://www.google.com/maps/search/?api=1&query=National+Gallery+London))
- [ ] 소호 거리 구경 및 저녁 라이브 바

> [!warning] 야간 이동 시 주의
> 붐비는 거리에서는 휴대폰 스트랩을 착용하고 큰길 위주로 이동하세요.
`,

    'Development/여행/영국여행/준비/✅ 영국여행 준비 체크리스트.md': `---
유형: 체크리스트
tags: ["영국여행", "준비"]
---

# 영국여행 준비 체크리스트 (샘플)

## 필수 서류 & 결제
- [x] 여권 유효기간 확인
- [x] ETA 승인 확인서 저장
- [ ] 해외결제 카드 앱 설정 확인
- [ ] 여행자보험 증서 오프라인 저장

## 전자기기
- [ ] 영국 G타입 어댑터
- [ ] 보조배터리 & C to C 케이블
- [ ] eSIM 설치 완료 → [[Development/여행/영국여행/예약/eSIM|eSIM 노트]]
`,

    '일상과 목표/목표.base': `filters:
  and:
    - file.inFolder("일상과 목표/목표")
    - file.ext == "md"
    - 유형 == "목표"
formulas:
  북극성이름: if(list(note.북극성).length == 0, "", list(note.북극성).map(value.asFile().basename).join(" · "))
views:
  - type: northstar-gantt
    name: 오늘 걸린 목표
    filters:
      and:
        - 상태 != "Fail"
    range: 1m
    showDone: true
    showTasks: true
    focus: true
  - type: table
    name: 진행 현황
    order:
      - file.name
      - 상태
      - formula.북극성이름
      - 마감일
`,

    '일상과 목표/할 일/날짜별 할 일.base': `filters:
  and:
    - file.inFolder("일상과 목표/할 일")
    - file.ext == "md"
    - file.name != "가이드"
formulas:
  시간표시: if(note.우선순위, "P" + note.우선순위, "") + if(note.할당시간, "  ⏱ " + note.할당시간 + "분", "")
  목표이름: list(note.목표).map(value.asFile().basename).join(" · ")
  북극성표시: list(note.북극성).map(value.asFile().basename).join(" · ")
views:
  - type: board-view
    name: 북극성별 보드
    filters:
      and:
        - if(날짜.isType("date"), 날짜, date(날짜.toString())).format("YYYY-MM-DD") == if(this.날짜.isType("date"), this.날짜, date(this.날짜.toString())).format("YYYY-MM-DD")
    order:
      - file.name
      - formula.시간표시
      - formula.목표이름
    sort:
      - property: 우선순위
        direction: ASC
    groupProperty: note.상태
    subGroupProperty: note.북극성
    columnOrder:
      - Not Started
      - In Progress
      - Done
    hideEmptySubGroups: true
`,

    '일상과 목표/목표/영국여행.md': `---
유형: 목표
상태: In Progress
우선순위: "0"
시작일: 2026-12-01
마감일: 2026-12-22
측정방식: 단계
목표치: 5
달성치: 2
단위: 단계
북극성:
  - "[[일상과 목표/북극성/Enriching the mind|Enriching the mind]]"
tags:
  - 목표
---

# 영국여행

샘플 목표입니다. 하루기록의 **오늘 걸린 목표** 간트에 연결됩니다.
`,

    '일상과 목표/목표/아침저녁 일기.md': `---
유형: 목표
상태: In Progress
우선순위: "1"
시작일: 2026-12-01
마감일: 2026-12-31
측정방식: 루틴
목표치: 30
달성치: 12
단위: 회
북극성:
  - "[[일상과 목표/북극성/Atomic Habits|Atomic Habits]]"
tags:
  - 목표
---

# 아침저녁 일기

샘플 루틴 목표입니다.
`,

    'Development/여행/영국여행/예약/eSIM.md': `---
유형: 예약
tags: ["영국여행", "예약"]
---

# eSIM 설정 안내 (샘플)

> [!info] 도착 직후 순서
> 1. 비행기 모드 해제 후 영국 eSIM 회선 활성화
> 2. 영국 eSIM 데이터 로밍 ON
> 3. 한국 기본 회선 데이터 로밍 OFF
`,
  };

  const tree: TreeEntry[] = [];
  const notes: Record<string, CachedNote> = {};
  const now = Date.now();

  for (const [path, content] of Object.entries(files)) {
    const lastSlash = path.lastIndexOf('/');
    const folder = lastSlash >= 0 ? path.slice(0, lastSlash) : '';
    const filename = lastSlash >= 0 ? path.slice(lastSlash + 1) : path;
    const dotIdx = filename.lastIndexOf('.');
    const ext = dotIdx > 0 ? filename.slice(dotIdx + 1) : '';
    const basename = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
    const sha = `sample-${path}`;

    tree.push({
      path,
      repoPath: `posts/${path}`,
      sha,
      size: content.length,
      folder,
      basename,
      ext,
    });

    const parsed = parseFrontmatter(content);
    notes[path] = {
      path,
      content,
      remoteSha: sha,
      syncedAt: now,
      frontmatter: parsed.frontmatter,
    };
  }

  // Add a clean sample SVG voucher so users can immediately test the Voucher Viewer
  const sampleVoucherPath = 'Development/여행/영국여행/예약/샘플 E-Ticket 바우처.svg';
  const sampleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="460" viewBox="0 0 800 460">
  <rect width="800" height="460" rx="20" fill="#171c26"/>
  <rect x="28" y="28" width="744" height="404" rx="14" fill="#ffffff"/>
  <rect x="28" y="28" width="744" height="84" rx="14" fill="#1c3f94"/>
  <text x="60" y="78" fill="#ffffff" font-family="sans-serif" font-size="26" font-weight="700">SAMPLE BOARDING / VOUCHER PREVIEW</text>
  <text x="60" y="165" fill="#171c26" font-family="sans-serif" font-size="22" font-weight="700">London Trip — Offline Voucher Viewer</text>
  <text x="60" y="205" fill="#5b6676" font-family="sans-serif" font-size="16">GitHub 연결 후 예약/ 폴더의 PDF 티켓과 PNG 바우처가</text>
  <text x="60" y="232" fill="#5b6676" font-family="sans-serif" font-size="16">이 뷰어에서 오프라인으로 즉시 열립니다.</text>
  <rect x="60" y="275" width="680" height="1" fill="#dfe3ea"/>
  <text x="60" y="320" fill="#1c3f94" font-family="monospace" font-size="18" font-weight="600">ICN ✈ LHR  |  OFFLINE CACHE READY</text>
  <text x="60" y="365" fill="#5b6676" font-family="monospace" font-size="14">Sample asset — no real booking details included</text>
</svg>`;
  const svgBlob = new Blob([sampleSvg], { type: 'image/svg+xml' });

  tree.push({
    path: sampleVoucherPath,
    repoPath: `posts/${sampleVoucherPath}`,
    sha: 'sample-voucher-svg',
    size: sampleSvg.length,
    folder: 'Development/여행/영국여행/예약',
    basename: '샘플 E-Ticket 바우처',
    ext: 'svg',
  });

  const assets: Record<string, CachedAsset> = {
    [sampleVoucherPath]: {
      path: sampleVoucherPath,
      blob: svgBlob,
      mimeType: 'image/svg+xml',
      remoteSha: 'sample-voucher-svg',
      size: svgBlob.size,
      syncedAt: now,
    },
  };


  const samplePdfPath = 'Development/여행/영국여행/예약/샘플 E-Ticket.pdf';
  const samplePdf = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 7 0 R >> >> >>
endobj
4 0 obj
<< /Length 187 >>
stream
BT
/F1 18 Tf
50 740 Td
(Sample E-Ticket) Tj
0 -28 Td
(Page 1 of 2) Tj
0 -28 Td
(QR / barcode check) Tj
ET
40 80 8 80 re f
56 80 4 80 re f
68 80 12 80 re f
88 80 4 80 re f
100 80 8 80 re f
endstream
endobj
5 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>
endobj
6 0 obj
<< /Length 186 >>
stream
BT
/F1 18 Tf
50 740 Td
(Sample E-Ticket) Tj
0 -28 Td
(Page 2 of 2) Tj
0 -28 Td
(Scroll to confirm) Tj
ET
40 80 8 80 re f
56 80 4 80 re f
68 80 12 80 re f
88 80 4 80 re f
100 80 8 80 re f
endstream
endobj
7 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
xref
0 8
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000121 00000 n 
0000000247 00000 n 
0000000485 00000 n 
0000000611 00000 n 
0000000848 00000 n 
trailer
<< /Size 8 /Root 1 0 R >>
startxref
918
%%EOF
`;
  const pdfBlob = new Blob([samplePdf], { type: 'application/pdf' });
  tree.push({
    path: samplePdfPath,
    repoPath: `posts/${samplePdfPath}`,
    sha: 'sample-eticket-pdf',
    size: pdfBlob.size,
    folder: 'Development/여행/영국여행/예약',
    basename: '샘플 E-Ticket',
    ext: 'pdf',
  });
  assets[samplePdfPath] = {
    path: samplePdfPath,
    blob: pdfBlob,
    mimeType: 'application/pdf',
    remoteSha: 'sample-eticket-pdf',
    size: pdfBlob.size,
    syncedAt: now,
  };

  return { tree, notes, assets };
}
