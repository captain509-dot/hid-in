// Clean synthesized audio tones for gamified feedback
class SoundFX {
  constructor() {
    this.ctx = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  playTone(freq, type = 'sine', duration = 0.15, gainVal = 0.15) {
    try {
      this.init();
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    } catch {
      // Audio autoplay policy fallback
    }
  }

  correct() {
    // Joyful major chord arpeggio
    this.playTone(523.25, 'triangle', 0.1, 0.15); // C5
    setTimeout(() => this.playTone(659.25, 'triangle', 0.1, 0.15), 70); // E5
    setTimeout(() => this.playTone(783.99, 'triangle', 0.22, 0.2), 140); // G5
  }

  incorrect() {
    // Gentle descending two-tone buzz for incorrect answers
    this.playTone(260, 'sawtooth', 0.12, 0.09);
    setTimeout(() => this.playTone(195, 'sawtooth', 0.2, 0.09), 110);
  }

  tap() {
    this.playTone(600, 'sine', 0.05, 0.08);
  }

  victory() {
    // Fanfare
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      setTimeout(() => this.playTone(f, 'triangle', 0.2, 0.2), i * 110);
    });
  }

  gemTick(step = 0) {
    // Crisp rising sparkle tick as diamonds count into the bank
    const baseFreq = 740 + Math.min(step, 14) * 32;
    this.playTone(baseFreq, 'sine', 0.06, 0.08);
  }

  bonusPop() {
    // Bright two-note pop when a diamond bonus row lands
    this.playTone(659.25, 'triangle', 0.09, 0.14);
    setTimeout(() => this.playTone(987.77, 'triangle', 0.16, 0.16), 75);
  }

  doublePrize() {
    // Triumphant golden chord for Unit Completion 2x Prize
    const notes = [587.33, 739.99, 880, 1174.66, 1479.98];
    notes.forEach((f, i) => {
      setTimeout(() => this.playTone(f, 'triangle', 0.24, 0.18), i * 80);
    });
  }

  streakSaved() {
    // Warm shield chime for streak repair / streak shield
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => {
      setTimeout(() => this.playTone(f, 'sine', 0.18, 0.15), i * 85);
    });
  }
}

export const sound = new SoundFX();
