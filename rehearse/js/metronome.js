import { clamp } from './utils.js?v=7';

export const MIN_BPM = 30;
export const MAX_BPM = 240;
export const MIN_BEATS = 1;
export const MAX_BEATS = 12;
export const SUBDIVISIONS = [1, 2, 3, 4];
export const TIMER_PRESETS = [0, 1, 3, 5, 10, 15, 30];
export const BEAT_LEVEL_META = {
  0: { value: 0, label: '무음', height: 10, gain: 0 },
  1: { value: 1, label: '약', height: 38, gain: 0.42 },
  2: { value: 2, label: '중', height: 64, gain: 0.72 },
  3: { value: 3, label: '강', height: 100, gain: 1 }
};

export const SUBDIVISION_META = {
  1: { value: 1, label: '없음', shortLabel: '1분할', ariaLabel: '세분화 없음 (4분음표)' },
  2: { value: 2, label: '8분', shortLabel: '2분할', ariaLabel: '8분음표 세분화' },
  3: { value: 3, label: '셋잇단', shortLabel: '3분할', ariaLabel: '셋잇단음표 세분화' },
  4: { value: 4, label: '16분', shortLabel: '4분할', ariaLabel: '16분음표 세분화' }
};

export const SOUND_TYPES = [
  { id: 'woodblock', label: '나무 블록', description: '짧고 또렷한 공명 클릭' },
  { id: 'drum', label: '드럼', description: '첫 박 킥 · 나머지 하이햇/스네어' },
  { id: 'drum-alt', label: '드럼(전환)', description: '첫 박 스네어 · 나머지 킥' },
  { id: 'digital', label: '디지털', description: '선명한 사각파 비프' },
  { id: 'metronome', label: '메트로놈', description: '전통 기계식 클릭' },
  { id: 'sine', label: '사인파', description: '부드러운 순수 사인 음' },
  { id: 'clave', label: '클라베스', description: '건조하고 높은 목재 타격음' },
  { id: 'cowbell', label: '카우벨', description: '금속성 벨 울림' },
  { id: 'hihat', label: '하이햇', description: '짧고 밝은 심벌 틱' },
  { id: 'rimshot', label: '림샷', description: '스네어 테두리를 치는 날카로운 소리' }
];

export const TIME_SIGNATURES = {
  '4/4': { beatsPerBar: 4, accents: [2, 0, 0, 0] },
  '3/4': { beatsPerBar: 3, accents: [2, 0, 0] },
  '6/8': { beatsPerBar: 6, accents: [2, 0, 0, 1, 0, 0] }
};

export function getSignatureSpec(sig) {
  return TIME_SIGNATURES[sig] || TIME_SIGNATURES['4/4'];
}

export function clampBpm(bpm) {
  return clamp(Math.round(Number(bpm) || 120), MIN_BPM, MAX_BPM);
}

export function clampBeats(beats) {
  return clamp(Math.round(Number(beats) || 4), MIN_BEATS, MAX_BEATS);
}

export function clampSubdivision(subdivision) {
  const n = Math.round(Number(subdivision) || 1);
  return SUBDIVISIONS.includes(n) ? n : 1;
}

export function normalizeSoundId(soundId) {
  return SOUND_TYPES.some((s) => s.id === soundId) ? soundId : 'metronome';
}

export function normalizeTimerMinutes(minutes) {
  const n = Math.round(Number(minutes) || 0);
  return TIMER_PRESETS.includes(n) ? n : 0;
}

export function normalizeBeatLevel(level, fallback = 2) {
  if (typeof level === 'boolean') return level ? 3 : 2;
  const n = Math.round(Number(level));
  return Number.isFinite(n) && n >= 0 && n <= 3 ? n : fallback;
}

export function nextBeatLevel(level) {
  const current = normalizeBeatLevel(level);
  return current === 0 ? 3 : current - 1;
}

export function normalizeVolume(volume) {
  const n = Number(volume);
  return Number.isFinite(n) ? clamp(Math.round(n), 0, 200) : 80;
}

export function normalizeAccents(beats, accents) {
  const count = clampBeats(beats);
  const result = [];
  for (let i = 0; i < count; i++) {
    if (Array.isArray(accents) && i < accents.length) {
      result.push(normalizeBeatLevel(accents[i], i === 0 ? 3 : 2));
    } else {
      result.push(i === 0 ? 3 : 2);
    }
  }
  return result;
}

export function getBeatIntervalSec(bpm) {
  return 60 / clampBpm(bpm);
}

export function getSubdivisionIntervalSec(bpm, subdivision = 1) {
  return getBeatIntervalSec(bpm) / clampSubdivision(subdivision);
}

export function getTempoName(bpm) {
  const b = clampBpm(bpm);
  if (b < 40) return 'Grave';
  if (b < 60) return 'Largo';
  if (b < 66) return 'Larghetto';
  if (b < 76) return 'Adagio';
  if (b < 108) return 'Andante';
  if (b < 120) return 'Moderato';
  if (b < 130) return 'Allegretto';
  if (b < 156) return 'Allegro';
  if (b < 176) return 'Vivace';
  if (b < 200) return 'Presto';
  return 'Prestissimo';
}

export function formatTimerClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function migrateLegacySettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  let beats = src.beats;
  let accents = src.accents;

  if (beats === undefined && typeof src.signature === 'string') {
    const spec = getSignatureSpec(src.signature);
    beats = spec.beatsPerBar;
    if (!Array.isArray(accents)) {
      accents = spec.accents.map((a) => (a >= 2 ? 3 : a === 1 ? 2 : 2));
    }
  }

  const safeBeats = clampBeats(beats ?? 4);
  return {
    bpm: clampBpm(src.bpm ?? 120),
    beats: safeBeats,
    subdivision: clampSubdivision(src.subdivision ?? 1),
    sound: normalizeSoundId(src.sound ?? 'metronome'),
    timerMinutes: normalizeTimerMinutes(src.timerMinutes ?? 0),
    accents: normalizeAccents(safeBeats, accents),
    volume: normalizeVolume(src.volume ?? 80)
  };
}

export class MetronomeEngine {
  constructor({
    bpm = 120,
    beats = 4,
    subdivision = 1,
    sound = 'metronome',
    volume = 80,
    accents = null,
    signature = null,
    onBeat = null
  } = {}) {
    const initial = migrateLegacySettings({ bpm, beats, subdivision, sound, volume, accents, signature });
    this.bpm = initial.bpm;
    this.beats = initial.beats;
    this.subdivision = initial.subdivision;
    this.sound = initial.sound;
    this.volume = initial.volume;
    this.masterGain = null;
    this.outputNode = null;
    this.accents = initial.accents;
    this.onBeat = onBeat;

    this.audioCtx = null;
    this.noiseBuffer = null;
    this.isRunning = false;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.nextNoteTime = 0;
    this.timerId = null;
    this.lookaheadMs = 25;
    this.scheduleAheadSec = 0.1;
    this.visualTimers = new Set();
  }

  setBpm(bpm) {
    this.bpm = clampBpm(bpm);
  }

  setBeats(beats, accents = this.accents) {
    this.beats = clampBeats(beats);
    this.accents = normalizeAccents(this.beats, accents);
    if (this.currentBeat >= this.beats) {
      this.currentBeat = 0;
      this.currentSub = 0;
    }
  }

  setAccents(accents) {
    this.accents = normalizeAccents(this.beats, accents);
  }

  setSubdivision(subdivision) {
    this.subdivision = clampSubdivision(subdivision);
    if (this.currentSub >= this.subdivision) {
      this.currentSub = 0;
    }
  }

  setSound(soundId) {
    this.sound = normalizeSoundId(soundId);
  }

  setVolume(volume) {
    this.volume = normalizeVolume(volume);
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(this.volume / 100, this.audioCtx.currentTime, 0.01);
    }
  }

  setSignature(sig) {
    if (!TIME_SIGNATURES[sig]) return;
    const spec = getSignatureSpec(sig);
    this.setBeats(
      spec.beatsPerBar,
      spec.accents.map((a) => (a >= 2 ? 3 : 2))
    );
  }

  ensureContext() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new Ctx();
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.value = this.volume / 100;
      // Limiter: keeps 100-200% boost loud without hard clipping at the output.
      this.limiter = this.audioCtx.createDynamicsCompressor();
      this.limiter.threshold.value = -6;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.002;
      this.limiter.release.value = 0.1;
      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.audioCtx.destination);
      this.noiseBuffer = null;
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  getNoiseBuffer() {
    if (!this.audioCtx) return null;
    if (this.noiseBuffer) return this.noiseBuffer;
    const sampleRate = this.audioCtx.sampleRate;
    const length = Math.floor(sampleRate * 0.15);
    const buffer = this.audioCtx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  start() {
    if (this.isRunning) return;
    this.ensureContext();
    this.isRunning = true;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.nextNoteTime = this.audioCtx.currentTime + 0.04;
    this.timerId = window.setInterval(() => this.scheduler(), this.lookaheadMs);
  }

  stop() {
    this.isRunning = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    for (const id of this.visualTimers) {
      clearTimeout(id);
    }
    this.visualTimers.clear();
  }

  toggle() {
    if (this.isRunning) {
      this.stop();
    } else {
      this.start();
    }
    return this.isRunning;
  }

  previewSound(soundId = this.sound) {
    this.ensureContext();
    const now = this.audioCtx.currentTime + 0.01;
    const id = normalizeSoundId(soundId);
    this.playSound(id, 'accent', now, 1);
    this.playSound(id, 'normal', now + 0.28, BEAT_LEVEL_META[2].gain);
  }

  scheduler() {
    if (!this.isRunning || !this.audioCtx) return;
    while (this.nextNoteTime < this.audioCtx.currentTime + this.scheduleAheadSec) {
      this.scheduleStep(this.currentBeat, this.currentSub, this.nextNoteTime);
      this.advanceStep();
    }
  }

  scheduleStep(beatIndex, subIndex, time) {
    const isMainBeat = subIndex === 0;
    const beatLevel = normalizeBeatLevel(this.accents[beatIndex], beatIndex === 0 ? 3 : 2);
    const level = beatLevel === 0 ? 'mute' : !isMainBeat ? 'sub' : beatLevel === 3 ? 'accent' : beatLevel === 1 ? 'soft' : 'normal';
    const gainScale = BEAT_LEVEL_META[beatLevel].gain * (isMainBeat ? 1 : 0.55);

    if (beatLevel > 0) {
      this.playSound(this.sound, level, time, gainScale);
    }

    if (typeof this.onBeat === 'function') {
      const delayMs = Math.max(0, (time - this.audioCtx.currentTime) * 1000);
      const beatsSnapshot = this.beats;
      const subSnapshot = this.subdivision;
      const id = window.setTimeout(() => {
        this.visualTimers.delete(id);
        if (this.isRunning) {
          this.onBeat(beatIndex, subIndex, level, beatsSnapshot, subSnapshot);
        }
      }, delayMs);
      this.visualTimers.add(id);
    }
  }

  advanceStep() {
    this.nextNoteTime += getSubdivisionIntervalSec(this.bpm, this.subdivision);
    this.currentSub += 1;
    if (this.currentSub >= this.subdivision) {
      this.currentSub = 0;
      this.currentBeat = (this.currentBeat + 1) % this.beats;
    }
  }

  playSound(soundId, level, time, gainScale = 1) {
    if (!this.audioCtx || gainScale <= 0) return;
    const noteGain = this.audioCtx.createGain();
    noteGain.gain.value = gainScale;
    noteGain.connect(this.masterGain || this.audioCtx.destination);
    const previousOutput = this.outputNode;
    this.outputNode = noteGain;
    try {
      switch (soundId) {
        case 'woodblock':
          this.synthWoodblock(level, time);
          break;
        case 'drum':
          this.synthDrum(level, time, false);
          break;
        case 'drum-alt':
          this.synthDrum(level, time, true);
          break;
        case 'digital':
          this.synthDigital(level, time);
          break;
        case 'sine':
          this.synthSine(level, time);
          break;
        case 'clave':
          this.synthClave(level, time);
          break;
        case 'cowbell':
          this.synthCowbell(level, time);
          break;
        case 'hihat':
          this.synthHiHat(time, level === 'accent' ? 0.42 : level === 'sub' ? 0.12 : 0.28, level === 'accent' ? 0.055 : 0.035, 7200);
          break;
        case 'rimshot':
          this.synthRimshot(level, time);
          break;
        case 'metronome':
        default:
          this.synthMetronome(level, time);
          break;
      }
    } finally {
      this.outputNode = previousOutput;
    }
  }

  destination() {
    return this.outputNode || this.masterGain || this.audioCtx.destination;
  }

  synthClave(level, time) {
    const ctx = this.audioCtx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const freq = level === 'accent' ? 2500 : level === 'sub' ? 2100 : 1850;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, time + 0.035);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(level === 'accent' ? 0.5 : 0.34, time + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    osc.connect(gain); gain.connect(this.destination());
    osc.start(time); osc.stop(time + 0.055);
  }

  synthCowbell(level, time) {
    const ctx = this.audioCtx;
    const gain = ctx.createGain();
    const base = level === 'accent' ? 587 : 466;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(level === 'accent' ? 0.34 : 0.24, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);
    gain.connect(this.destination());
    [base, base * 1.48].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'square'; osc.frequency.setValueAtTime(freq, time);
      osc.connect(gain); osc.start(time); osc.stop(time + 0.17);
    });
  }

  synthRimshot(level, time) {
    this.synthHiHat(time, level === 'accent' ? 0.5 : 0.34, 0.028, 3600);
    const ctx = this.audioCtx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(level === 'accent' ? 820 : 650, time);
    osc.frequency.exponentialRampToValueAtTime(320, time + 0.03);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.3, time + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    osc.connect(gain); gain.connect(this.destination());
    osc.start(time); osc.stop(time + 0.05);
  }

  synthWoodblock(level, time) {
    const ctx = this.audioCtx;
    const isAccent = level === 'accent';
    const isSub = level === 'sub';

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    const baseFreq = isAccent ? 920 : isSub ? 1180 : 690;
    const endFreq = baseFreq * 0.84;
    const dur = isSub ? 0.028 : isAccent ? 0.052 : 0.044;
    const peak = isAccent ? 0.56 : isSub ? 0.16 : 0.38;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, time);
    osc.frequency.exponentialRampToValueAtTime(endFreq, time + dur);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(baseFreq * 1.48, time);
    osc2.frequency.exponentialRampToValueAtTime(endFreq * 1.42, time + dur * 0.7);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(baseFreq * 1.15, time);
    filter.Q.setValueAtTime(2.2, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.destination());

    osc.start(time);
    osc2.start(time);
    osc.stop(time + dur + 0.01);
    osc2.stop(time + dur + 0.01);
  }

  synthDrum(level, time, swapped) {
    if (level === 'sub') {
      this.synthHiHat(time, 0.13, 0.024, 7800);
      return;
    }
    const playKick = swapped ? level === 'normal' : level === 'accent';
    if (playKick) {
      this.synthKick(time, level === 'accent' ? 0.78 : 0.58);
    } else {
      this.synthSnareHat(time, level === 'accent' ? 0.52 : 0.34);
    }
  }

  synthKick(time, peak) {
    const ctx = this.audioCtx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.085);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

    osc.connect(gain);
    gain.connect(this.destination());
    osc.start(time);
    osc.stop(time + 0.12);
  }

  synthSnareHat(time, peak) {
    const ctx = this.audioCtx;
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2200, time);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, time);
      nGain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
      nGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.destination());
      noise.start(time);
      noise.stop(time + 0.075);
    }

    const body = ctx.createOscillator();
    const bGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(220, time);
    body.frequency.exponentialRampToValueAtTime(125, time + 0.045);
    bGain.gain.setValueAtTime(0.0001, time);
    bGain.gain.exponentialRampToValueAtTime(peak * 0.55, time + 0.002);
    bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    body.connect(bGain);
    bGain.connect(this.destination());
    body.start(time);
    body.stop(time + 0.06);
  }

  synthHiHat(time, peak, dur, cutoff) {
    const ctx = this.audioCtx;
    const noiseBuf = this.getNoiseBuffer();
    if (!noiseBuf) return;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(cutoff, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.destination());
    noise.start(time);
    noise.stop(time + dur + 0.01);
  }

  synthDigital(level, time) {
    const ctx = this.audioCtx;
    const isAccent = level === 'accent';
    const isSub = level === 'sub';

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(isAccent ? 1320 : isSub ? 660 : 880, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, time);

    const dur = isSub ? 0.025 : isAccent ? 0.048 : 0.04;
    const peak = isAccent ? 0.26 : isSub ? 0.09 : 0.17;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.destination());

    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  synthMetronome(level, time) {
    const ctx = this.audioCtx;
    const isAccent = level === 'accent';
    const isSub = level === 'sub';

    // Sharp mechanical click transient
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isAccent ? 2800 : isSub ? 3400 : 2100, time);
      bp.Q.setValueAtTime(3.0, time);
      const nGain = ctx.createGain();
      const nPeak = isAccent ? 0.65 : isSub ? 0.18 : 0.44;
      const nDur = isSub ? 0.014 : 0.022;
      nGain.gain.setValueAtTime(0.0001, time);
      nGain.gain.exponentialRampToValueAtTime(nPeak, time + 0.0012);
      nGain.gain.exponentialRampToValueAtTime(0.0001, time + nDur);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.destination());
      noise.start(time);
      noise.stop(time + nDur + 0.008);
    }

    // Resonant mechanical tick body
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isAccent ? 1760 : isSub ? 2200 : 1240, time);
    const dur = isSub ? 0.016 : isAccent ? 0.032 : 0.026;
    const peak = isAccent ? 0.36 : isSub ? 0.11 : 0.24;
    oGain.gain.setValueAtTime(0.0001, time);
    oGain.gain.exponentialRampToValueAtTime(peak, time + 0.0015);
    oGain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(oGain);
    oGain.connect(this.destination());
    osc.start(time);
    osc.stop(time + dur + 0.008);
  }

  synthSine(level, time) {
    const ctx = this.audioCtx;
    const isAccent = level === 'accent';
    const isSub = level === 'sub';

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(isAccent ? 1046.5 : isSub ? 523.25 : 783.99, time);

    const dur = isSub ? 0.032 : isAccent ? 0.058 : 0.05;
    const peak = isAccent ? 0.44 : isSub ? 0.14 : 0.28;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(gain);
    gain.connect(this.destination());

    osc.start(time);
    osc.stop(time + dur + 0.01);
  }
}
