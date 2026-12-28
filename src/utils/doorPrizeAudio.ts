/**
 * Cryptographically fair random integer in [0, max) using rejection sampling
 * so every eligible participant has an exactly equal chance of winning.
 */
export function cryptoRandomInt(max: number): number {
  if (max <= 1) return 0;
  const maxUint = 0xffffffff;
  const limit = maxUint - ((maxUint + 1) % max);
  const arr = new Uint32Array(1);
  let val = 0;
  do {
    window.crypto.getRandomValues(arr);
    val = arr[0];
  } while (val > limit);
  return val % max;
}

class DoorPrizeAudioEngine {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * Suspenseful roulette tick whose pitch rises subtly as progress approaches 1.
   */
  playTick(progress: number, enabled: boolean): void {
    if (!enabled) return;
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const freq = 360 + Math.pow(Math.max(0, Math.min(1, progress)), 1.5) * 580;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /**
   * Subtle low drum thump during final slowdown for stage suspense.
   */
  playSuspenseBeat(intensity: number, enabled: boolean): void {
    if (!enabled) return;
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(115 + intensity * 35, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);

    const vol = 0.08 + intensity * 0.14;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  /**
   * Triumphant stage fanfare + sparkle chord on winner reveal.
   */
  playWinnerFanfare(enabled: boolean): void {
    if (!enabled) return;
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy bass boom
    const bass = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(130.81, now);
    bass.frequency.exponentialRampToValueAtTime(55, now + 0.55);
    bassGain.gain.setValueAtTime(0.0001, now);
    bassGain.gain.exponentialRampToValueAtTime(0.26, now + 0.018);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    bass.connect(bassGain);
    bassGain.connect(ctx.destination);
    bass.start(now);
    bass.stop(now + 0.7);

    // Rising celebratory brass/chime arpeggio (C major 9)
    const notes: Array<{ freq: number; t: number; dur: number; peak: number; type: OscillatorType }> = [
      { freq: 523.25, t: 0.02, dur: 0.25, peak: 0.12, type: 'triangle' },
      { freq: 659.25, t: 0.1, dur: 0.28, peak: 0.12, type: 'triangle' },
      { freq: 783.99, t: 0.18, dur: 0.34, peak: 0.13, type: 'triangle' },
      { freq: 1046.5, t: 0.28, dur: 0.75, peak: 0.16, type: 'sine' },
      { freq: 1318.51, t: 0.32, dur: 0.8, peak: 0.11, type: 'triangle' },
      { freq: 1567.98, t: 0.36, dur: 0.9, peak: 0.09, type: 'sine' },
      { freq: 2093.0, t: 0.44, dur: 0.95, peak: 0.06, type: 'sine' },
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, now + n.t);
      gain.gain.setValueAtTime(0.0001, now + n.t);
      gain.gain.exponentialRampToValueAtTime(n.peak, now + n.t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.dur + 0.04);
    }

    // Soft celebratory shimmer noise burst (applause-like sparkle)
    const bufferSize = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2800, now + 0.25);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now + 0.25);
    noiseGain.gain.exponentialRampToValueAtTime(0.04, now + 0.3);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now + 0.25);
  }
}

export const doorPrizeAudio = new DoorPrizeAudioEngine();
