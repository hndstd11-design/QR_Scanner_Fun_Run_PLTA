export type FeedbackTone = 'success' | 'warning' | 'error';

export type SoundStyle = 'chime' | 'barcode' | 'marimba' | 'fanfare' | 'soft';

export interface SoundOption {
  id: SoundStyle;
  label: string;
}

export const SOUND_OPTIONS: SoundOption[] = [
  { id: 'chime', label: 'Chime Lonceng' },
  { id: 'barcode', label: 'Barcode Klasik' },
  { id: 'marimba', label: 'Marimba Kayu' },
  { id: 'fanfare', label: 'Fanfare Fun Run' },
  { id: 'soft', label: 'Ping Lembut' },
];

export function playScanBeep(
  tone: FeedbackTone,
  enabled: boolean,
  style: SoundStyle = 'chime'
): void {
  if (!enabled) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playNote = (
      freq: number,
      startOffset: number,
      duration: number,
      gainPeak: number,
      type: OscillatorType = 'sine',
      endFreq?: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + duration);
      }
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.03);
    };

    if (tone === 'error') {
      playNote(260, 0, 0.14, 0.15, 'sawtooth', 190);
      playNote(195, 0.15, 0.22, 0.15, 'sawtooth', 145);
    } else if (tone === 'warning') {
      playNote(523.25, 0, 0.11, 0.12, 'triangle');
      playNote(440, 0.13, 0.15, 0.11, 'triangle');
    } else {
      switch (style) {
        case 'barcode':
          // Crisp classic scanner double-beep
          playNote(2093, 0, 0.065, 0.12, 'square');
          playNote(2637, 0.08, 0.09, 0.11, 'square');
          break;
        case 'marimba':
          // Warm woody ascending marimba tap
          playNote(587.33, 0, 0.14, 0.18, 'triangle', 580);
          playNote(880, 0.075, 0.2, 0.16, 'triangle', 872);
          break;
        case 'fanfare':
          // Bright sporty Fun Run triad arpeggio
          playNote(523.25, 0, 0.1, 0.12, 'triangle');
          playNote(659.25, 0.07, 0.1, 0.12, 'triangle');
          playNote(783.99, 0.14, 0.12, 0.13, 'triangle');
          playNote(1046.5, 0.21, 0.24, 0.14, 'sine');
          break;
        case 'soft':
          // Gentle subtle low-fatigue confirmation ping
          playNote(740, 0, 0.11, 0.09, 'sine', 988);
          break;
        case 'chime':
        default:
          // Bright pleasant bell chime (audible outdoors)
          playNote(1046.5, 0, 0.18, 0.14, 'sine');
          playNote(1318.51, 0.07, 0.22, 0.12, 'sine');
          playNote(1567.98, 0.14, 0.32, 0.1, 'triangle');
          break;
      }
    }

    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 650);
  } catch {
    // AudioContext blocked or unsupported
  }
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Belum pernah';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 3) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} detik lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatClock(iso: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
