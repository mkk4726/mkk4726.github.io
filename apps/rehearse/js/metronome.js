import { clamp } from './utils.js';

export const TIME_SIGNATURES = {
  '4/4': { beatsPerBar: 4, accents: [2, 0, 0, 0] },
  '3/4': { beatsPerBar: 3, accents: [2, 0, 0] },
  '6/8': { beatsPerBar: 6, accents: [2, 0, 0, 1, 0, 0] }
};

export function getBeatIntervalSec(bpm) {
  const safeBpm = clamp(Number(bpm) || 120, 40, 240);
  return 60 / safeBpm;
}

export function getSignatureSpec(sig) {
  return TIME_SIGNATURES[sig] || TIME_SIGNATURES['4/4'];
}

export class MetronomeEngine {
  constructor({ bpm = 120, signature = '4/4', onBeat = null } = {}) {
    this.bpm = clamp(bpm, 40, 240);
    this.signature = TIME_SIGNATURES[signature] ? signature : '4/4';
    this.onBeat = onBeat;

    this.audioCtx = null;
    this.isRunning = false;
    this.currentBeat = 0;
    this.nextNoteTime = 0;
    this.timerId = null;
    this.lookaheadMs = 25;
    this.scheduleAheadSec = 0.1;
    this.visualTimers = new Set();
  }

  setBpm(bpm) {
    this.bpm = clamp(Math.round(Number(bpm) || 120), 40, 240);
  }

  setSignature(sig) {
    if (!TIME_SIGNATURES[sig]) return;
    this.signature = sig;
    const spec = getSignatureSpec(sig);
    if (this.currentBeat >= spec.beatsPerBar) {
      this.currentBeat = 0;
    }
  }

  ensureContext() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  start() {
    if (this.isRunning) return;
    this.ensureContext();
    this.isRunning = true;
    this.currentBeat = 0;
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

  scheduler() {
    if (!this.isRunning || !this.audioCtx) return;
    while (this.nextNoteTime < this.audioCtx.currentTime + this.scheduleAheadSec) {
      this.scheduleNote(this.currentBeat, this.nextNoteTime);
      this.advanceNote();
    }
  }

  scheduleNote(beatIndex, time) {
    const spec = getSignatureSpec(this.signature);
    const accent = spec.accents[beatIndex] ?? 0;

    const osc = this.audioCtx.createOscillator();
    const gain = this.audioCtx.createGain();
    osc.type = accent === 2 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(accent === 2 ? 1240 : accent === 1 ? 940 : 760, time);

    const peak = accent === 2 ? 0.42 : accent === 1 ? 0.28 : 0.2;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);

    osc.connect(gain);
    gain.connect(this.audioCtx.destination);

    osc.start(time);
    osc.stop(time + 0.06);

    if (typeof this.onBeat === 'function') {
      const delayMs = Math.max(0, (time - this.audioCtx.currentTime) * 1000);
      const id = window.setTimeout(() => {
        this.visualTimers.delete(id);
        if (this.isRunning) {
          this.onBeat(beatIndex, accent, spec.beatsPerBar);
        }
      }, delayMs);
      this.visualTimers.add(id);
    }
  }

  advanceNote() {
    const spec = getSignatureSpec(this.signature);
    this.nextNoteTime += getBeatIntervalSec(this.bpm);
    this.currentBeat = (this.currentBeat + 1) % spec.beatsPerBar;
  }
}
