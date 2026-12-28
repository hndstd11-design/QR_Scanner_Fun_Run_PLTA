import { useEffect, useMemo, useRef, useState } from 'react';
import { Award, RotateCcw, Play } from 'lucide-react';
import { cryptoRandomInt, doorPrizeAudio } from '../utils/doorPrizeAudio';

export interface DrawCandidate {
  bib: string;
  nama: string;
  nip: string;
  sublabel: string;
}

interface SpinWheelStageProps {
  pool: DrawCandidate[];
  soundEnabled: boolean;
  accentColor: string;
  confettiColors: string[];
  accentText: string;
  accentBtn: string;
  accentBtnHover: string;
  accentBtnText: string;
  subText: string;
  isFullscreen: boolean;
  onSpinStart: () => void;
  onWinner: (winner: DrawCandidate, poolSize: number) => void;
  onEmptyPool: () => void;
  revealedWinnerLabel?: string | null;
  onResetWinner?: () => void;
}

const MAX_WHEEL_SLICES = 20;

function shortenName(name: string, maxLen = 14): string {
  const clean = String(name || '').trim();
  if (clean.length <= maxLen) return clean;
  const firstWord = clean.split(/\s+/)[0];
  if (firstWord && firstWord.length <= maxLen && firstWord.length >= 3) {
    return firstWord;
  }
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function SpinWheelStage({
  pool,
  soundEnabled,
  confettiColors,
  accentText,
  accentBtn,
  accentBtnHover,
  accentBtnText,
  subText,
  isFullscreen,
  onSpinStart,
  onWinner,
  onEmptyPool,
  revealedWinnerLabel,
  onResetWinner,
}: SpinWheelStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const angleRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastSliceRef = useRef<number>(-1);
  const [spinning, setSpinning] = useState(false);
  const [winnerDisplay, setWinnerDisplay] = useState<DrawCandidate | null>(null);
  const [activeSlices, setActiveSlices] = useState<DrawCandidate[]>([]);

  // Initial visual slice snapshot whenever pool changes (outside active spin)
  const previewSlices = useMemo(() => {
    if (pool.length === 0) return [];
    if (pool.length <= MAX_WHEEL_SLICES) return pool;
    const step = pool.length / MAX_WHEEL_SLICES;
    return Array.from({ length: MAX_WHEEL_SLICES }, (_, i) => pool[Math.floor(i * step)]);
  }, [pool]);

  const displayedSlices = activeSlices.length > 0 ? activeSlices : previewSlices;

  const sliceColors = useMemo(() => {
    const base = ['#0e382b', '#174f3d', '#0b2d23', '#1e5f4a'];
    // Blend subtle contrast with theme colors while preserving crisp white text readability
    const primary = confettiColors[0] || '#fbbf24';
    return base.map((hex, i) => (i === 1 ? hex : hex)).concat([primary]);
  }, [confettiColors]);

  // Draw crisp wheel on canvas
  const drawWheel = (slices: DrawCandidate[], rotationRad: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = isFullscreen ? 460 : 340;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 10;

    ctx.clearRect(0, 0, size, size);

    // Outer rim
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();

    if (slices.length === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#0c2920';
      ctx.fill();
      ctx.fillStyle = '#9fc4b8';
      ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Menunggu kandidat', cx, cy);
      return;
    }

    const sliceArc = (Math.PI * 2) / slices.length;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotationRad);

    slices.forEach((item, idx) => {
      const start = idx * sliceArc;
      const end = start + sliceArc;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, start, end);
      ctx.closePath();

      // Alternate deep rich slices with accent highlights for strong readability
      const fillPalette = ['#0d3328', '#174f3e', '#0a271e', '#1f5e4b'];
      ctx.fillStyle = fillPalette[idx % fillPalette.length];
      if (slices.length % 2 === 1 && idx === slices.length - 1) {
        ctx.fillStyle = '#1b5342';
      }
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Text label along radius
      ctx.save();
      ctx.rotate(start + sliceArc / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const fontSize = slices.length > 14 ? 10.5 : slices.length > 8 ? 12 : 13.5;
      ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
      ctx.fillStyle = confettiColors[0] || '#fbbf24';
      const label =
        slices.length > 12 ? item.bib : `${item.bib} · ${shortenName(item.nama, isFullscreen ? 14 : 10)}`;
      ctx.fillText(label, radius - 14, 0);
      ctx.restore();
    });

    ctx.restore();

    // Inner hub ring (clickable spin button sits visually over center)
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fillStyle = '#051612';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = sliceColors[4] || '#fbbf24';
    ctx.stroke();
  };

  useEffect(() => {
    drawWheel(displayedSlices, angleRef.current);
  }, [displayedSlices, isFullscreen, confettiColors]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleSpin = () => {
    if (spinning) return;
    if (pool.length === 0) {
      onEmptyPool();
      return;
    }

    onSpinStart();
    setWinnerDisplay(null);

    // Fairly choose winner from FULL eligible pool via crypto RNG
    const winnerIndexInPool = cryptoRandomInt(pool.length);
    const chosenWinner = pool[winnerIndexInPool];

    // Build visible wheel slices (if > MAX_WHEEL_SLICES, sample fairly and include chosenWinner)
    let wheelSlices: DrawCandidate[];
    let targetSliceIdx: number;

    if (pool.length <= MAX_WHEEL_SLICES) {
      wheelSlices = [...pool];
      targetSliceIdx = winnerIndexInPool;
    } else {
      const others = pool.filter((_, idx) => idx !== winnerIndexInPool);
      const pickedOthers: DrawCandidate[] = [];
      const used = new Set<number>();
      while (pickedOthers.length < MAX_WHEEL_SLICES - 1 && pickedOthers.length < others.length) {
        const r = cryptoRandomInt(others.length);
        if (!used.has(r)) {
          used.add(r);
          pickedOthers.push(others[r]);
        }
      }
      targetSliceIdx = cryptoRandomInt(MAX_WHEEL_SLICES);
      pickedOthers.splice(targetSliceIdx, 0, chosenWinner);
      wheelSlices = pickedOthers;
    }

    setActiveSlices(wheelSlices);

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sliceArc = (Math.PI * 2) / wheelSlices.length;
    // Top pointer is at -PI / 2 radians
    const pointerAngle = -Math.PI / 2;
    const currentMod = ((angleRef.current % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const sliceCenter = (targetSliceIdx + 0.5) * sliceArc;
    const jitter = (cryptoRandomInt(60) - 30) / 100 * sliceArc * 0.45;
    const desiredMod = ((pointerAngle - sliceCenter + jitter) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const deltaToTarget = ((desiredMod - currentMod) + Math.PI * 2) % (Math.PI * 2);
    const fullSpins = 6 + cryptoRandomInt(3);
    const startAngle = angleRef.current;
    const endAngle = startAngle + fullSpins * Math.PI * 2 + deltaToTarget;

    if (prefersReduced || wheelSlices.length === 1) {
      angleRef.current = endAngle;
      drawWheel(wheelSlices, endAngle);
      setWinnerDisplay(chosenWinner);
      onWinner(chosenWinner, pool.length);
      return;
    }

    setSpinning(true);
    const durationMs = 5200;
    const startedAt = performance.now();
    lastSliceRef.current = -1;

    const animate = (now: number) => {
      const t = Math.min(1, (now - startedAt) / durationMs);
      // Quartic ease-out for thrilling dramatic slowdown near pointer
      const eased = 1 - Math.pow(1 - t, 4);
      const currentAngle = startAngle + (endAngle - startAngle) * eased;
      angleRef.current = currentAngle;
      drawWheel(wheelSlices, currentAngle);

      const relAngle = ((pointerAngle - currentAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const currentSlice = Math.floor(relAngle / sliceArc);
      if (currentSlice !== lastSliceRef.current) {
        lastSliceRef.current = currentSlice;
        doorPrizeAudio.playTick(t, soundEnabled);
        if (t > 0.8 && t < 0.99) {
          doorPrizeAudio.playSuspenseBeat((t - 0.8) / 0.2, soundEnabled);
        }
      }

      if (t < 1) {
        rafRef.current = requestAnimationFrame(animate);
      } else {
        setSpinning(false);
        setWinnerDisplay(chosenWinner);
        onWinner(chosenWinner, pool.length);
      }
    };

    rafRef.current = requestAnimationFrame(animate);
  };

  return (
    <div className="w-full flex flex-col items-center gap-6">
      <div className="relative flex items-center justify-center">
        {/* Top pointer arrow */}
        <div
          aria-hidden="true"
          className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-10 w-0 h-0 border-l-[14px] border-r-[14px] border-t-[24px] border-l-transparent border-r-transparent drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]"
          style={{ borderTopColor: confettiColors[0] || '#fbbf24' }}
        />

        <canvas
          ref={canvasRef}
          className={`${isFullscreen ? 'w-[460px] h-[460px]' : 'w-[300px] h-[300px] sm:w-[340px] sm:h-[340px]'} max-w-full aspect-square`}
        />

        {/* Center clickable spin hub */}
        <button
          type="button"
          onClick={handleSpin}
          disabled={spinning}
          aria-label="Putar roda undian"
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[74px] h-[74px] rounded-full ${accentBtn} ${accentBtnHover} ${accentBtnText} font-display text-xs font-extrabold uppercase tracking-wider flex items-center justify-center shadow-xl transition-transform active:scale-95 cursor-pointer disabled:opacity-80 disabled:cursor-not-allowed`}
        >
          {spinning ? '...' : 'Spin'}
        </button>
      </div>

      {pool.length > MAX_WHEEL_SLICES && !winnerDisplay && (
        <p className={`text-xs ${subText}`}>
          Menampilkan {MAX_WHEEL_SLICES} irisan acak pada roda — pemenang tetap diundi adil dari seluruh{' '}
          <strong className="text-white tabular-nums">{pool.length}</strong> kandidat.
        </p>
      )}

      {winnerDisplay && (
        <div className="w-full max-w-xl py-4 px-5 border-y border-white/15 space-y-1.5">
          <p className={`font-mono text-3xl sm:text-5xl font-bold tabular-nums ${accentText}`}>
            {winnerDisplay.bib}
          </p>
          <p className="font-display text-xl sm:text-3xl font-bold text-white break-words">
            {winnerDisplay.nama}
          </p>
          <p className={`text-xs sm:text-sm ${subText}`}>
            NIP <span className="font-mono text-white/90">{winnerDisplay.nip}</span>
            <span aria-hidden="true"> · </span>
            {winnerDisplay.sublabel}
          </p>
          {revealedWinnerLabel && (
            <p className="pt-1 text-xs sm:text-sm font-semibold text-emerald-300 inline-flex items-center gap-1.5">
              <Award className="w-4 h-4" aria-hidden="true" />
              {revealedWinnerLabel}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={handleSpin}
          disabled={spinning}
          className={`min-h-[48px] px-7 rounded-2xl ${accentBtn} ${accentBtnHover} ${accentBtnText} text-sm font-bold inline-flex items-center gap-2 transition-all cursor-pointer disabled:opacity-65 active:scale-[0.98]`}
        >
          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
          {spinning ? 'Memutar Roda...' : winnerDisplay ? 'Putar Lagi' : 'Putar Roda'}
        </button>

        {winnerDisplay && !spinning && onResetWinner && (
          <button
            type="button"
            onClick={() => {
              onResetWinner();
              setWinnerDisplay(null);
            }}
            className="min-h-[48px] px-5 rounded-2xl border border-white/20 hover:bg-white/10 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Undi Ulang
          </button>
        )}
      </div>
    </div>
  );
}
