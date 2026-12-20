import { DEFAULT_MEMBER_ID } from './utils.js?v=7';

export function createSampleSeed() {
  const now = Date.now();
  const songId = 'song_sample_1';

  const song = {
    id: songId,
    title: '샘플 합주곡 (삭제 가능)',
    artist: 'Rehearse Demo Band',
    bpm: 120,
    memo: '드럼 카운트 후 8마디 인트로. 자유롭게 수정하거나 삭제하세요.',
    memberId: DEFAULT_MEMBER_ID,
    createdAt: now,
    updatedAt: now
  };

  const sections = [
    {
      id: 'sec_sample_1',
      songId,
      name: '인트로',
      startSec: 0,
      endSec: 16,
      status: 'done',
      sheetPart: '',
      sheetPage: 1,
      memberId: DEFAULT_MEMBER_ID,
      createdAt: now
    },
    {
      id: 'sec_sample_2',
      songId,
      name: '벌스 1',
      startSec: 16,
      endSec: 48,
      status: 'almost',
      sheetPart: '',
      sheetPage: 1,
      memberId: DEFAULT_MEMBER_ID,
      createdAt: now + 1
    },
    {
      id: 'sec_sample_3',
      songId,
      name: '후렴',
      startSec: 48,
      endSec: 80,
      status: 'todo',
      sheetPart: '',
      sheetPage: 2,
      memberId: DEFAULT_MEMBER_ID,
      createdAt: now + 2
    }
  ];

  return { song, sections };
}
