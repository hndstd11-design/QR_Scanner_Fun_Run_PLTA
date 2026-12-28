import { useCallback, useEffect, useState } from 'react';
import { Award, Eye, RotateCcw, Shuffle } from 'lucide-react';
import { cryptoRandomInt, doorPrizeAudio } from '../utils/doorPrizeAudio';
import type { DrawCandidate } from './SpinWheelStage';

interface CardDrawStageProps {
  pool: DrawCandidate[];
  soundEnabled: boolean;
  accentText: string;
  accentBtn: string;
  accentBtnHover: string;
  accentBtnText: string;
  subText: string;
  onDrawStart: () => void;
  onWinner: (winner: DrawCandidate, poolSize: number) => void;
  onEmptyPool: () => void;
  revealedWinnerLabel?: string | null;
  onResetWinner?: () => void;
}

interface DeckCard {
  slotNumber: number;
  candidate: DrawCandidate;
  flipped: boolean;
  isWinner: boolean;
}

const MAX_CARDS = 10;

function shuffleCrypto<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = cryptoRandomInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function CardDrawStage({
  pool,
  soundEnabled,
  accentText,
  accentBtn,
  accentBtnHover,
  accentBtnText,
  subText,
  onDrawStart,
  onWinner,
  onEmptyPool,
  revealedWinnerLabel,
  onResetWinner,
}: CardDrawStageProps) {
  const [deck, setDeck] = useState<DeckCard[]>([]);
  const [shuffling, setShuffling] = useState(false);
  const [roundLocked, setRoundLocked] = useState(false);
  const [winnerCard, setWinnerCard] = useState<DeckCard | null>(null);
  const [revealedAll, setRevealedAll] = useState(false);
  const [poolSizeSnapshot, setPoolSizeSnapshot] = useState(0);

  const dealDeck = useCallback(
    (playSound: boolean) => {
      if (pool.length === 0) {
        setDeck([]);
        setWinnerCard(null);
        setRoundLocked(false);
        setRevealedAll(false);
        return;
      }

      const cardCount = Math.min(pool.length, pool.length <= 10 ? pool.length : 8, MAX_CARDS);
      const shuffled = shuffleCrypto(pool).slice(0, cardCount);
      const cards: DeckCard[] = shuffled.map((candidate, idx) => ({
        slotNumber: idx + 1,
        candidate,
        flipped: false,
        isWinner: false,
      }));

      setPoolSizeSnapshot(pool.length);
      setWinnerCard(null);
      setRoundLocked(false);
      setRevealedAll(false);
      setDeck(cards);

      if (playSound) {
        doorPrizeAudio.playTick(0.6, soundEnabled);
      }
    },
    [pool, soundEnabled]
  );

  // Prepare fresh face-down deck when pool changes and no round is locked
  useEffect(() => {
    if (!roundLocked && !shuffling) {
      dealDeck(false);
    }
  }, [pool, roundLocked, shuffling, dealDeck]);

  const handleShuffle = () => {
    if (shuffling) return;
    if (pool.length === 0) {
      onEmptyPool();
      return;
    }
    onDrawStart();
    setShuffling(true);
    setWinnerCard(null);
    setRoundLocked(false);
    setRevealedAll(false);

    // Flip all face-down first, then quick suspenseful ticks
    setDeck((prev) => prev.map((c) => ({ ...c, flipped: false, isWinner: false })));

    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      doorPrizeAudio.playTick(ticks / 7, soundEnabled);
      setDeck((prev) => {
        if (prev.length === 0) return prev;
        return shuffleCrypto(prev).map((card, i) => ({
          ...card,
          slotNumber: i + 1,
          flipped: false,
          isWinner: false,
        }));
      });
      if (ticks >= 7) {
        window.clearInterval(interval);
        dealDeck(true);
        setShuffling(false);
      }
    }, 115);
  };

  const handlePickCard = (slotNumber: number) => {
    if (shuffling || roundLocked || deck.length === 0) return;
    const target = deck.find((c) => c.slotNumber === slotNumber);
    if (!target) return;

    onDrawStart();
    doorPrizeAudio.playSuspenseBeat(0.95, soundEnabled);
    setRoundLocked(true);

    setDeck((prev) =>
      prev.map((c) =>
        c.slotNumber === slotNumber ? { ...c, flipped: true, isWinner: true } : c
      )
    );

    window.setTimeout(() => {
      const won: DeckCard = { ...target, flipped: true, isWinner: true };
      setWinnerCard(won);
      onWinner(target.candidate, poolSizeSnapshot || pool.length);
    }, 420);
  };

  const handleAutoPick = () => {
    if (shuffling || roundLocked || deck.length === 0) {
      if (pool.length === 0) onEmptyPool();
      return;
    }
    const idx = cryptoRandomInt(deck.length);
    handlePickCard(deck[idx].slotNumber);
  };

  const handleRevealOthers = () => {
    setRevealedAll(true);
    setDeck((prev) => prev.map((c) => ({ ...c, flipped: true })));
  };

  return (
    <div className="w-full flex flex-col items-center gap-6">
      {deck.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <p className="font-display text-lg font-semibold text-white">Belum ada kartu kandidat</p>
          <p className={`text-xs ${subText}`}>
            Pastikan data peserta sudah terhubung atau slot Podium 10K sudah terisi.
          </p>
        </div>
      ) : (
        <div
          className={`w-full max-w-4xl grid gap-3 sm:gap-4 ${
            deck.length <= 3
              ? 'grid-cols-3 max-w-xl'
              : deck.length <= 4
                ? 'grid-cols-2 sm:grid-cols-4 max-w-2xl'
                : deck.length <= 6
                  ? 'grid-cols-2 sm:grid-cols-3 max-w-2xl'
                  : 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-5'
          }`}
        >
          {deck.map((card) => (
            <button
              key={`${card.slotNumber}-${card.candidate.bib}`}
              type="button"
              onClick={() => handlePickCard(card.slotNumber)}
              disabled={shuffling || (roundLocked && !card.flipped)}
              aria-label={card.flipped ? `Kartu ${card.slotNumber}: ${card.candidate.nama}` : `Pilih kartu misteri ${card.slotNumber}`}
              className={`group relative h-36 sm:h-40 rounded-2xl border transition-all duration-500 cursor-pointer disabled:cursor-default focus-visible:outline-2 ${
                card.isWinner
                  ? 'border-amber-300 bg-[#10382B] scale-[1.03] shadow-xl'
                  : card.flipped
                    ? 'border-white/15 bg-[#081C16] opacity-75'
                    : shuffling
                      ? 'border-white/25 bg-[#0E3126] scale-[0.97]'
                      : 'border-white/20 bg-gradient-to-b from-[#113A2D] to-[#08221A] hover:-translate-y-1 hover:border-amber-300/70'
              }`}
            >
              {card.flipped ? (
                <div className="p-3 h-full flex flex-col items-center justify-center text-center gap-1">
                  <span className={`font-mono text-lg sm:text-xl font-bold tabular-nums ${card.isWinner ? accentText : 'text-white/75'}`}>
                    {card.candidate.bib}
                  </span>
                  <span className={`text-xs sm:text-sm font-semibold leading-snug line-clamp-2 ${card.isWinner ? 'text-white' : 'text-white/70'}`}>
                    {card.candidate.nama}
                  </span>
                  {card.isWinner && (
                    <span className="text-[11px] font-semibold text-emerald-300 pt-0.5">
                      Pemenang
                    </span>
                  )}
                </div>
              ) : (
                <div className="p-3 h-full flex flex-col items-center justify-center gap-2">
                  <span className={`font-mono text-2xl sm:text-3xl font-bold tabular-nums ${accentText}`}>
                    {String(card.slotNumber).padStart(2, '0')}
                  </span>
                  <span className={`text-[11px] font-medium ${subText}`}>
                    {shuffling ? 'Mengacak...' : 'Pilih Kartu'}
                  </span>
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {winnerCard && (
        <div className="w-full max-w-xl py-4 px-5 border-y border-white/15 space-y-1.5">
          <p className={`font-mono text-3xl sm:text-5xl font-bold tabular-nums ${accentText}`}>
            {winnerCard.candidate.bib}
          </p>
          <p className="font-display text-xl sm:text-3xl font-bold text-white break-words">
            {winnerCard.candidate.nama}
          </p>
          <p className={`text-xs sm:text-sm ${subText}`}>
            NIP <span className="font-mono text-white/90">{winnerCard.candidate.nip}</span>
            <span aria-hidden="true"> · </span>
            {winnerCard.candidate.sublabel}
          </p>
          {revealedWinnerLabel && (
            <p className="pt-1 text-xs sm:text-sm font-semibold text-emerald-300 inline-flex items-center gap-1.5">
              <Award className="w-4 h-4" aria-hidden="true" />
              {revealedWinnerLabel}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {!roundLocked ? (
          <>
            <button
              type="button"
              onClick={handleShuffle}
              disabled={shuffling}
              className={`min-h-[48px] px-6 rounded-2xl ${accentBtn} ${accentBtnHover} ${accentBtnText} text-sm font-bold inline-flex items-center gap-2 transition-all cursor-pointer disabled:opacity-65 active:scale-[0.98]`}
            >
              <Shuffle className={`w-4 h-4 ${shuffling ? 'animate-spin' : ''}`} aria-hidden="true" />
              {shuffling ? 'Mengacak Kartu...' : 'Acak Kartu'}
            </button>
            <button
              type="button"
              onClick={handleAutoPick}
              disabled={shuffling || deck.length === 0}
              className="min-h-[48px] px-5 rounded-2xl border border-white/20 hover:bg-white/10 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              Buka 1 Acak
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handleShuffle}
              className={`min-h-[48px] px-6 rounded-2xl ${accentBtn} ${accentBtnHover} ${accentBtnText} text-sm font-bold inline-flex items-center gap-2 transition-all cursor-pointer active:scale-[0.98]`}
            >
              <Shuffle className="w-4 h-4" aria-hidden="true" />
              Bagikan Ronde Baru
            </button>
            {!revealedAll && deck.length > 1 && (
              <button
                type="button"
                onClick={handleRevealOthers}
                className="min-h-[48px] px-5 rounded-2xl border border-white/20 hover:bg-white/10 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Eye className="w-4 h-4" aria-hidden="true" />
                Buka Kartu Lain
              </button>
            )}
            {onResetWinner && (
              <button
                type="button"
                onClick={() => {
                  onResetWinner();
                  dealDeck(true);
                }}
                className="min-h-[48px] px-5 rounded-2xl border border-white/20 hover:bg-white/10 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Undi Ulang
              </button>
            )}
          </>
        )}
      </div>

      {pool.length > MAX_CARDS && !roundLocked && (
        <p className={`text-xs ${subText}`}>
          Setiap ronde menampilkan {deck.length} kartu yang dipilih acak secara adil dari{' '}
          <strong className="text-white tabular-nums">{pool.length}</strong> kandidat.
        </p>
      )}
    </div>
  );
}
