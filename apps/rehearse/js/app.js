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
} from './utils.js';
import {
  getAll,
  putOne,
  deleteOne,
  deleteSongCascade,
  seedIfNeeded
} from './db.js';
import { createSampleSeed } from './sampleData.js';
import { MetronomeEngine, getSignatureSpec } from './metronome.js';

const PART_PRESETS = ['기타', '베이스', '드럼', '보컬', '건반'];
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25];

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
  metroBpm: 120,
  metroSig: '4/4',
  metroRunning: false,
  metroActiveBeat: -1,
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
  signature: state.metroSig,
  onBeat: (beatIndex) => {
    state.metroActiveBeat = beatIndex;
    updateMetronomeDots(beatIndex);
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
    els.topbarSub.textContent = `${state.metroBpm} BPM · ${state.metroSig}`;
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
              <button class="btn btn-primary btn-block" type="button" data-action="open-song" data-song-id="${escapeHtml(song.id)}">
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
          <button class="btn" type="button" id="rewBtn" ${videoUrl ? '' : 'disabled'}>-5초</button>
          <button class="btn btn-primary" type="button" id="playPauseBtn" ${videoUrl ? '' : 'disabled'}>재생</button>
          <button class="btn" type="button" id="fwdBtn" ${videoUrl ? '' : 'disabled'}>+5초</button>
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
    state.metroBpm = clamp(Number(song.bpm) || 120, 40, 240);
    metronome.setBpm(state.metroBpm);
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
function renderMetronomeView() {
  const spec = getSignatureSpec(state.metroSig);
  const songsWithBpm = state.songs.filter((s) => Number(s.bpm) >= 40 && Number(s.bpm) <= 240);

  els.main.innerHTML = `
    <section class="card metro-card">
      <div class="bpm-display" id="metroBpmVal">${state.metroBpm}</div>
      <div class="bpm-unit">BPM (${state.metroSig})</div>

      <div class="beat-dots" id="metroBeatDots">
        ${spec.accents
          .map(
            (acc, i) =>
              `<div class="beat-dot ${acc === 2 ? 'accent-strong' : acc === 1 ? 'accent-med' : ''} ${state.metroRunning && state.metroActiveBeat === i ? 'active' : ''}" data-beat="${i}"></div>`
          )
          .join('')}
      </div>

      <input id="metroSlider" class="metro-slider" type="range" min="40" max="240" value="${state.metroBpm}" />

      <div class="bpm-step-row">
        <button class="btn" type="button" data-bpm-delta="-5">-5</button>
        <button class="btn" type="button" data-bpm-delta="-1">-1</button>
        <button class="btn" type="button" data-bpm-delta="1">+1</button>
        <button class="btn" type="button" data-bpm-delta="5">+5</button>
      </div>

      <div class="sig-row">
        ${['4/4', '3/4', '6/8']
          .map(
            (sig) =>
              `<button class="btn toggle-btn ${state.metroSig === sig ? 'active' : ''}" type="button" data-sig="${sig}">${sig}</button>`
          )
          .join('')}
      </div>

      <div class="field-row" style="margin-top:12px;">
        <button class="btn btn-primary" type="button" id="metroStartBtn">${state.metroRunning ? '정지' : '시작'}</button>
        <button class="btn" type="button" id="metroTapBtn">탭 템포</button>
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
    const deltaBtn = e.target.closest('[data-bpm-delta]');
    if (deltaBtn) {
      setMetroBpm(state.metroBpm + Number(deltaBtn.dataset.bpmDelta));
      return;
    }
    const sigBtn = e.target.closest('[data-sig]');
    if (sigBtn) {
      state.metroSig = sigBtn.dataset.sig;
      metronome.setSignature(state.metroSig);
      updateChrome();
      renderMetronomeView();
      return;
    }
    const loadBtn = e.target.closest('[data-load-bpm]');
    if (loadBtn) {
      setMetroBpm(Number(loadBtn.dataset.loadBpm));
      showToast(`${state.metroBpm} BPM 적용됨`);
    }
  };

  document.getElementById('metroSlider')?.addEventListener('input', (e) => {
    setMetroBpm(Number(e.target.value));
  });

  document.getElementById('metroStartBtn')?.addEventListener('click', () => {
    state.metroRunning = metronome.toggle();
    if (!state.metroRunning) {
      state.metroActiveBeat = -1;
      updateMetronomeDots(-1);
    }
    const btn = document.getElementById('metroStartBtn');
    if (btn) btn.textContent = state.metroRunning ? '정지' : '시작';
  });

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
  state.metroBpm = clamp(Math.round(bpm), 40, 240);
  metronome.setBpm(state.metroBpm);
  const valEl = document.getElementById('metroBpmVal');
  const sliderEl = document.getElementById('metroSlider');
  if (valEl) valEl.textContent = String(state.metroBpm);
  if (sliderEl) sliderEl.value = String(state.metroBpm);
  if (state.view === 'metronome') updateChrome();
}

function updateMetronomeDots(activeBeat) {
  const dots = document.querySelectorAll('#metroBeatDots .beat-dot');
  dots.forEach((dot, idx) => {
    dot.classList.toggle('active', idx === activeBeat);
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
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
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
