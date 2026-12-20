import {
  DEFAULT_MEMBER_ID,
  STATUS_LABEL,
  uid,
  clamp,
  nextStatus,
  formatTime,
  parseTimeInput,
  formatDuration,
  todayKey,
  findSectionForTime,
  computeLoopBounds,
  getUnresolvedBySong,
  computePracticeStats,
  buildExportJson,
  buildExportMarkdown,
  escapeHtml
} from './utils.js?v=7';
import {
  getAll,
  putOne,
  deleteOne,
  deleteSongCascade,
  seedIfNeeded
} from './db.js?v=7';
import { createSampleSeed } from './sampleData.js?v=7';
import {
  MetronomeEngine,
  MIN_BPM,
  MAX_BPM,
  MIN_BEATS,
  MAX_BEATS,
  SUBDIVISIONS,
  SUBDIVISION_META,
  SOUND_TYPES,
  BEAT_LEVEL_META,
  nextBeatLevel,
  normalizeVolume,
  TIMER_PRESETS,
  clampBpm,
  clampBeats,
  getTempoName,
  formatTimerClock,
  normalizeAccents,
  migrateLegacySettings
} from './metronome.js?v=7';

const PART_PRESETS = ['기타', '베이스', '드럼', '보컬', '건반'];
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25];
const METRO_STORAGE_KEY = 'rehearse_metronome_settings_v1';

function loadMetronomeSettings() {
  try {
    const raw = window.localStorage.getItem(METRO_STORAGE_KEY);
    if (!raw) return migrateLegacySettings({});
    return migrateLegacySettings(JSON.parse(raw));
  } catch {
    return migrateLegacySettings({});
  }
}

const initialMetro = loadMetronomeSettings();

const state = {
  view: 'home', // 'home' | 'practice' | 'metronome'
  activeSongId: null,
  practiceTab: 'sections', // 'sections' | 'markers' | 'sheets'
  highlightSectionId: null,
  pendingSectionPlayId: null,

  songs: [],
  sections: [],
  markers: [],
  practiceLogs: [],
  files: [],

  // Player state
  videoObjectUrl: null,
  videoFileId: null,
  pdfObjectUrls: new Map(),
  playbackRate: 1,
  loopA: null,
  loopB: null,
  loopEnabled: false,
  lastCreatedMarkerId: null,
  loopCheckTimer: null,

  // Practice timer state
  sessionRunning: false,
  sessionSongId: null,
  sessionStartMs: 0,
  sessionTickTimer: null,
  playbackTrackStartMs: null,
  playbackSongId: null,

  // Metronome state
  metroBpm: initialMetro.bpm,
  metroBeats: initialMetro.beats,
  metroSubdivision: initialMetro.subdivision,
  metroSound: initialMetro.sound,
  metroAccents: initialMetro.accents,
  metroVolume: initialMetro.volume,
  metroTimerMinutes: initialMetro.timerMinutes,
  metroTimerRemainingSec: initialMetro.timerMinutes * 60,
  metroTimerId: null,
  metroRunning: false,
  metroActiveBeat: -1,
  metroActiveSub: -1,
  tapTimes: []
};

const els = {
  main: document.getElementById('mainContent'),
  backBtn: document.getElementById('backBtn'),
  topbarTitle: document.getElementById('topbarTitle'),
  topbarSub: document.getElementById('topbarSub'),
  openExportBtn: document.getElementById('openExportBtn'),
  navBtns: Array.from(document.querySelectorAll('.nav-btn')),
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalCard: document.getElementById('modalCard'),
  toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2400);
}

const metronome = new MetronomeEngine({
  bpm: state.metroBpm,
  beats: state.metroBeats,
  subdivision: state.metroSubdivision,
  sound: state.metroSound,
  volume: state.metroVolume,
  accents: state.metroAccents,
  onBeat: (beatIndex, subIndex) => {
    state.metroActiveBeat = beatIndex;
    state.metroActiveSub = subIndex;
    updateMetronomeBars(beatIndex, subIndex);
  }
});

// --- Data Loading ---
async function loadAllData() {
  const [songs, sections, markers, practiceLogs, files] = await Promise.all([
    getAll('songs'),
    getAll('sections'),
    getAll('markers'),
    getAll('practiceLogs'),
    getAll('files')
  ]);
  state.songs = songs.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  state.sections = sections;
  state.markers = markers;
  state.practiceLogs = practiceLogs;
  state.files = files;

  if (state.activeSongId && !state.songs.some((s) => s.id === state.activeSongId)) {
    state.activeSongId = state.songs[0]?.id || null;
  } else if (!state.activeSongId && state.songs.length > 0) {
    state.activeSongId = state.songs[0].id;
  }
}

function getActiveSong() {
  return state.songs.find((s) => s.id === state.activeSongId) || null;
}

function getSongSections(songId) {
  return state.sections
    .filter((s) => s.songId === songId)
    .sort((a, b) => (a.startSec ?? 0) - (b.startSec ?? 0));
}

function getSongMarkers(songId) {
  return state.markers
    .filter((m) => m.songId === songId)
    .sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0));
}

function getSongVideoFile(songId) {
  return state.files.find((f) => f.songId === songId && f.kind === 'video') || null;
}

function getSongPdfFiles(songId) {
  return state.files
    .filter((f) => f.songId === songId && f.kind === 'pdf')
    .sort((a, b) => (a.partName || '').localeCompare(b.partName || '', 'ko'));
}

// --- Practice Time Logging ---
async function savePracticeLog(songId, durationSec, source = 'session') {
  const secs = Math.round(durationSec);
  if (!songId || secs < 1) return;
  const record = {
    id: uid('log'),
    songId,
    memberId: DEFAULT_MEMBER_ID,
    date: todayKey(),
    durationSec: secs,
    source,
    createdAt: Date.now()
  };
  await putOne('practiceLogs', record);
  state.practiceLogs.push(record);
}

async function flushPlaybackTracking() {
  if (!state.playbackTrackStartMs || !state.playbackSongId) return;
  const elapsedSec = (Date.now() - state.playbackTrackStartMs) / 1000;
  const songId = state.playbackSongId;
  state.playbackTrackStartMs = null;
  state.playbackSongId = null;
  if (elapsedSec >= 1) {
    await savePracticeLog(songId, elapsedSec, 'playback');
    updateTimerUi();
  }
}

function startManualSession(songId) {
  if (state.sessionRunning) return;
  flushPlaybackTracking();
  state.sessionRunning = true;
  state.sessionSongId = songId;
  state.sessionStartMs = Date.now();
  clearInterval(state.sessionTickTimer);
  state.sessionTickTimer = setInterval(updateTimerUi, 1000);
  updateTimerUi();
  showToast('연습 타이머를 시작했습니다.');
}

async function stopManualSession() {
  if (!state.sessionRunning) return;
  const elapsedSec = (Date.now() - state.sessionStartMs) / 1000;
  const songId = state.sessionSongId;
  state.sessionRunning = false;
  state.sessionSongId = null;
  state.sessionStartMs = 0;
  clearInterval(state.sessionTickTimer);
  state.sessionTickTimer = null;

  if (elapsedSec >= 1) {
    await savePracticeLog(songId, elapsedSec, 'session');
    showToast(`연습 시간 ${formatDuration(elapsedSec)} 저장됨`);
  } else {
    showToast('1초 미만 연습은 저장되지 않았습니다.');
  }
  updateTimerUi();
}

// --- Video Object URL Management ---
function revokeVideoUrl() {
  if (state.videoObjectUrl) {
    URL.revokeObjectURL(state.videoObjectUrl);
    state.videoObjectUrl = null;
    state.videoFileId = null;
  }
}

function ensureVideoUrlForSong(songId) {
  const file = getSongVideoFile(songId);
  if (!file || !file.blob) {
    revokeVideoUrl();
    return null;
  }
  if (state.videoFileId === file.id && state.videoObjectUrl) {
    return state.videoObjectUrl;
  }
  revokeVideoUrl();
  state.videoObjectUrl = URL.createObjectURL(file.blob);
  state.videoFileId = file.id;
  return state.videoObjectUrl;
}

function getPdfUrl(fileRecord) {
  if (!fileRecord || !fileRecord.blob) return null;
  if (state.pdfObjectUrls.has(fileRecord.id)) {
    return state.pdfObjectUrls.get(fileRecord.id);
  }
  const url = URL.createObjectURL(fileRecord.blob);
  state.pdfObjectUrls.set(fileRecord.id, url);
  return url;
}

function revokePdfUrl(fileId) {
  if (state.pdfObjectUrls.has(fileId)) {
    URL.revokeObjectURL(state.pdfObjectUrls.get(fileId));
    state.pdfObjectUrls.delete(fileId);
  }
}

// --- Navigation ---
async function navigate(view, opts = {}) {
  await flushPlaybackTracking();
  stopLoopChecker();

  if (opts.songId) {
    if (state.activeSongId !== opts.songId) {
      state.loopA = null;
      state.loopB = null;
      state.loopEnabled = false;
      state.lastCreatedMarkerId = null;
    }
    state.activeSongId = opts.songId;
  }
  if (opts.practiceTab) state.practiceTab = opts.practiceTab;
  if (opts.highlightSectionId !== undefined) state.highlightSectionId = opts.highlightSectionId;
  if (opts.pendingSectionPlayId !== undefined) state.pendingSectionPlayId = opts.pendingSectionPlayId;

  state.view = view;
  updateChrome();
  renderCurrentView();
}

function updateChrome() {
  els.navBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === state.view);
  });

  if (state.view === 'practice') {
    const song = getActiveSong();
    els.backBtn.classList.remove('hidden');
    els.topbarTitle.textContent = song ? song.title : '연습';
    els.topbarSub.textContent = song
      ? `${song.artist || '아티스트 미지정'} · ${song.bpm ? `${song.bpm} BPM` : 'BPM 미지정'}`
      : '곡을 선택해 연습을 시작하세요';
  } else if (state.view === 'metronome') {
    els.backBtn.classList.add('hidden');
    els.topbarTitle.textContent = '메트로놈';
    els.topbarSub.textContent = `${state.metroBpm} BPM · ${state.metroBeats}박`;
  } else {
    els.backBtn.classList.add('hidden');
    els.topbarTitle.textContent = 'Rehearse';
    els.topbarSub.textContent = '합주·개인 연습';
  }
}

function renderCurrentView() {
  if (state.view === 'home') {
    renderHomeView();
  } else if (state.view === 'practice') {
    renderPracticeView();
  } else if (state.view === 'metronome') {
    renderMetronomeView();
  }
}

// ============================================================
// HOME VIEW
// ============================================================
function renderHomeView() {
  const stats = computePracticeStats(state.practiceLogs);
  const unresolvedGroups = getUnresolvedBySong(state.songs, state.sections);
  const unresolvedTotal = unresolvedGroups.reduce((acc, g) => acc + g.sections.length, 0);

  const unresolvedHtml =
    unresolvedGroups.length === 0
      ? `<div class="empty-state">미해결 구간이 없습니다. 모든 구간이 '됐다' 상태이거나 아직 구간이 없습니다.</div>`
      : unresolvedGroups
          .map(
            ({ song, sections }) => `
            <div class="unresolved-group">
              <div class="unresolved-song-title">
                <span>${escapeHtml(song.title)}</span>
                <span>${sections.length}개</span>
              </div>
              ${sections
                .map(
                  (sec) => `
                <button class="unresolved-item" type="button" data-action="jump-unresolved" data-song-id="${escapeHtml(song.id)}" data-section-id="${escapeHtml(sec.id)}">
                  <div>
                    <div class="item-title">${escapeHtml(sec.name)}</div>
                    <div class="small muted">${formatTime(sec.startSec)} ~ ${formatTime(sec.endSec)}${sec.sheetPart ? ` · 악보 ${escapeHtml(sec.sheetPart)} p.${sec.sheetPage || 1}` : ''}</div>
                  </div>
                  <span class="status-chip status-${escapeHtml(sec.status)}">${STATUS_LABEL[sec.status] || sec.status}</span>
                </button>`
                )
                .join('')}
            </div>`
          )
          .join('');

  const songsHtml =
    state.songs.length === 0
      ? `<div class="empty-state">등록된 곡이 없습니다. 아래 버튼으로 첫 곡을 추가해 보세요.</div>`
      : state.songs
          .map((song) => {
            const secs = getSongSections(song.id);
            const todoCount = secs.filter((s) => s.status === 'todo').length;
            const almostCount = secs.filter((s) => s.status === 'almost').length;
            const doneCount = secs.filter((s) => s.status === 'done').length;
            const hasVideo = Boolean(getSongVideoFile(song.id));
            const pdfCount = getSongPdfFiles(song.id).length;
            const totalSongSec = stats.bySongSec[song.id] || 0;

            return `
            <div class="song-card">
              <div class="song-card-top">
                <button class="song-card-main" type="button" data-action="open-song" data-song-id="${escapeHtml(song.id)}">
                  <h3 class="song-title">${escapeHtml(song.title)}</h3>
                  <p class="song-artist">${escapeHtml(song.artist || '아티스트 미지정')}${song.bpm ? ` · ${song.bpm} BPM` : ''}</p>
                </button>
                <div class="chip-row">
                  <button class="btn btn-sm btn-ghost" type="button" data-action="edit-song" data-song-id="${escapeHtml(song.id)}">수정</button>
                  <button class="btn btn-sm btn-danger" type="button" data-action="delete-song" data-song-id="${escapeHtml(song.id)}">삭제</button>
                </div>
              </div>
              ${song.memo ? `<p class="song-memo">${escapeHtml(song.memo)}</p>` : ''}
              <div class="chip-row">
                <span class="badge">구간 ${secs.length}</span>
                ${todoCount ? `<span class="badge status-todo">아직 ${todoCount}</span>` : ''}
                ${almostCount ? `<span class="badge status-almost">거의 ${almostCount}</span>` : ''}
                ${doneCount ? `<span class="badge status-done">됐다 ${doneCount}</span>` : ''}
                ${hasVideo ? `<span class="badge badge-blue">영상</span>` : ''}
                ${pdfCount ? `<span class="badge badge-blue">악보 ${pdfCount}</span>` : ''}
                <span class="badge">연습 ${formatDuration(totalSongSec)}</span>
              </div>
              <button class="btn btn-blue btn-block" type="button" data-action="open-song" data-song-id="${escapeHtml(song.id)}">
                연습 화면 열기
              </button>
            </div>`;
          })
          .join('');

  els.main.innerHTML = `
    <section class="card">
      <div class="summary-grid">
        <div class="stat-box">
          <div class="stat-label">오늘 총 연습</div>
          <div class="stat-value accent">${formatDuration(stats.todaySec)}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">미해결 구간</div>
          <div class="stat-value">${unresolvedTotal}개</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">등록 곡</div>
          <div class="stat-value">${state.songs.length}곡</div>
        </div>
      </div>
    </section>

    <div class="section-header">
      <h2>미해결 구간 (아직 / 거의)</h2>
      <span class="small muted">탭하면 구간 재생</span>
    </div>
    ${unresolvedHtml}

    <div class="section-header">
      <h2>곡 목록</h2>
      <button class="btn btn-primary btn-sm" type="button" data-action="add-song">+ 곡 추가</button>
    </div>
    ${songsHtml}
  `;

  els.main.onclick = handleHomeClick;
}

async function handleHomeClick(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const songId = btn.dataset.songId;

  if (action === 'add-song') {
    openSongModal(null);
  } else if (action === 'open-song') {
    navigate('practice', { songId, highlightSectionId: null, pendingSectionPlayId: null });
  } else if (action === 'edit-song') {
    const song = state.songs.find((s) => s.id === songId);
    if (song) openSongModal(song);
  } else if (action === 'delete-song') {
    const song = state.songs.find((s) => s.id === songId);
    if (!song) return;
    if (!window.confirm(`"${song.title}" 곡과 연결된 구간·마커·영상·악보를 모두 삭제할까요?`)) return;
    if (state.activeSongId === songId) revokeVideoUrl();
    for (const f of getSongPdfFiles(songId)) revokePdfUrl(f.id);
    await deleteSongCascade(songId);
    await loadAllData();
    renderHomeView();
    showToast('곡을 삭제했습니다.');
  } else if (action === 'jump-unresolved') {
    const sectionId = btn.dataset.sectionId;
    navigate('practice', {
      songId,
      practiceTab: 'sections',
      highlightSectionId: sectionId,
      pendingSectionPlayId: sectionId
    });
  }
}

// ============================================================
// PRACTICE VIEW
// ============================================================
function stopLoopChecker() {
  if (state.loopCheckTimer) {
    clearInterval(state.loopCheckTimer);
    state.loopCheckTimer = null;
  }
}

function startLoopChecker(video) {
  stopLoopChecker();
  state.loopCheckTimer = setInterval(() => {
    if (!video || video.paused) return;
    if (state.loopEnabled && state.loopA !== null && state.loopB !== null) {
      if (video.currentTime >= state.loopB) {
        video.currentTime = state.loopA;
      }
    }
  }, 100);
}

function applyPreservesPitch(video) {
  if (!video) return;
  try {
    video.preservesPitch = true;
    video.mozPreservesPitch = true;
    video.webkitPreservesPitch = true;
  } catch {
    // ignore unsupported browser props
  }
}

function renderPracticeView() {
  const song = getActiveSong();
  if (!song) {
    els.main.innerHTML = `
      <div class="empty-state">
        <p>선택된 곡이 없습니다.</p>
        <button class="btn btn-primary" type="button" id="emptyAddSongBtn">+ 새 곡 추가</button>
      </div>`;
    document.getElementById('emptyAddSongBtn')?.addEventListener('click', () => openSongModal(null));
    return;
  }

  const videoUrl = ensureVideoUrlForSong(song.id);
  const videoFile = getSongVideoFile(song.id);

  els.main.innerHTML = `
    <div class="practice-timer-bar" id="timerBar"></div>

    <div class="chip-row" style="margin-bottom: 10px;">
      <button class="btn btn-sm" type="button" id="practiceEditSongBtn">곡 정보 수정</button>
      ${song.bpm ? `<button class="btn btn-sm btn-blue" type="button" id="loadSongBpmBtn">메트로놈 ${song.bpm} BPM</button>` : ''}
      <label class="btn btn-sm" for="videoFileInput" style="cursor:pointer;">
        ${videoFile ? '영상 교체' : '영상 불러오기'}
      </label>
      <input id="videoFileInput" type="file" accept="video/*,audio/*" class="hidden" />
      ${videoFile ? `<button class="btn btn-sm btn-danger" type="button" id="deleteVideoBtn">영상 삭제</button>` : ''}
    </div>

    <section class="video-card">
      <div class="video-stage">
        ${
          videoUrl
            ? `<video id="practiceVideo" src="${videoUrl}" playsinline preload="metadata"></video>`
            : `<div class="video-empty">
                <p style="margin:0 0 10px;">연습 영상이나 합주 녹화 파일을 불러오세요.</p>
                <label class="btn btn-primary" for="videoFileInput" style="cursor:pointer;">영상 파일 선택</label>
              </div>`
        }
      </div>

      <div class="player-controls">
        <div class="seek-wrap">
          <div id="seekOverlay" class="seek-track-overlay"></div>
          <input id="seekInput" class="seek-input" type="range" min="0" max="100" step="0.1" value="0" ${videoUrl ? '' : 'disabled'} />
        </div>
        <div class="time-row">
          <span id="curTimeLabel">0:00</span>
          <span id="abStatusLabel" class="muted"></span>
          <span id="durTimeLabel">0:00</span>
        </div>

        <div class="transport-row">
          <button class="btn transport-skip-btn" type="button" id="rewBtn" ${videoUrl ? '' : 'disabled'}>-5초</button>
          <button class="btn btn-primary transport-play-btn" type="button" id="playPauseBtn" ${videoUrl ? '' : 'disabled'}>재생</button>
          <button class="btn transport-skip-btn" type="button" id="fwdBtn" ${videoUrl ? '' : 'disabled'}>+5초</button>
        </div>

        <button class="check-btn" type="button" id="checkBtn">
          ● 체크 (현재 시점 마커)
        </button>

        <div id="quickMemoSlot"></div>

        <div class="ab-row" id="abControls"></div>

        <div class="speed-row" id="speedControls">
          ${PLAYBACK_RATES.map(
            (r) =>
              `<button class="btn btn-sm toggle-btn ${state.playbackRate === r ? 'active' : ''}" type="button" data-rate="${r}">${r}x</button>`
          ).join('')}
        </div>
      </div>
    </section>

    <div class="subtabs" id="practiceSubtabs">
      <button class="subtab-btn ${state.practiceTab === 'sections' ? 'active' : ''}" type="button" data-subtab="sections">구간</button>
      <button class="subtab-btn ${state.practiceTab === 'markers' ? 'active' : ''}" type="button" data-subtab="markers">마커</button>
      <button class="subtab-btn ${state.practiceTab === 'sheets' ? 'active' : ''}" type="button" data-subtab="sheets">악보 PDF</button>
    </div>

    <div id="practiceSubContent"></div>
  `;

  els.main.onclick = null;
  bindPracticeEvents(song);
  updateTimerUi();
  updateAbControls();
  updateSeekOverlay();
  updateQuickMemoSlot();
  updatePracticeSubContent();
}

function getVideoEl() {
  return document.getElementById('practiceVideo');
}

function bindPracticeEvents(song) {
  const video = getVideoEl();
  const seekInput = document.getElementById('seekInput');
  const curTimeLabel = document.getElementById('curTimeLabel');
  const durTimeLabel = document.getElementById('durTimeLabel');
  const playPauseBtn = document.getElementById('playPauseBtn');

  document.getElementById('practiceEditSongBtn')?.addEventListener('click', () => openSongModal(song));

  document.getElementById('loadSongBpmBtn')?.addEventListener('click', () => {
    setMetroBpm(Number(song.bpm) || 120);
    navigate('metronome');
    showToast(`메트로놈을 ${state.metroBpm} BPM으로 설정했습니다.`);
  });

  document.getElementById('videoFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const oldVideo = getSongVideoFile(song.id);
    if (oldVideo) {
      await deleteOne('files', oldVideo.id);
    }
    const record = {
      id: uid('vid'),
      songId: song.id,
      kind: 'video',
      partName: '',
      name: file.name,
      mimeType: file.type || 'video/mp4',
      size: file.size,
      blob: file,
      memberId: DEFAULT_MEMBER_ID,
      createdAt: Date.now()
    };
    await putOne('files', record);
    await loadAllData();
    renderPracticeView();
    showToast('영상을 저장했습니다.');
  });

  document.getElementById('deleteVideoBtn')?.addEventListener('click', async () => {
    const oldVideo = getSongVideoFile(song.id);
    if (!oldVideo) return;
    if (!window.confirm('이 곡의 영상을 삭제할까요?')) return;
    revokeVideoUrl();
    await deleteOne('files', oldVideo.id);
    await loadAllData();
    renderPracticeView();
    showToast('영상을 삭제했습니다.');
  });

  if (video) {
    applyPreservesPitch(video);
    video.playbackRate = state.playbackRate;

    video.addEventListener('loadedmetadata', () => {
      applyPreservesPitch(video);
      video.playbackRate = state.playbackRate;
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      seekInput.max = String(dur || 100);
      durTimeLabel.textContent = formatTime(dur);
      updateSeekOverlay();

      if (state.pendingSectionPlayId) {
        const targetId = state.pendingSectionPlayId;
        state.pendingSectionPlayId = null;
        playSectionById(targetId);
      }
    });

    video.addEventListener('timeupdate', () => {
      const t = video.currentTime || 0;
      seekInput.value = String(t);
      curTimeLabel.textContent = formatTime(t);
      if (state.loopEnabled && state.loopA !== null && state.loopB !== null && t >= state.loopB) {
        video.currentTime = state.loopA;
      }
    });

    video.addEventListener('play', () => {
      playPauseBtn.textContent = '일시정지';
      startLoopChecker(video);
      if (!state.sessionRunning) {
        state.playbackTrackStartMs = Date.now();
        state.playbackSongId = song.id;
      }
    });

    video.addEventListener('pause', () => {
      playPauseBtn.textContent = '재생';
      stopLoopChecker();
      flushPlaybackTracking();
    });

    video.addEventListener('ended', () => {
      playPauseBtn.textContent = '재생';
      stopLoopChecker();
      flushPlaybackTracking();
    });

    seekInput.addEventListener('input', () => {
      const val = Number(seekInput.value);
      if (Number.isFinite(val)) {
        video.currentTime = val;
        curTimeLabel.textContent = formatTime(val);
      }
    });

    playPauseBtn.addEventListener('click', () => {
      if (video.paused) {
        video.play().catch(() => showToast('재생을 시작할 수 없습니다.'));
      } else {
        video.pause();
      }
    });

    document.getElementById('rewBtn')?.addEventListener('click', () => {
      video.currentTime = Math.max(0, (video.currentTime || 0) - 5);
    });

    document.getElementById('fwdBtn')?.addEventListener('click', () => {
      const max = Number.isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.min(max, (video.currentTime || 0) + 5);
    });
  } else if (state.pendingSectionPlayId) {
    const sec = state.sections.find((s) => s.id === state.pendingSectionPlayId);
    state.pendingSectionPlayId = null;
    if (sec) {
      showToast(`"${sec.name}" 구간 선택됨 — 영상을 불러오면 바로 재생할 수 있어요.`);
    }
  }

  // Big 1-tap Check button
  document.getElementById('checkBtn')?.addEventListener('click', async () => {
    const curVideo = getVideoEl();
    const timeSec = curVideo ? Math.round((curVideo.currentTime || 0) * 10) / 10 : 0;
    const matchedSection = findSectionForTime(getSongSections(song.id), timeSec);
    const marker = {
      id: uid('mrk'),
      songId: song.id,
      sectionId: matchedSection ? matchedSection.id : null,
      timeSec,
      memo: '',
      memberId: DEFAULT_MEMBER_ID,
      createdAt: Date.now()
    };
    await putOne('markers', marker);
    state.markers.push(marker);
    state.lastCreatedMarkerId = marker.id;
    updateSeekOverlay();
    updateQuickMemoSlot();
    if (state.practiceTab === 'markers') updatePracticeSubContent();
    showToast(
      `체크됨 ${formatTime(timeSec)}${matchedSection ? ` · ${matchedSection.name}` : ''}`
    );
  });

  // Speed buttons
  document.getElementById('speedControls')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rate]');
    if (!btn) return;
    const rate = Number(btn.dataset.rate);
    state.playbackRate = rate;
    const curVideo = getVideoEl();
    if (curVideo) {
      applyPreservesPitch(curVideo);
      curVideo.playbackRate = rate;
    }
    document.querySelectorAll('#speedControls [data-rate]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.rate) === rate);
    });
    showToast(`배속 ${rate}x (피치 유지)`);
  });

  // Subtabs
  document.getElementById('practiceSubtabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-subtab]');
    if (!btn) return;
    state.practiceTab = btn.dataset.subtab;
    document.querySelectorAll('#practiceSubtabs [data-subtab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.subtab === state.practiceTab);
    });
    updatePracticeSubContent();
  });
}

function updateTimerUi() {
  const bar = document.getElementById('timerBar');
  const song = getActiveSong();
  if (!bar || !song) return;
  const stats = computePracticeStats(state.practiceLogs);
  const songToday = stats.todayBySongSec[song.id] || 0;
  const songTotal = stats.bySongSec[song.id] || 0;
  const liveSec =
    state.sessionRunning && state.sessionSongId === song.id
      ? Math.floor((Date.now() - state.sessionStartMs) / 1000)
      : 0;

  bar.innerHTML = `
    <div>
      <div class="small muted">이 곡 연습 시간 (오늘 / 누적)</div>
      <div>
        <strong>${formatDuration(songToday + liveSec)}</strong>
        <span class="muted"> / ${formatDuration(songTotal + liveSec)}</span>
        ${state.sessionRunning && state.sessionSongId === song.id ? ` <span class="timer-live">● ${formatTime(liveSec)}</span>` : ''}
      </div>
    </div>
    ${
      state.sessionRunning && state.sessionSongId === song.id
        ? `<button class="btn btn-danger btn-sm" type="button" id="toggleSessionBtn">연습 종료</button>`
        : `<button class="btn btn-primary btn-sm" type="button" id="toggleSessionBtn">연습 시작</button>`
    }
  `;

  document.getElementById('toggleSessionBtn')?.addEventListener('click', () => {
    if (state.sessionRunning && state.sessionSongId === song.id) {
      stopManualSession();
    } else if (state.sessionRunning) {
      stopManualSession().then(() => startManualSession(song.id));
    } else {
      startManualSession(song.id);
    }
  });
}

function updateAbControls() {
  const container = document.getElementById('abControls');
  const statusLabel = document.getElementById('abStatusLabel');
  if (!container) return;

  const hasA = state.loopA !== null;
  const hasB = state.loopB !== null;
  if (statusLabel) {
    statusLabel.textContent =
      hasA || hasB
        ? `A ${hasA ? formatTime(state.loopA) : '-'} ~ B ${hasB ? formatTime(state.loopB) : '-'}${state.loopEnabled ? ' (반복중)' : ''}`
        : '';
  }

  container.innerHTML = `
    <button class="btn btn-sm ${hasA ? 'toggle-btn active' : ''}" type="button" data-ab="set-a">A ${hasA ? formatTime(state.loopA) : '설정'}</button>
    <button class="btn btn-sm ${hasB ? 'toggle-btn active' : ''}" type="button" data-ab="set-b">B ${hasB ? formatTime(state.loopB) : '설정'}</button>
    <button class="btn btn-sm toggle-btn ${state.loopEnabled ? 'active' : ''}" type="button" data-ab="toggle">반복 ${state.loopEnabled ? 'ON' : 'OFF'}</button>
    <button class="btn btn-sm btn-ghost" type="button" data-ab="clear">초기화</button>
  `;

  container.onclick = (e) => {
    const btn = e.target.closest('[data-ab]');
    if (!btn) return;
    const act = btn.dataset.ab;
    const video = getVideoEl();
    const cur = video ? video.currentTime || 0 : 0;
    const dur = video && Number.isFinite(video.duration) ? video.duration : Infinity;

    if (act === 'set-a') {
      state.loopA = Math.round(cur * 10) / 10;
      if (state.loopB !== null && state.loopB <= state.loopA) state.loopB = null;
      showToast(`A 지점: ${formatTime(state.loopA)}`);
    } else if (act === 'set-b') {
      state.loopB = Math.round(cur * 10) / 10;
      if (state.loopA !== null) {
        const bounds = computeLoopBounds(state.loopA, state.loopB, dur);
        if (bounds) {
          state.loopA = bounds.a;
          state.loopB = bounds.b;
          state.loopEnabled = true;
        }
      }
      showToast(`B 지점: ${formatTime(state.loopB)}`);
    } else if (act === 'toggle') {
      if (state.loopA === null || state.loopB === null) {
        showToast('먼저 A와 B 지점을 설정하거나 구간을 선택하세요.');
        return;
      }
      state.loopEnabled = !state.loopEnabled;
      if (state.loopEnabled && video) {
        video.currentTime = state.loopA;
        video.play().catch(() => {});
      }
    } else if (act === 'clear') {
      state.loopA = null;
      state.loopB = null;
      state.loopEnabled = false;
    }
    updateAbControls();
    updateSeekOverlay();
  };
}

function updateSeekOverlay() {
  const overlay = document.getElementById('seekOverlay');
  const video = getVideoEl();
  const song = getActiveSong();
  if (!overlay || !song) return;

  const dur = video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  if (!dur) {
    overlay.innerHTML = '';
    return;
  }

  let html = '';
  if (state.loopA !== null && state.loopB !== null) {
    const leftPct = clamp((state.loopA / dur) * 100, 0, 100);
    const widthPct = clamp(((state.loopB - state.loopA) / dur) * 100, 0, 100 - leftPct);
    html += `<div class="seek-ab-range" style="left:${leftPct}%;width:${widthPct}%;"></div>`;
  }

  const markers = getSongMarkers(song.id);
  for (const m of markers) {
    const pct = clamp((m.timeSec / dur) * 100, 0, 100);
    html += `<div class="seek-marker-dot" style="left:${pct}%;"></div>`;
  }
  overlay.innerHTML = html;
}

function updateQuickMemoSlot() {
  const slot = document.getElementById('quickMemoSlot');
  if (!slot) return;
  if (!state.lastCreatedMarkerId) {
    slot.innerHTML = '';
    return;
  }
  const marker = state.markers.find((m) => m.id === state.lastCreatedMarkerId);
  if (!marker) {
    slot.innerHTML = '';
    return;
  }

  slot.innerHTML = `
    <form class="quick-memo-bar" id="quickMemoForm">
      <input id="quickMemoInput" type="text" placeholder="${formatTime(marker.timeSec)} 체크 메모 입력 (선택)..." value="${escapeHtml(marker.memo || '')}" />
      <button class="btn btn-primary btn-sm" type="submit">저장</button>
      <button class="btn btn-ghost btn-sm" type="button" id="closeQuickMemoBtn">닫기</button>
    </form>
  `;

  document.getElementById('quickMemoForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = document.getElementById('quickMemoInput').value.trim();
    marker.memo = val;
    await putOne('markers', marker);
    state.lastCreatedMarkerId = null;
    updateQuickMemoSlot();
    if (state.practiceTab === 'markers') updatePracticeSubContent();
    showToast('마커 메모를 저장했습니다.');
  });

  document.getElementById('closeQuickMemoBtn')?.addEventListener('click', () => {
    state.lastCreatedMarkerId = null;
    updateQuickMemoSlot();
  });
}

function playSectionById(sectionId) {
  const sec = state.sections.find((s) => s.id === sectionId);
  if (!sec) return;
  state.highlightSectionId = sec.id;
  const video = getVideoEl();
  const dur = video && Number.isFinite(video.duration) ? video.duration : Infinity;
  const bounds = computeLoopBounds(sec.startSec, sec.endSec, dur);
  if (bounds) {
    state.loopA = bounds.a;
    state.loopB = bounds.b;
    state.loopEnabled = true;
  } else {
    state.loopA = Number(sec.startSec) || 0;
    state.loopB = null;
    state.loopEnabled = false;
  }
  updateAbControls();
  updateSeekOverlay();
  if (state.practiceTab === 'sections') updatePracticeSubContent();

  if (video) {
    video.currentTime = Number(sec.startSec) || 0;
    video.play().catch(() => {});
    showToast(`"${sec.name}" 구간 반복 재생`);
  } else {
    showToast(`"${sec.name}" 구간 선택됨 (영상을 불러와 재생하세요)`);
  }
}

function updatePracticeSubContent() {
  const container = document.getElementById('practiceSubContent');
  const song = getActiveSong();
  if (!container || !song) return;

  if (state.practiceTab === 'sections') {
    renderSectionsSubtab(container, song);
  } else if (state.practiceTab === 'markers') {
    renderMarkersSubtab(container, song);
  } else {
    renderSheetsSubtab(container, song);
  }
}

function renderSectionsSubtab(container, song) {
  const secs = getSongSections(song.id);
  const pdfs = getSongPdfFiles(song.id);

  container.innerHTML = `
    <div class="section-header" style="margin-top:4px;">
      <h2>구간 목록 (${secs.length})</h2>
      <button class="btn btn-primary btn-sm" type="button" data-sec-act="add">+ 구간 추가</button>
    </div>
    ${
      secs.length === 0
        ? `<div class="empty-state">인트로, 벌스, 후렴 등 연습 구간을 추가해 보세요.</div>`
        : secs
            .map((sec) => {
              const linkedPdf = sec.sheetPart
                ? pdfs.find((p) => p.partName.toLowerCase() === sec.sheetPart.toLowerCase())
                : null;
              return `
              <div class="item-card ${state.highlightSectionId === sec.id ? 'highlight' : ''}">
                <div class="item-row">
                  <div>
                    <div class="item-title">${escapeHtml(sec.name)}</div>
                    <div class="small muted">${formatTime(sec.startSec)} ~ ${formatTime(sec.endSec)}</div>
                  </div>
                  <button class="status-chip status-${escapeHtml(sec.status)}" type="button" data-sec-act="toggle-status" data-id="${escapeHtml(sec.id)}" title="상태 변경">
                    ${STATUS_LABEL[sec.status] || sec.status}
                  </button>
                </div>
                <div class="chip-row">
                  <button class="btn btn-sm btn-primary" type="button" data-sec-act="play" data-id="${escapeHtml(sec.id)}">▶ 구간 반복</button>
                  ${
                    sec.sheetPart
                      ? `<button class="btn btn-sm btn-blue" type="button" data-sec-act="open-sheet" data-id="${escapeHtml(sec.id)}">악보: ${escapeHtml(sec.sheetPart)} p.${sec.sheetPage || 1}${linkedPdf ? '' : ' (미등록)'}</button>`
                      : ''
                  }
                  <button class="btn btn-sm btn-ghost" type="button" data-sec-act="edit" data-id="${escapeHtml(sec.id)}">수정</button>
                  <button class="btn btn-sm btn-danger" type="button" data-sec-act="delete" data-id="${escapeHtml(sec.id)}">삭제</button>
                </div>
              </div>`;
            })
            .join('')
    }
  `;

  container.onclick = async (e) => {
    const btn = e.target.closest('[data-sec-act]');
    if (!btn) return;
    const act = btn.dataset.secAct;
    const id = btn.dataset.id;
    const sec = state.sections.find((s) => s.id === id);

    if (act === 'add') {
      openSectionModal(song, null);
    } else if (act === 'edit' && sec) {
      openSectionModal(song, sec);
    } else if (act === 'play' && sec) {
      playSectionById(sec.id);
    } else if (act === 'toggle-status' && sec) {
      sec.status = nextStatus(sec.status);
      await putOne('sections', sec);
      updatePracticeSubContent();
    } else if (act === 'open-sheet' && sec) {
      const pdf = getSongPdfFiles(song.id).find(
        (p) => p.partName.toLowerCase() === (sec.sheetPart || '').toLowerCase()
      );
      if (!pdf) {
        showToast(`"${sec.sheetPart}" 파트 PDF를 악보 탭에서 먼저 등록해 주세요.`);
        return;
      }
      openPdfModal(pdf, sec.sheetPage || 1);
    } else if (act === 'delete' && sec) {
      if (!window.confirm(`"${sec.name}" 구간을 삭제할까요?`)) return;
      await deleteOne('sections', sec.id);
      state.sections = state.sections.filter((s) => s.id !== sec.id);
      updatePracticeSubContent();
      showToast('구간을 삭제했습니다.');
    }
  };
}

function renderMarkersSubtab(container, song) {
  const markers = getSongMarkers(song.id);
  const secs = getSongSections(song.id);

  container.innerHTML = `
    <div class="section-header" style="margin-top:4px;">
      <h2>체크 마커 (${markers.length})</h2>
      <span class="small muted">탭하면 시점 이동</span>
    </div>
    ${
      markers.length === 0
        ? `<div class="empty-state">재생 중 위의 큰 '체크' 버튼을 누르면 현재 시점에 마커가 생성됩니다.</div>`
        : markers
            .map((m) => {
              const sec = secs.find((s) => s.id === m.sectionId);
              return `
              <div class="item-card">
                <div class="item-row">
                  <button type="button" style="text-align:left;flex:1;" data-mrk-act="jump" data-id="${escapeHtml(m.id)}">
                    <div class="item-title">
                      ${formatTime(m.timeSec, true)}
                      ${sec ? `<span class="badge badge-blue" style="margin-left:6px;">${escapeHtml(sec.name)}</span>` : ''}
                    </div>
                    <div class="small muted">${escapeHtml(m.memo || '메모 없음 (수정으로 입력)')}</div>
                  </button>
                </div>
                <div class="chip-row">
                  <button class="btn btn-sm" type="button" data-mrk-act="loop-around" data-id="${escapeHtml(m.id)}">±5초 반복</button>
                  <button class="btn btn-sm btn-ghost" type="button" data-mrk-act="set-a" data-id="${escapeHtml(m.id)}">A로</button>
                  <button class="btn btn-sm btn-ghost" type="button" data-mrk-act="set-b" data-id="${escapeHtml(m.id)}">B로</button>
                  <button class="btn btn-sm btn-ghost" type="button" data-mrk-act="edit-memo" data-id="${escapeHtml(m.id)}">메모</button>
                  <button class="btn btn-sm btn-danger" type="button" data-mrk-act="delete" data-id="${escapeHtml(m.id)}">삭제</button>
                </div>
              </div>`;
            })
            .join('')
    }
  `;

  container.onclick = async (e) => {
    const btn = e.target.closest('[data-mrk-act]');
    if (!btn) return;
    const act = btn.dataset.mrkAct;
    const id = btn.dataset.id;
    const marker = state.markers.find((m) => m.id === id);
    if (!marker) return;
    const video = getVideoEl();
    const dur = video && Number.isFinite(video.duration) ? video.duration : Infinity;

    if (act === 'jump') {
      if (video) {
        video.currentTime = marker.timeSec;
        video.play().catch(() => {});
      } else {
        showToast('영상을 불러오면 해당 시점으로 점프할 수 있습니다.');
      }
    } else if (act === 'loop-around') {
      const bounds = computeLoopBounds(Math.max(0, marker.timeSec - 5), marker.timeSec + 5, dur);
      if (bounds) {
        state.loopA = bounds.a;
        state.loopB = bounds.b;
        state.loopEnabled = true;
        updateAbControls();
        updateSeekOverlay();
        if (video) {
          video.currentTime = bounds.a;
          video.play().catch(() => {});
        }
        showToast(`${formatTime(bounds.a)} ~ ${formatTime(bounds.b)} 반복`);
      }
    } else if (act === 'set-a') {
      state.loopA = marker.timeSec;
      if (state.loopB !== null && state.loopB <= state.loopA) state.loopB = null;
      updateAbControls();
      updateSeekOverlay();
      showToast(`A 지점: ${formatTime(state.loopA)}`);
    } else if (act === 'set-b') {
      state.loopB = marker.timeSec;
      if (state.loopA !== null) {
        const bounds = computeLoopBounds(state.loopA, state.loopB, dur);
        if (bounds) {
          state.loopA = bounds.a;
          state.loopB = bounds.b;
          state.loopEnabled = true;
        }
      }
      updateAbControls();
      updateSeekOverlay();
      showToast(`B 지점: ${formatTime(state.loopB)}`);
    } else if (act === 'edit-memo') {
      const next = window.prompt('마커 메모 입력:', marker.memo || '');
      if (next === null) return;
      marker.memo = next.trim();
      await putOne('markers', marker);
      updatePracticeSubContent();
      showToast('마커 메모를 저장했습니다.');
    } else if (act === 'delete') {
      await deleteOne('markers', marker.id);
      state.markers = state.markers.filter((m) => m.id !== marker.id);
      if (state.lastCreatedMarkerId === marker.id) {
        state.lastCreatedMarkerId = null;
        updateQuickMemoSlot();
      }
      updateSeekOverlay();
      updatePracticeSubContent();
      showToast('마커를 삭제했습니다.');
    }
  };
}

function renderSheetsSubtab(container, song) {
  const pdfs = getSongPdfFiles(song.id);

  container.innerHTML = `
    <div class="card">
      <div class="item-title" style="margin-bottom:8px;">파트별 PDF 악보 등록</div>
      <div class="chip-row" style="margin-bottom:8px;">
        ${PART_PRESETS.map((p) => `<button class="btn btn-sm btn-ghost" type="button" data-part-preset="${p}">${p}</button>`).join('')}
      </div>
      <div class="field">
        <label for="pdfPartInput">파트 이름 (자유 입력)</label>
        <input id="pdfPartInput" type="text" placeholder="예: 기타, 베이스, 드럼, 보컬, 풀스코어" />
      </div>
      <div class="field">
        <label for="pdfFileInput">PDF 파일 선택</label>
        <input id="pdfFileInput" type="file" accept="application/pdf,.pdf" />
      </div>
      <button class="btn btn-primary btn-block" type="button" id="uploadPdfBtn">악보 저장</button>
    </div>

    <div class="section-header">
      <h2>등록된 악보 (${pdfs.length})</h2>
    </div>
    ${
      pdfs.length === 0
        ? `<div class="empty-state">등록된 PDF 악보가 없습니다. 위에서 파트별 악보를 등록해 보세요.</div>`
        : pdfs
            .map(
              (pdf) => `
            <div class="item-card">
              <div class="item-row">
                <div>
                  <div class="item-title">${escapeHtml(pdf.partName)}</div>
                  <div class="small muted">${escapeHtml(pdf.name)} · ${Math.max(1, Math.round((pdf.size || 0) / 1024))} KB</div>
                </div>
                <div class="chip-row">
                  <button class="btn btn-sm btn-blue" type="button" data-pdf-act="open" data-id="${escapeHtml(pdf.id)}">열기</button>
                  <button class="btn btn-sm btn-danger" type="button" data-pdf-act="delete" data-id="${escapeHtml(pdf.id)}">삭제</button>
                </div>
              </div>
            </div>`
            )
            .join('')
    }
  `;

  container.onclick = async (e) => {
    const presetBtn = e.target.closest('[data-part-preset]');
    if (presetBtn) {
      const input = document.getElementById('pdfPartInput');
      if (input) input.value = presetBtn.dataset.partPreset;
      return;
    }

    const pdfBtn = e.target.closest('[data-pdf-act]');
    if (!pdfBtn) return;
    const act = pdfBtn.dataset.pdfAct;
    const pdf = state.files.find((f) => f.id === pdfBtn.dataset.id);
    if (!pdf) return;

    if (act === 'open') {
      openPdfModal(pdf, 1);
    } else if (act === 'delete') {
      if (!window.confirm(`"${pdf.partName}" 악보를 삭제할까요?`)) return;
      revokePdfUrl(pdf.id);
      await deleteOne('files', pdf.id);
      state.files = state.files.filter((f) => f.id !== pdf.id);
      updatePracticeSubContent();
      showToast('악보를 삭제했습니다.');
    }
  };

  document.getElementById('uploadPdfBtn')?.addEventListener('click', async () => {
    const partInput = document.getElementById('pdfPartInput');
    const fileInput = document.getElementById('pdfFileInput');
    const partName = partInput.value.trim();
    const file = fileInput.files?.[0];
    if (!partName) {
      showToast('파트 이름을 입력해 주세요.');
      partInput.focus();
      return;
    }
    if (!file) {
      showToast('PDF 파일을 선택해 주세요.');
      return;
    }
    const record = {
      id: uid('pdf'),
      songId: song.id,
      kind: 'pdf',
      partName,
      name: file.name,
      mimeType: file.type || 'application/pdf',
      size: file.size,
      blob: file,
      memberId: DEFAULT_MEMBER_ID,
      createdAt: Date.now()
    };
    await putOne('files', record);
    state.files.push(record);
    updatePracticeSubContent();
    showToast(`"${partName}" 악보를 저장했습니다.`);
  });
}

// ============================================================
// METRONOME VIEW
// ============================================================
function saveMetronomeSettings() {
  try {
    window.localStorage.setItem(
      METRO_STORAGE_KEY,
      JSON.stringify({
        bpm: state.metroBpm,
        beats: state.metroBeats,
        subdivision: state.metroSubdivision,
        sound: state.metroSound,
        timerMinutes: state.metroTimerMinutes,
        accents: state.metroAccents,
        volume: state.metroVolume
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function getSoundLabel(soundId) {
  return SOUND_TYPES.find((s) => s.id === soundId)?.label || '메트로놈';
}

function getSubdivisionIconSvg(sub) {
  if (sub === 1) {
    return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <ellipse cx="10.5" cy="17.5" rx="3.5" ry="2.6" transform="rotate(-18 10.5 17.5)" fill="currentColor"/>
      <path d="M13.5 16.5V5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>`;
  }
  if (sub === 2) {
    return `<svg width="22" height="20" viewBox="0 0 26 24" fill="none" aria-hidden="true">
      <ellipse cx="7" cy="17.5" rx="3" ry="2.3" transform="rotate(-18 7 17.5)" fill="currentColor"/>
      <ellipse cx="17.5" cy="17.5" rx="3" ry="2.3" transform="rotate(-18 17.5 17.5)" fill="currentColor"/>
      <path d="M9.6 16.6V6.5H20.1V16.6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  if (sub === 3) {
    return `<svg width="24" height="20" viewBox="0 0 28 24" fill="none" aria-hidden="true">
      <text x="14" y="6.5" text-anchor="middle" fill="currentColor" font-size="7.5" font-weight="700">3</text>
      <ellipse cx="5.5" cy="18.5" rx="2.5" ry="2" transform="rotate(-16 5.5 18.5)" fill="currentColor"/>
      <ellipse cx="13.5" cy="18.5" rx="2.5" ry="2" transform="rotate(-16 13.5 18.5)" fill="currentColor"/>
      <ellipse cx="21.5" cy="18.5" rx="2.5" ry="2" transform="rotate(-16 21.5 18.5)" fill="currentColor"/>
      <path d="M7.6 17.8V9.5H23.6V17.8M15.6 9.5V17.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg width="24" height="20" viewBox="0 0 28 24" fill="none" aria-hidden="true">
    <ellipse cx="4.5" cy="18.5" rx="2.2" ry="1.8" transform="rotate(-16 4.5 18.5)" fill="currentColor"/>
    <ellipse cx="10.5" cy="18.5" rx="2.2" ry="1.8" transform="rotate(-16 10.5 18.5)" fill="currentColor"/>
    <ellipse cx="16.5" cy="18.5" rx="2.2" ry="1.8" transform="rotate(-16 16.5 18.5)" fill="currentColor"/>
    <ellipse cx="22.5" cy="18.5" rx="2.2" ry="1.8" transform="rotate(-16 22.5 18.5)" fill="currentColor"/>
    <path d="M6.4 17.8V6.5H24.4V17.8M12.4 6.5V17.8M18.4 6.5V17.8M6.4 10H24.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
  </svg>`;
}

function getPlayStopIconSvg(isRunning) {
  if (isRunning) {
    return `<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2.5"/>
    </svg>`;
  }
  return `<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.8-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"/>
  </svg>`;
}

function buildBeatBarsHtml() {
  const bars = [];
  for (let i = 0; i < state.metroBeats; i++) {
    const beatLevel = state.metroAccents[i] ?? (i === 0 ? 3 : 2);
    const levelMeta = BEAT_LEVEL_META[beatLevel] || BEAT_LEVEL_META[2];
    const isAccented = beatLevel === 3;
    const isActive = state.metroRunning && state.metroActiveBeat === i;
    const subDotsHtml =
      state.metroSubdivision > 1
        ? `<span class="metro-sub-dots" aria-hidden="true">${Array.from({ length: state.metroSubdivision })
            .map(
              (_, sIdx) =>
                `<span class="metro-sub-dot ${isActive && state.metroActiveSub === sIdx ? 'active' : ''}" data-sub="${sIdx}"></span>`
            )
            .join('')}</span>`
        : '';

    bars.push(`
      <button
        type="button"
        class="metro-bar-btn level-${beatLevel} ${isAccented ? 'accented' : ''} ${isActive ? 'active' : ''}"
        data-beat-bar="${i}"
        data-beat-level="${beatLevel}"
        aria-label="${i + 1}번 박자 강도 ${levelMeta.label}, 눌러서 변경"
        title="${i + 1}번 박자 · ${levelMeta.label}"
      >
        <span class="metro-bar-track">
          <span class="metro-bar-fill" style="height:${levelMeta.height}%"></span>
        </span>
        <span class="metro-bar-level-label">${levelMeta.label}</span>
        ${subDotsHtml}
      </button>
    `);
  }
  return bars.join('');
}

function stopMetroTimer() {
  if (state.metroTimerId !== null) {
    clearInterval(state.metroTimerId);
    state.metroTimerId = null;
  }
}

function startMetroTimer() {
  stopMetroTimer();
  if (state.metroTimerMinutes <= 0) return;
  if (state.metroTimerRemainingSec <= 0) {
    state.metroTimerRemainingSec = state.metroTimerMinutes * 60;
  }
  updateMetroTimerUi();
  state.metroTimerId = window.setInterval(() => {
    if (!state.metroRunning) {
      stopMetroTimer();
      return;
    }
    state.metroTimerRemainingSec = Math.max(0, state.metroTimerRemainingSec - 1);
    updateMetroTimerUi();
    if (state.metroTimerRemainingSec <= 0) {
      stopMetronome();
      state.metroTimerRemainingSec = state.metroTimerMinutes * 60;
      updateMetroTimerUi();
      showToast('타이머가 종료되어 메트로놈을 정지했습니다.');
    }
  }, 1000);
}

function startMetronome() {
  metronome.start();
  state.metroRunning = true;
  startMetroTimer();
  updateMetroPlayBtnUi();
}

function stopMetronome() {
  metronome.stop();
  stopMetroTimer();
  state.metroRunning = false;
  state.metroActiveBeat = -1;
  state.metroActiveSub = -1;
  updateMetronomeBars(-1, -1);
  updateMetroPlayBtnUi();
}

function toggleMetronome() {
  if (state.metroRunning) {
    stopMetronome();
  } else {
    startMetronome();
  }
}

function setMetroTimerMinutes(minutes) {
  state.metroTimerMinutes = minutes;
  state.metroTimerRemainingSec = minutes * 60;
  saveMetronomeSettings();
  if (state.metroRunning) {
    if (minutes > 0) {
      startMetroTimer();
    } else {
      stopMetroTimer();
    }
  }
  updateMetroTimerUi();
}

function updateMetroTimerUi() {
  const pill = document.getElementById('metroTimerBtn');
  if (!pill) return;
  const isEnabled = state.metroTimerMinutes > 0;
  pill.classList.toggle('active', isEnabled);
  const textEl = pill.querySelector('.metro-timer-text');
  if (textEl) {
    textEl.textContent = isEnabled ? formatTimerClock(state.metroTimerRemainingSec) : '타이머 끄기';
  }
  pill.setAttribute(
    'aria-label',
    isEnabled ? `타이머 ${formatTimerClock(state.metroTimerRemainingSec)} 남음, 설정 열기` : '타이머 꺼짐, 설정 열기'
  );
}

function updateMetroPlayBtnUi() {
  const btn = document.getElementById('metroStartBtn');
  if (!btn) return;
  btn.classList.toggle('running', state.metroRunning);
  btn.setAttribute('aria-label', state.metroRunning ? '메트로놈 정지' : '메트로놈 시작');
  btn.innerHTML = getPlayStopIconSvg(state.metroRunning);
}

function bindBpmHoldButton(btn, delta) {
  if (!btn) return;
  let delayTimer = null;
  let repeatTimer = null;

  const stopHold = () => {
    clearTimeout(delayTimer);
    clearInterval(repeatTimer);
    delayTimer = null;
    repeatTimer = null;
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    setMetroBpm(state.metroBpm + delta);
    stopHold();
    delayTimer = window.setTimeout(() => {
      repeatTimer = window.setInterval(() => {
        setMetroBpm(state.metroBpm + delta);
      }, 75);
    }, 360);
  });

  btn.addEventListener('pointerup', stopHold);
  btn.addEventListener('pointerleave', stopHold);
  btn.addEventListener('pointercancel', stopHold);

  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setMetroBpm(state.metroBpm + delta);
    }
  });
}

function renderMetronomeView() {
  const songsWithBpm = state.songs.filter((s) => Number(s.bpm) >= MIN_BPM && Number(s.bpm) <= MAX_BPM);
  const subMeta = SUBDIVISION_META[state.metroSubdivision] || SUBDIVISION_META[1];
  const timerEnabled = state.metroTimerMinutes > 0;

  els.main.innerHTML = `
    <section class="card metro-card">
      <div class="metro-bars-stage" id="metroBeatBars" role="group" aria-label="박자 시각화 (바를 눌러 강도 강·중·약·무음 순환)">
        ${buildBeatBarsHtml()}
      </div>

      <div class="metro-beats-row">
        <div class="metro-beats-control">
          <div class="metro-beats-head">
            <label for="metroBeatsSlider" class="metro-beats-label">박자: <strong id="metroBeatsVal">${state.metroBeats}</strong></label>
          </div>
          <input
            id="metroBeatsSlider"
            class="metro-range metro-range-blue"
            type="range"
            min="${MIN_BEATS}"
            max="${MAX_BEATS}"
            step="1"
            value="${state.metroBeats}"
            aria-label="박자 수 조절"
          />
        </div>
        <button
          id="metroSubBtn"
          class="metro-sub-btn ${state.metroSubdivision > 1 ? 'active' : ''}"
          type="button"
          aria-label="${subMeta.ariaLabel} (눌러서 변경)"
          title="세분화 변경"
        >
          <span class="metro-sub-icon">${getSubdivisionIconSvg(state.metroSubdivision)}</span>
          <span class="metro-sub-label">${subMeta.label}</span>
        </button>
      </div>

      <div class="metro-bpm-section">
        <div class="metro-bpm-caption">BPM</div>
        <div class="metro-bpm-row">
          <button
            id="metroBpmMinus"
            class="metro-circle-btn"
            type="button"
            aria-label="BPM 감소 (길게 눌러 연속 변경)"
          >−</button>
          <div class="bpm-display" id="metroBpmVal">${state.metroBpm}</div>
          <button
            id="metroBpmPlus"
            class="metro-circle-btn"
            type="button"
            aria-label="BPM 증가 (길게 눌러 연속 변경)"
          >+</button>
        </div>

        <input
          id="metroSlider"
          class="metro-range metro-slider"
          type="range"
          min="${MIN_BPM}"
          max="${MAX_BPM}"
          step="1"
          value="${state.metroBpm}"
          aria-label="BPM 슬라이더"
        />

        <div class="metro-tempo-name" id="metroTempoName">${getTempoName(state.metroBpm)}</div>
      </div>

      <div class="metro-timer-row">
        <button
          id="metroTimerBtn"
          class="metro-timer-pill ${timerEnabled ? 'active' : ''}"
          type="button"
          aria-label="${timerEnabled ? `타이머 ${formatTimerClock(state.metroTimerRemainingSec)} 남음, 설정 열기` : '타이머 꺼짐, 설정 열기'}"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="13" r="8"/>
            <path d="M12 9v4l2.5 1.5"/>
            <path d="M9 2h6"/>
          </svg>
          <span class="metro-timer-text">${timerEnabled ? formatTimerClock(state.metroTimerRemainingSec) : '타이머 끄기'}</span>
        </button>
      </div>

      <div class="metro-bottom-actions">
        <div class="metro-side-action">
          <button
            id="metroSettingsBtn"
            class="metro-aux-btn"
            type="button"
            aria-label="박자 소리 설정"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </button>
          <span class="metro-side-caption" id="metroSoundCaption">${escapeHtml(getSoundLabel(state.metroSound))}</span>
        </div>

        <button
          id="metroStartBtn"
          class="metro-play-btn ${state.metroRunning ? 'running' : ''}"
          type="button"
          aria-label="${state.metroRunning ? '메트로놈 정지' : '메트로놈 시작'}"
        >
          ${getPlayStopIconSvg(state.metroRunning)}
        </button>

        <div class="metro-side-action">
          <button
            id="metroTapBtn"
            class="metro-aux-btn"
            type="button"
            aria-label="탭 템포"
          >
            <span class="metro-tap-text">TAP</span>
          </button>
          <span class="metro-side-caption">탭 템포</span>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="item-title" style="margin-bottom:8px;">곡 BPM 불러오기</div>
      ${
        songsWithBpm.length === 0
          ? `<div class="small muted">BPM이 설정된 곡이 없습니다.</div>`
          : `<div class="chip-row">
              ${songsWithBpm
                .map(
                  (s) =>
                    `<button class="btn btn-sm" type="button" data-load-bpm="${s.bpm}">${escapeHtml(s.title)} (${s.bpm})</button>`
                )
                .join('')}
            </div>`
      }
    </section>
  `;

  els.main.onclick = (e) => {
    const barBtn = e.target.closest('[data-beat-bar]');
    if (barBtn) {
      const idx = Number(barBtn.dataset.beatBar);
      if (Number.isInteger(idx) && idx >= 0 && idx < state.metroBeats) {
        const nextAccents = [...state.metroAccents];
        nextAccents[idx] = nextBeatLevel(nextAccents[idx]);
        state.metroAccents = normalizeAccents(state.metroBeats, nextAccents);
        metronome.setAccents(state.metroAccents);
        saveMetronomeSettings();
        const level = state.metroAccents[idx];
        const meta = BEAT_LEVEL_META[level];
        barBtn.dataset.beatLevel = String(level);
        barBtn.className = barBtn.className.replace(/level-\d/, `level-${level}`);
        barBtn.classList.toggle('accented', level === 3);
        barBtn.setAttribute('aria-label', `${idx + 1}번 박자 강도 ${meta.label}, 눌러서 변경`);
        barBtn.title = `${idx + 1}번 박자 · ${meta.label}`;
        const fill = barBtn.querySelector('.metro-bar-fill');
        if (fill) fill.style.height = `${meta.height}%`;
        const label = barBtn.querySelector('.metro-bar-level-label');
        if (label) label.textContent = meta.label;
        if (level > 0) metronome.previewSound(state.metroSound);
      }
      return;
    }

    const loadBtn = e.target.closest('[data-load-bpm]');
    if (loadBtn) {
      setMetroBpm(Number(loadBtn.dataset.loadBpm));
      showToast(`${state.metroBpm} BPM 적용됨`);
    }
  };

  bindBpmHoldButton(document.getElementById('metroBpmMinus'), -1);
  bindBpmHoldButton(document.getElementById('metroBpmPlus'), 1);

  document.getElementById('metroSlider')?.addEventListener('input', (e) => {
    setMetroBpm(Number(e.target.value));
  });

  document.getElementById('metroBeatsSlider')?.addEventListener('input', (e) => {
    setMetroBeats(Number(e.target.value));
  });

  document.getElementById('metroSubBtn')?.addEventListener('click', () => {
    const idx = SUBDIVISIONS.indexOf(state.metroSubdivision);
    const nextSub = SUBDIVISIONS[(idx + 1) % SUBDIVISIONS.length];
    setMetroSubdivision(nextSub);
  });

  document.getElementById('metroTimerBtn')?.addEventListener('click', openMetroTimerModal);
  document.getElementById('metroSettingsBtn')?.addEventListener('click', openMetroSoundModal);
  document.getElementById('metroStartBtn')?.addEventListener('click', toggleMetronome);

  document.getElementById('metroTapBtn')?.addEventListener('click', () => {
    const now = performance.now();
    if (state.tapTimes.length > 0 && now - state.tapTimes[state.tapTimes.length - 1] > 2000) {
      state.tapTimes = [];
    }
    state.tapTimes.push(now);
    if (state.tapTimes.length > 5) state.tapTimes.shift();
    if (state.tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < state.tapTimes.length; i++) {
        sum += state.tapTimes[i] - state.tapTimes[i - 1];
      }
      const avgMs = sum / (state.tapTimes.length - 1);
      const bpm = Math.round(60000 / avgMs);
      setMetroBpm(bpm);
    }
  });
}

function setMetroBpm(bpm) {
  state.metroBpm = clampBpm(bpm);
  metronome.setBpm(state.metroBpm);
  saveMetronomeSettings();
  const valEl = document.getElementById('metroBpmVal');
  const sliderEl = document.getElementById('metroSlider');
  const tempoEl = document.getElementById('metroTempoName');
  if (valEl) valEl.textContent = String(state.metroBpm);
  if (sliderEl) sliderEl.value = String(state.metroBpm);
  if (tempoEl) tempoEl.textContent = getTempoName(state.metroBpm);
  if (state.view === 'metronome') updateChrome();
}

function setMetroBeats(beats) {
  state.metroBeats = clampBeats(beats);
  state.metroAccents = normalizeAccents(state.metroBeats, state.metroAccents);
  metronome.setBeats(state.metroBeats, state.metroAccents);
  saveMetronomeSettings();

  const valEl = document.getElementById('metroBeatsVal');
  const barsEl = document.getElementById('metroBeatBars');
  if (valEl) valEl.textContent = String(state.metroBeats);
  if (barsEl) barsEl.innerHTML = buildBeatBarsHtml();
  if (state.view === 'metronome') updateChrome();
}

function setMetroSubdivision(subdivision) {
  state.metroSubdivision = subdivision;
  metronome.setSubdivision(subdivision);
  saveMetronomeSettings();

  const subMeta = SUBDIVISION_META[subdivision] || SUBDIVISION_META[1];
  const btn = document.getElementById('metroSubBtn');
  if (btn) {
    btn.classList.toggle('active', subdivision > 1);
    btn.setAttribute('aria-label', `${subMeta.ariaLabel} (눌러서 변경)`);
    btn.innerHTML = `
      <span class="metro-sub-icon">${getSubdivisionIconSvg(subdivision)}</span>
      <span class="metro-sub-label">${subMeta.label}</span>
    `;
  }
  const barsEl = document.getElementById('metroBeatBars');
  if (barsEl) barsEl.innerHTML = buildBeatBarsHtml();
}

function updateMetronomeBars(activeBeat, activeSub = 0) {
  const bars = document.querySelectorAll('#metroBeatBars .metro-bar-btn');
  bars.forEach((bar, idx) => {
    const isActive = idx === activeBeat;
    bar.classList.toggle('active', isActive);
    const subDots = bar.querySelectorAll('.metro-sub-dot');
    if (subDots.length > 0) {
      subDots.forEach((dot, sIdx) => {
        dot.classList.toggle('active', isActive && sIdx === activeSub);
      });
    }
  });
}

function openMetroSoundModal() {
  openModal(`
    <div class="metro-sound-sticky">
    <div class="modal-header">
      <h3>박자 소리 선택</h3>
      <button class="icon-btn" type="button" id="closeModalBtn" aria-label="닫기">✕</button>
    </div>
    <div class="metro-volume-row">
      <label for="metroVolumeSlider">소리 크기</label>
      <input id="metroVolumeSlider" class="metro-range" type="range" min="0" max="200" step="1" value="${state.metroVolume}" aria-label="메트로놈 소리 크기" />
      <strong id="metroVolumeVal">${state.metroVolume}%</strong>
    </div>
    </div>
    <div class="metro-sound-section-label">기본</div>
    <div class="metro-radio-list" role="radiogroup" aria-label="박자 소리 목록">
      ${SOUND_TYPES.map(
        (sound) => `
          <label class="metro-radio-item ${state.metroSound === sound.id ? 'selected' : ''}">
            <input
              type="radio"
              name="metroSoundOption"
              value="${sound.id}"
              ${state.metroSound === sound.id ? 'checked' : ''}
            />
            <span class="metro-radio-circle" aria-hidden="true"></span>
            <span class="metro-radio-body">
              <span class="metro-radio-title">${escapeHtml(sound.label)}</span>
              <span class="metro-radio-desc">${escapeHtml(sound.description)}</span>
            </span>
          </label>
        `
      ).join('')}
    </div>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('metroVolumeSlider')?.addEventListener('input', (e) => {
    state.metroVolume = normalizeVolume(e.target.value);
    metronome.setVolume(state.metroVolume);
    saveMetronomeSettings();
    const val = document.getElementById('metroVolumeVal');
    if (val) val.textContent = `${state.metroVolume}%`;
  });
  document.getElementById('metroVolumeSlider')?.addEventListener('change', () => {
    metronome.previewSound(state.metroSound);
  });
  const radios = els.modalCard.querySelectorAll('input[name="metroSoundOption"]');
  radios.forEach((input) => {
    input.addEventListener('change', (e) => {
      const soundId = e.target.value;
      state.metroSound = soundId;
      metronome.setSound(soundId);
      saveMetronomeSettings();
      metronome.previewSound(soundId);

      els.modalCard.querySelectorAll('.metro-radio-item').forEach((item) => {
        const itemInput = item.querySelector('input');
        item.classList.toggle('selected', itemInput?.value === soundId);
      });
      const caption = document.getElementById('metroSoundCaption');
      if (caption) caption.textContent = getSoundLabel(soundId);
    });
  });
}

function openMetroTimerModal() {
  const canReset =
    state.metroTimerMinutes > 0 && state.metroTimerRemainingSec < state.metroTimerMinutes * 60;

  openModal(`
    <div class="modal-header">
      <h3>타이머 설정</h3>
      <button class="icon-btn" type="button" id="closeModalBtn" aria-label="닫기">✕</button>
    </div>
    <p class="small muted" style="margin:0 0 12px;">설정한 시간이 지나면 메트로놈이 자동으로 정지합니다.</p>
    <div class="metro-timer-grid">
      ${TIMER_PRESETS.map((mins) => {
        const label = mins === 0 ? '끄기' : `${mins}분`;
        const isActive = state.metroTimerMinutes === mins;
        return `<button class="btn toggle-btn ${isActive ? 'active' : ''}" type="button" data-timer-min="${mins}">${label}</button>`;
      }).join('')}
    </div>
    ${
      canReset
        ? `<button class="btn btn-block" type="button" id="resetMetroTimerBtn" style="margin-top:12px;">남은 시간 초기화 (${formatTimerClock(state.metroTimerMinutes * 60)})</button>`
        : ''
    }
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  els.modalCard.querySelectorAll('[data-timer-min]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number(btn.dataset.timerMin);
      setMetroTimerMinutes(mins);
      closeModal();
      showToast(mins === 0 ? '타이머를 껐습니다.' : `타이머를 ${mins}분으로 설정했습니다.`);
    });
  });

  document.getElementById('resetMetroTimerBtn')?.addEventListener('click', () => {
    setMetroTimerMinutes(state.metroTimerMinutes);
    closeModal();
    showToast('타이머를 초기화했습니다.');
  });
}

// ============================================================
// MODALS
// ============================================================
function openModal(html, wide = false) {
  els.modalCard.classList.toggle('modal-wide', wide);
  els.modalCard.innerHTML = html;
  els.modalBackdrop.classList.remove('hidden');
}

function closeModal() {
  els.modalBackdrop.classList.add('hidden');
  els.modalCard.innerHTML = '';
}

els.modalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.modalBackdrop) closeModal();
});

function openSongModal(song) {
  const isEdit = Boolean(song);
  openModal(`
    <div class="modal-header">
      <h3>${isEdit ? '곡 수정' : '새 곡 등록'}</h3>
      <button class="icon-btn" type="button" id="closeModalBtn">✕</button>
    </div>
    <form id="songForm">
      <div class="field">
        <label for="songTitleInput">곡 제목 *</label>
        <input id="songTitleInput" type="text" required value="${escapeHtml(song?.title || '')}" placeholder="예: Don't Look Back in Anger" />
      </div>
      <div class="field-row">
        <div class="field">
          <label for="songArtistInput">아티스트</label>
          <input id="songArtistInput" type="text" value="${escapeHtml(song?.artist || '')}" placeholder="예: Oasis" />
        </div>
        <div class="field">
          <label for="songBpmInput">BPM (40~240)</label>
          <input id="songBpmInput" type="number" min="40" max="240" value="${song?.bpm || ''}" placeholder="120" />
        </div>
      </div>
      <div class="field">
        <label for="songMemoInput">메모</label>
        <textarea id="songMemoInput" rows="3" placeholder="키, 튜닝, 합주 주의사항 등">${escapeHtml(song?.memo || '')}</textarea>
      </div>
      <button class="btn btn-primary btn-block" type="submit">${isEdit ? '수정 저장' : '곡 등록'}</button>
    </form>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('songForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('songTitleInput').value.trim();
    if (!title) return;
    const artist = document.getElementById('songArtistInput').value.trim();
    const bpmRaw = document.getElementById('songBpmInput').value.trim();
    const bpm = bpmRaw ? clamp(Math.round(Number(bpmRaw)), 40, 240) : null;
    const memo = document.getElementById('songMemoInput').value.trim();
    const now = Date.now();

    const record = isEdit
      ? { ...song, title, artist, bpm, memo, updatedAt: now }
      : {
          id: uid('song'),
          title,
          artist,
          bpm,
          memo,
          memberId: DEFAULT_MEMBER_ID,
          createdAt: now,
          updatedAt: now
        };

    await putOne('songs', record);
    await loadAllData();
    if (!isEdit) state.activeSongId = record.id;
    closeModal();
    updateChrome();
    renderCurrentView();
    showToast(isEdit ? '곡 정보를 수정했습니다.' : '새 곡을 등록했습니다.');
  });
}

function openSectionModal(song, section) {
  const isEdit = Boolean(section);
  const pdfs = getSongPdfFiles(song.id);
  const partOptions = Array.from(new Set([...pdfs.map((p) => p.partName), ...PART_PRESETS]));

  openModal(`
    <div class="modal-header">
      <h3>${isEdit ? '구간 수정' : '구간 추가'}</h3>
      <button class="icon-btn" type="button" id="closeModalBtn">✕</button>
    </div>
    <form id="sectionForm">
      <div class="field">
        <label for="secNameInput">구간 이름 *</label>
        <input id="secNameInput" type="text" required value="${escapeHtml(section?.name || '')}" placeholder="예: 인트로, 벌스 1, 후렴, 기타 솔로" />
      </div>
      <div class="field-row">
        <div class="field">
          <label for="secStartInput">시작 (초 또는 mm:ss)</label>
          <input id="secStartInput" type="text" required value="${section ? formatTime(section.startSec) : '0:00'}" />
          <button class="btn btn-sm btn-ghost" type="button" id="fillStartNow">현재 시점</button>
        </div>
        <div class="field">
          <label for="secEndInput">끝 (초 또는 mm:ss)</label>
          <input id="secEndInput" type="text" required value="${section ? formatTime(section.endSec) : '0:30'}" />
          <button class="btn btn-sm btn-ghost" type="button" id="fillEndNow">현재 시점</button>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="secPartInput">악보 파트 (선택)</label>
          <input id="secPartInput" list="partSuggestions" type="text" value="${escapeHtml(section?.sheetPart || '')}" placeholder="예: 기타" />
          <datalist id="partSuggestions">
            ${partOptions.map((p) => `<option value="${escapeHtml(p)}"></option>`).join('')}
          </datalist>
        </div>
        <div class="field">
          <label for="secPageInput">악보 페이지</label>
          <input id="secPageInput" type="number" min="1" value="${section?.sheetPage || 1}" />
        </div>
      </div>
      <button class="btn btn-primary btn-block" type="submit">${isEdit ? '수정 저장' : '구간 추가'}</button>
    </form>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('fillStartNow')?.addEventListener('click', () => {
    const v = getVideoEl();
    document.getElementById('secStartInput').value = formatTime(v ? v.currentTime || 0 : 0);
  });
  document.getElementById('fillEndNow')?.addEventListener('click', () => {
    const v = getVideoEl();
    document.getElementById('secEndInput').value = formatTime(v ? v.currentTime || 0 : 0);
  });

  document.getElementById('sectionForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('secNameInput').value.trim();
    const startSec = parseTimeInput(document.getElementById('secStartInput').value);
    const endSec = parseTimeInput(document.getElementById('secEndInput').value);
    if (!name || startSec === null || endSec === null) {
      showToast('구간 이름과 시간을 올바르게 입력해 주세요.');
      return;
    }
    if (endSec <= startSec) {
      showToast('끝 시간은 시작 시간보다 커야 합니다.');
      return;
    }
    const sheetPart = document.getElementById('secPartInput').value.trim();
    const sheetPage = Math.max(1, Math.round(Number(document.getElementById('secPageInput').value) || 1));

    const record = isEdit
      ? { ...section, name, startSec, endSec, sheetPart, sheetPage }
      : {
          id: uid('sec'),
          songId: song.id,
          name,
          startSec,
          endSec,
          status: 'todo',
          sheetPart,
          sheetPage,
          memberId: DEFAULT_MEMBER_ID,
          createdAt: Date.now()
        };

    await putOne('sections', record);
    await loadAllData();
    closeModal();
    updatePracticeSubContent();
    showToast(isEdit ? '구간을 수정했습니다.' : '구간을 추가했습니다.');
  });
}

function openPdfModal(pdfFile, initialPage = 1) {
  const baseUrl = getPdfUrl(pdfFile);
  if (!baseUrl) {
    showToast('PDF 파일을 불러올 수 없습니다.');
    return;
  }
  let page = Math.max(1, Number(initialPage) || 1);
  const makeUrl = (p) => `${baseUrl}#page=${p}`;

  openModal(
    `
    <div class="modal-header">
      <h3>${escapeHtml(pdfFile.partName)} 악보</h3>
      <button class="icon-btn" type="button" id="closeModalBtn">✕</button>
    </div>
    <div class="chip-row" style="margin-bottom:10px;justify-content:space-between;">
      <div class="chip-row">
        <label class="small muted" for="pdfPageJump">페이지</label>
        <input id="pdfPageJump" type="number" min="1" value="${page}" style="width:72px;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:6px 8px;" />
        <button class="btn btn-sm" type="button" id="pdfGoPageBtn">이동</button>
      </div>
      <a id="pdfNewTabLink" class="btn btn-sm btn-blue" href="${makeUrl(page)}" target="_blank" rel="noopener">새 탭에서 열기</a>
    </div>
    <iframe id="pdfIframe" class="pdf-frame" src="${makeUrl(page)}" title="${escapeHtml(pdfFile.partName)} PDF"></iframe>
  `,
    true
  );

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('pdfGoPageBtn')?.addEventListener('click', () => {
    page = Math.max(1, Math.round(Number(document.getElementById('pdfPageJump').value) || 1));
    const url = makeUrl(page);
    const frame = document.getElementById('pdfIframe');
    const link = document.getElementById('pdfNewTabLink');
    if (frame) frame.src = url;
    if (link) link.href = url;
  });
}

function openExportModal() {
  const payload = {
    songs: state.songs,
    sections: state.sections,
    markers: state.markers,
    practiceLogs: state.practiceLogs
  };
  const mdText = buildExportMarkdown(payload);

  openModal(`
    <div class="modal-header">
      <h3>데이터 내보내기</h3>
      <button class="icon-btn" type="button" id="closeModalBtn">✕</button>
    </div>
    <div class="field-row" style="margin-bottom:12px;">
      <button class="btn btn-primary" type="button" id="downloadJsonBtn">JSON 다운로드</button>
      <button class="btn btn-blue" type="button" id="copyMdBtn">마크다운 복사</button>
    </div>
    <div class="field">
      <label for="mdPreview">마크다운 미리보기</label>
      <textarea id="mdPreview" class="export-pre" readonly>${escapeHtml(mdText)}</textarea>
    </div>
  `);

  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);

  document.getElementById('downloadJsonBtn')?.addEventListener('click', () => {
    const jsonObj = buildExportJson(payload);
    const blob = new Blob([JSON.stringify(jsonObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rehearse-export-${todayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('JSON 파일을 다운로드했습니다.');
  });

  document.getElementById('copyMdBtn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(mdText);
      showToast('마크다운을 클립보드에 복사했습니다.');
    } catch {
      const ta = document.getElementById('mdPreview');
      if (ta) {
        ta.select();
        document.execCommand('copy');
        showToast('마크다운을 복사했습니다.');
      }
    }
  });
}

// ============================================================
// GLOBAL EVENTS & BOOTSTRAP
// ============================================================
els.navBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    navigate(btn.dataset.nav);
  });
});

els.backBtn.addEventListener('click', () => {
  navigate('home');
});

els.openExportBtn.addEventListener('click', openExportModal);

window.addEventListener('pagehide', () => {
  flushPlaybackTracking();
});

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // First install also fires controllerchange via clients.claim(); only reload on updates.
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
      updateViaCache: 'none'
    });
    registration.update().catch(() => {});
  } catch {
    // SW registration may be unavailable in insecure contexts
  }
}

async function init() {
  await seedIfNeeded(createSampleSeed);
  await loadAllData();
  updateChrome();
  renderCurrentView();
  registerServiceWorker();
}

init();
