import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Download,
  Gift,
  Maximize2,
  Minimize2,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Participant } from '../types';
import { ConfettiCanvas } from './ConfettiCanvas';
import { SpinWheelStage, type DrawCandidate } from './SpinWheelStage';
import { CardDrawStage } from './CardDrawStage';
import { cryptoRandomInt, doorPrizeAudio } from '../utils/doorPrizeAudio';
import { formatClock } from '../utils/audio';

type DrawMode = 'regular' | 'special';
type VisualMode = 'roulette' | 'spin' | 'card';
type SpecialPoolScope = 'combined' | 'putra' | 'putri';
type ThemeId = 'emerald' | 'gold' | 'sport' | 'crimson';

interface ThemePalette {
  id: ThemeId;
  name: string;
  stageBg: string;
  stageBorder: string;
  accentText: string;
  accentBtn: string;
  accentBtnHover: string;
  accentBtnText: string;
  subText: string;
  confetti: string[];
  swatch: string;
}

const THEMES: ThemePalette[] = [
  {
    id: 'emerald',
    name: 'Emerald Ramadhan',
    stageBg: 'bg-gradient-to-b from-[#0C2F24] via-[#071F18] to-[#051612]',
    stageBorder: 'border-amber-400/35',
    accentText: 'text-amber-300',
    accentBtn: 'bg-amber-400',
    accentBtnHover: 'hover:bg-amber-300',
    accentBtnText: 'text-[#051612]',
    subText: 'text-[#A8CCC0]',
    confetti: ['#fbbf24', '#34d399', '#fde68a', '#10b981', '#ffffff'],
    swatch: '#10b981',
  },
  {
    id: 'gold',
    name: 'Royal Gold',
    stageBg: 'bg-gradient-to-b from-[#231C0F] via-[#15110A] to-[#0B0906]',
    stageBorder: 'border-amber-300/45',
    accentText: 'text-amber-200',
    accentBtn: 'bg-amber-300',
    accentBtnHover: 'hover:bg-amber-200',
    accentBtnText: 'text-[#141008]',
    subText: 'text-[#D8CCA8]',
    confetti: ['#fcd34d', '#f59e0b', '#fef3c7', '#ffffff', '#d97706'],
    swatch: '#f59e0b',
  },
  {
    id: 'sport',
    name: 'Midnight Sport',
    stageBg: 'bg-gradient-to-b from-[#0F2647] via-[#0A1931] to-[#050D1A]',
    stageBorder: 'border-sky-400/40',
    accentText: 'text-sky-300',
    accentBtn: 'bg-sky-400',
    accentBtnHover: 'hover:bg-sky-300',
    accentBtnText: 'text-[#061221]',
    subText: 'text-[#B2CBE8]',
    confetti: ['#38bdf8', '#fb923c', '#ffffff', '#7dd3fc', '#fde047'],
    swatch: '#38bdf8',
  },
  {
    id: 'crimson',
    name: 'Crimson Gala',
    stageBg: 'bg-gradient-to-b from-[#3A1120] via-[#220912] to-[#120409]',
    stageBorder: 'border-rose-300/40',
    accentText: 'text-rose-200',
    accentBtn: 'bg-rose-300',
    accentBtnHover: 'hover:bg-rose-200',
    accentBtnText: 'text-[#1E060E]',
    subText: 'text-[#E3BCC7]',
    confetti: ['#fda4af', '#fbbf24', '#ffe4e6', '#f43f5e', '#ffffff'],
    swatch: '#f43f5e',
  },
];

interface PrizeItem {
  id: string;
  name: string;
  category: 'regular' | 'special';
}

interface SpecialSlot {
  slot: string;
  label: string;
  group: 'putra' | 'putri';
  rank: number;
  bib: string | null;
}

interface WinnerRecord {
  id: string;
  prizeName: string;
  drawMode: DrawMode;
  categoryLabel: string;
  bib: string;
  nama: string;
  nip: string;
  poolSize: number;
  wonAt: string;
}

const DEFAULT_PRIZES: PrizeItem[] = [
  { id: 'sp-1', name: 'Hadiah Spesial Podium 10K', category: 'special' },
  { id: 'rg-1', name: 'Grand Prize Sepeda Listrik', category: 'regular' },
  { id: 'rg-2', name: 'Smartwatch Olahraga', category: 'regular' },
  { id: 'rg-3', name: 'Sepatu Lari Premium', category: 'regular' },
  { id: 'rg-4', name: 'Voucher Belanja', category: 'regular' },
];

const INITIAL_SLOTS: SpecialSlot[] = [
  ...Array.from({ length: 7 }, (_, i) => ({
    slot: `putra-${i + 1}`,
    label: `Putra #${i + 1}`,
    group: 'putra' as const,
    rank: i + 1,
    bib: null,
  })),
  ...Array.from({ length: 3 }, (_, i) => ({
    slot: `putri-${i + 1}`,
    label: `Putri #${i + 1}`,
    group: 'putri' as const,
    rank: i + 1,
    bib: null,
  })),
];

const STORAGE_KEYS = {
  theme: 'funrun_dp_theme',
  title: 'funrun_dp_title',
  prizes: 'funrun_dp_prizes',
  slots: 'funrun_dp_special_slots',
  winners: 'funrun_dp_winners',
  sound: 'funrun_dp_sound',
  visualMode: 'funrun_dp_visual_mode',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function escapeCsvCell(val: string | number | undefined): string {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function isCheckedIn(p: Participant): boolean {
  return String(p.statusCheckIn || '').toLowerCase().includes('sudah');
}

interface DoorPrizeViewProps {
  participants: Participant[];
}

export function DoorPrizeView({ participants }: DoorPrizeViewProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const drawTimerRef = useRef<number | null>(null);

  const [drawMode, setDrawMode] = useState<DrawMode>('regular');
  const [visualMode, setVisualMode] = useState<VisualMode>(() => {
    const saved = readStorage<VisualMode>(STORAGE_KEYS.visualMode, 'roulette');
    return saved === 'spin' || saved === 'card' || saved === 'roulette' ? saved : 'roulette';
  });
  const [specialScope, setSpecialScope] = useState<SpecialPoolScope>('combined');
  const [onlyCheckedIn, setOnlyCheckedIn] = useState(true);
  const [excludeWinners, setExcludeWinners] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showThemePanel, setShowThemePanel] = useState(false);

  const [themeId, setThemeId] = useState<ThemeId>(() => readStorage<ThemeId>(STORAGE_KEYS.theme, 'emerald'));
  const [stageTitle, setStageTitle] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.title, 'Door Prize Fun Run 2027')
  );
  const [prizes, setPrizes] = useState<PrizeItem[]>(() => readStorage<PrizeItem[]>(STORAGE_KEYS.prizes, DEFAULT_PRIZES));
  const [selectedPrizeId, setSelectedPrizeId] = useState<string>(() => {
    const list = readStorage<PrizeItem[]>(STORAGE_KEYS.prizes, DEFAULT_PRIZES);
    return list[0]?.id || 'sp-1';
  });
  const [newPrizeName, setNewPrizeName] = useState('');

  const [slots, setSlots] = useState<SpecialSlot[]>(() => {
    const saved = readStorage<SpecialSlot[]>(STORAGE_KEYS.slots, INITIAL_SLOTS);
    return Array.isArray(saved) && saved.length === 10 ? saved : INITIAL_SLOTS;
  });
  const [winners, setWinners] = useState<WinnerRecord[]>(() => readStorage<WinnerRecord[]>(STORAGE_KEYS.winners, []));
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => readStorage<boolean>(STORAGE_KEYS.sound, true));

  // Slot picker modal
  const [pickingSlot, setPickingSlot] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);

  // Draw animation state
  const [isDrawing, setIsDrawing] = useState(false);
  const [displayCandidate, setDisplayCandidate] = useState<{
    bib: string;
    nama: string;
    nip: string;
    sublabel: string;
  } | null>(null);
  const [revealedWinner, setRevealedWinner] = useState<WinnerRecord | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const activeTheme = useMemo(
    () => THEMES.find((t) => t.id === themeId) || THEMES[0],
    [themeId]
  );

  // Persist user customizations & draw audit log
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(themeId));
      localStorage.setItem(STORAGE_KEYS.title, JSON.stringify(stageTitle));
      localStorage.setItem(STORAGE_KEYS.prizes, JSON.stringify(prizes));
      localStorage.setItem(STORAGE_KEYS.slots, JSON.stringify(slots));
      localStorage.setItem(STORAGE_KEYS.winners, JSON.stringify(winners));
      localStorage.setItem(STORAGE_KEYS.sound, JSON.stringify(soundEnabled));
      localStorage.setItem(STORAGE_KEYS.visualMode, JSON.stringify(visualMode));
    } catch {
      // Ignore storage quota errors
    }
  }, [themeId, stageTitle, prizes, slots, winners, soundEnabled, visualMode]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (drawTimerRef.current !== null) window.clearTimeout(drawTimerRef.current);
    };
  }, []);

  const participantMap = useMemo(() => {
    const map = new Map<string, Participant>();
    for (const p of participants) {
      map.set(p.bib.trim().toUpperCase(), p);
    }
    return map;
  }, [participants]);

  const wonBibSet = useMemo(
    () => new Set(winners.map((w) => w.bib.trim().toUpperCase())),
    [winners]
  );

  // Ensure selected prize matches draw mode sensibly
  const visiblePrizes = useMemo(
    () => prizes.filter((pr) => pr.category === drawMode),
    [prizes, drawMode]
  );

  const activePrize = useMemo(() => {
    return (
      visiblePrizes.find((pr) => pr.id === selectedPrizeId) ||
      visiblePrizes[0] || {
        id: 'default',
        name: drawMode === 'special' ? 'Door Prize Spesial Podium 10K' : 'Door Prize Fun Run 2027',
        category: drawMode,
      }
    );
  }, [visiblePrizes, selectedPrizeId, drawMode]);

  // Eligible candidate pool
  const eligiblePool = useMemo(() => {
    if (drawMode === 'special') {
      const relevantSlots = slots.filter((s) => {
        if (!s.bib) return false;
        if (specialScope === 'putra' && s.group !== 'putra') return false;
        if (specialScope === 'putri' && s.group !== 'putri') return false;
        return true;
      });
      return relevantSlots
        .map((s) => {
          const p = participantMap.get(String(s.bib).trim().toUpperCase());
          const bib = p?.bib || String(s.bib);
          return {
            bib,
            nama: p?.nama || `BIB ${bib}`,
            nip: p?.nip || '-',
            sublabel: `Podium 10K ${s.group === 'putra' ? 'Putra' : 'Putri'} · Potensial ${s.rank}`,
          };
        })
        .filter((c) => !excludeWinners || !wonBibSet.has(c.bib.trim().toUpperCase()));
    }

    return participants
      .filter((p) => (onlyCheckedIn ? isCheckedIn(p) : true))
      .filter((p) => (!excludeWinners ? true : !wonBibSet.has(p.bib.trim().toUpperCase())))
      .map((p) => ({
        bib: p.bib,
        nama: p.nama,
        nip: p.nip || '-',
        sublabel: p.kategori || (isCheckedIn(p) ? 'Sudah Check-In' : 'Terdaftar'),
      }));
  }, [drawMode, slots, specialScope, participantMap, excludeWinners, wonBibSet, participants, onlyCheckedIn]);

  const filledPutraCount = slots.filter((s) => s.group === 'putra' && s.bib).length;
  const filledPutriCount = slots.filter((s) => s.group === 'putri' && s.bib).length;

  const pickerCandidates = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return participants
      .filter((p) => {
        if (!q) return true;
        return (
          p.bib.toLowerCase().includes(q) ||
          p.nama.toLowerCase().includes(q) ||
          p.nip.toLowerCase().includes(q) ||
          (p.kategori || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [participants, pickerQuery]);

  const handleAssignSlot = (slotKey: string, bib: string | null) => {
    setSlots((prev) =>
      prev.map((s) => {
        if (bib && s.bib && s.bib.toUpperCase() === bib.toUpperCase() && s.slot !== slotKey) {
          return { ...s, bib: null }; // prevent duplicate placement in 2 podium slots
        }
        return s.slot === slotKey ? { ...s, bib } : s;
      })
    );
    setPickingSlot(null);
    setPickerQuery('');
  };

  const getCategoryLabel = useCallback(() => {
    return drawMode === 'special'
      ? specialScope === 'putra'
        ? 'Spesial Podium 10K Putra (1–7)'
        : specialScope === 'putri'
          ? 'Spesial Podium 10K Putri (1–3)'
          : 'Spesial Podium 10K (Putra 1–7 & Putri 1–3)'
      : 'Door Prize Reguler';
  }, [drawMode, specialScope]);

  const getEmptyPoolMessage = useCallback(() => {
    return drawMode === 'special'
      ? 'Belum ada kandidat di slot Podium 10K. Pilih peserta ke daftar Potensial Putra 1–7 atau Putri 1–3 terlebih dahulu.'
      : onlyCheckedIn
        ? 'Belum ada peserta yang memenuhi syarat (Sudah Check-In & belum menang). Coba matikan filter "Hanya yang sudah Check-In" atau pastikan data Spreadsheet tersinkron.'
        : 'Daftar peserta masih kosong. Hubungkan Google Apps Script pada tab Koneksi terlebih dahulu.';
  }, [drawMode, onlyCheckedIn]);

  const recordWinner = useCallback(
    (chosen: DrawCandidate, poolSize: number) => {
      const record: WinnerRecord = {
        id: `${Date.now()}-${cryptoRandomInt(100000)}`,
        prizeName: activePrize.name,
        drawMode,
        categoryLabel: getCategoryLabel(),
        bib: chosen.bib,
        nama: chosen.nama,
        nip: chosen.nip,
        poolSize,
        wonAt: new Date().toISOString(),
      };
      setDisplayCandidate(chosen);
      setRevealedWinner(record);
      setWinners((prev) => [record, ...prev]);
      setIsDrawing(false);
      setConfettiKey((k) => k + 1);
      doorPrizeAudio.playWinnerFanfare(soundEnabled);
    },
    [activePrize.name, drawMode, getCategoryLabel, soundEnabled]
  );

  const handleStartDraw = useCallback(() => {
    if (isDrawing) return;
    setStatusNotice(null);

    if (eligiblePool.length === 0) {
      setStatusNotice(getEmptyPoolMessage());
      return;
    }

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const winnerIdx = cryptoRandomInt(eligiblePool.length);
    const chosen = eligiblePool[winnerIdx];
    const finalize = () => recordWinner(chosen, eligiblePool.length);

    setIsDrawing(true);
    setRevealedWinner(null);

    if (prefersReduced || eligiblePool.length === 1) {
      finalize();
      return;
    }

    // Suspenseful multi-phase roulette schedule (fast spin -> dramatic slowdown -> reveal)
    const totalSteps = 34;
    let step = 0;

    const runStep = () => {
      step += 1;
      const progress = step / totalSteps;

      if (step < totalSteps) {
        const randIdx = cryptoRandomInt(eligiblePool.length);
        setDisplayCandidate(eligiblePool[randIdx]);
        doorPrizeAudio.playTick(progress, soundEnabled);

        if (progress > 0.72 && step % 2 === 0) {
          doorPrizeAudio.playSuspenseBeat((progress - 0.72) / 0.28, soundEnabled);
        }

        const delay =
          progress < 0.45
            ? 50
            : progress < 0.72
              ? 50 + ((progress - 0.45) / 0.27) * 90
              : 140 + Math.pow((progress - 0.72) / 0.28, 2.1) * 430;

        drawTimerRef.current = window.setTimeout(runStep, delay);
      } else {
        // Dramatic heartbeat pause before final reveal
        doorPrizeAudio.playSuspenseBeat(1, soundEnabled);
        drawTimerRef.current = window.setTimeout(finalize, 520);
      }
    };

    runStep();
  }, [isDrawing, eligiblePool, getEmptyPoolMessage, recordWinner, soundEnabled]);

  const handleAddPrize = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPrizeName.trim();
    if (!name) return;
    const item: PrizeItem = {
      id: `pz-${Date.now()}`,
      name,
      category: drawMode,
    };
    setPrizes((prev) => [...prev, item]);
    setSelectedPrizeId(item.id);
    setNewPrizeName('');
  };

  const handleRemovePrize = (id: string) => {
    setPrizes((prev) => prev.filter((p) => p.id !== id));
  };

  const handleRemoveWinner = (id: string) => {
    setWinners((prev) => prev.filter((w) => w.id !== id));
  };

  const handleResetDraw = (clearPodiumSlots: boolean) => {
    if (drawTimerRef.current !== null) {
      window.clearTimeout(drawTimerRef.current);
      drawTimerRef.current = null;
    }
    setIsDrawing(false);
    setWinners([]);
    setRevealedWinner(null);
    setDisplayCandidate(null);
    setStatusNotice(null);
    if (clearPodiumSlots) {
      setSlots(INITIAL_SLOTS);
    }
    setShowResetModal(false);
  };

  const handleExportWinners = () => {
    const headers = ['Waktu Undian', 'Hadiah', 'Kategori', 'BIB', 'Nama', 'NIP', 'Jumlah Kandidat'];
    const rows = winners.map((w) =>
      [formatClock(w.wonAt), w.prizeName, w.categoryLabel, w.bib, w.nama, w.nip, w.poolSize]
        .map(escapeCsvCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pemenang-doorprize-funrun-2027-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageRef.current) {
        await stageRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen restriction inside sandboxed iframes
    }
  };

  const currentSlotObj = pickingSlot ? slots.find((s) => s.slot === pickingSlot) : null;

  return (
    <div className="space-y-6">
      <ConfettiCanvas triggerKey={confettiKey} colors={activeTheme.confetti} />

      {/* Header controls row */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Pengundian Door Prize
          </h1>
          <p className={`text-xs sm:text-sm mt-0.5 ${activeTheme.subText}`}>
            Undian acak transparan terintegrasi langsung dengan data peserta Fun Run 2027.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl border border-[#184235] bg-[#071A14]">
            <button
              type="button"
              onClick={() => {
                setDrawMode('regular');
                setRevealedWinner(null);
                setDisplayCandidate(null);
                setStatusNotice(null);
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                drawMode === 'regular' ? 'bg-[#174235] text-white' : 'text-[#9FC4B8] hover:text-white'
              }`}
            >
              Reguler
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawMode('special');
                setRevealedWinner(null);
                setDisplayCandidate(null);
                setStatusNotice(null);
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                drawMode === 'special' ? 'bg-[#174235] text-white' : 'text-[#9FC4B8] hover:text-white'
              }`}
            >
              Spesial Podium 10K
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowThemePanel((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#E3EFEA] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Palette className="w-4 h-4" aria-hidden="true" />
            Tema
          </button>

          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'Matikan suara undian' : 'Aktifkan suara undian'}
            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#E3EFEA] flex items-center justify-center transition-colors cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4 text-[#9FC4B8]" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title="Mode layar panggung"
            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#E3EFEA] flex items-center justify-center transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Customizer panel (collapsible) */}
      {showThemePanel && (
        <section className="rounded-2xl border border-[#184235] bg-[#0A221B] p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2.5">
            <label htmlFor="dp-stage-title" className="block text-xs font-medium text-[#D6E4DE]">
              Judul panggung
            </label>
            <input
              id="dp-stage-title"
              type="text"
              value={stageTitle}
              onChange={(e) => setStageTitle(e.target.value)}
              maxLength={60}
              className="w-full min-h-[42px] rounded-xl border border-[#1E4F40] bg-[#051612] px-3.5 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-[#D6E4DE]">Tema warna acara</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeId(t.id)}
                  className={`min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                    themeId === t.id
                      ? 'border-white bg-white/10 text-white'
                      : 'border-[#1E4F40] bg-[#051612] text-[#B8D0C6] hover:text-white'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: t.swatch }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{t.name.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Main Stage Card */}
      <section
        ref={stageRef}
        className={`rounded-3xl border ${activeTheme.stageBorder} ${activeTheme.stageBg} p-6 sm:p-10 md:p-12 flex flex-col items-center justify-center text-center gap-6 relative overflow-hidden ${
          isFullscreen ? 'min-h-screen rounded-none border-none' : 'min-h-[380px] sm:min-h-[430px]'
        }`}
      >
        <div className="space-y-1.5">
          <p className={`text-xs sm:text-sm font-medium ${activeTheme.subText}`}>
            {stageTitle || 'Door Prize Fun Run 2027'}
            <span aria-hidden="true"> · </span>
            {drawMode === 'special' ? 'Undian Spesial Podium 10K' : 'Undian Reguler'}
          </p>
          <p className="font-display text-lg sm:text-2xl font-bold text-white inline-flex items-center justify-center gap-2">
            {drawMode === 'special' ? (
              <Trophy className={`w-5 h-5 ${activeTheme.accentText}`} aria-hidden="true" />
            ) : (
              <Gift className={`w-5 h-5 ${activeTheme.accentText}`} aria-hidden="true" />
            )}
            {activePrize.name}
          </p>
        </div>

        {/* Visual mode switcher */}
        <div className="flex items-center gap-1 p-1 rounded-xl border border-white/15 bg-black/25">
          {(
            [
              { id: 'roulette', label: 'Acak Nama' },
              { id: 'spin', label: 'Roda Spin' },
              { id: 'card', label: 'Pilih Kartu' },
            ] as Array<{ id: VisualMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              disabled={isDrawing}
              onClick={() => {
                setVisualMode(mode.id);
                setRevealedWinner(null);
                setDisplayCandidate(null);
                setStatusNotice(null);
              }}
              className={`min-h-[36px] px-3.5 sm:px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                visualMode === mode.id
                  ? `${activeTheme.accentBtn} ${activeTheme.accentBtnText}`
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* Center Winner Display by visual mode */}
        {visualMode === 'roulette' && (
          <>
            <div
              className={`w-full max-w-2xl py-8 px-5 sm:px-8 border-y border-white/15 transition-transform duration-200 ${
                revealedWinner ? 'scale-[1.03]' : isDrawing ? 'scale-[0.99]' : 'scale-100'
              }`}
            >
              {displayCandidate ? (
                <div className="space-y-2.5">
                  <p
                    className={`font-mono text-4xl sm:text-6xl font-bold tabular-nums tracking-wider ${activeTheme.accentText}`}
                  >
                    {displayCandidate.bib}
                  </p>
                  <p className="font-display text-2xl sm:text-4xl font-bold text-white break-words">
                    {displayCandidate.nama}
                  </p>
                  <p className={`text-xs sm:text-sm ${activeTheme.subText}`}>
                    NIP <span className="font-mono text-white/90">{displayCandidate.nip}</span>
                    <span aria-hidden="true"> · </span>
                    {displayCandidate.sublabel}
                  </p>
                  {revealedWinner && (
                    <p className="pt-2 text-xs sm:text-sm font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                      <Award className="w-4 h-4" aria-hidden="true" />
                      Selamat kepada pemenang — diundi adil dari {revealedWinner.poolSize} kandidat
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2 py-4">
                  <p className={`font-mono text-3xl sm:text-5xl font-bold ${activeTheme.accentText} opacity-80`}>
                    ----
                  </p>
                  <p className="font-display text-lg sm:text-2xl font-semibold text-white">
                    Siap Mengundi Pemenang
                  </p>
                  <p className={`text-xs sm:text-sm ${activeTheme.subText} tabular-nums`}>
                    {eligiblePool.length} kandidat memenuhi syarat saat ini
                  </p>
                </div>
              )}
            </div>

            {statusNotice && (
              <p className="text-xs sm:text-sm text-amber-200 max-w-lg leading-relaxed">
                {statusNotice}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleStartDraw}
                disabled={isDrawing}
                className={`min-h-[52px] px-8 rounded-2xl ${activeTheme.accentBtn} ${activeTheme.accentBtnHover} ${activeTheme.accentBtnText} text-sm sm:text-base font-bold inline-flex items-center gap-2.5 transition-all cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed active:scale-[0.98]`}
              >
                <Shuffle className={`w-5 h-5 ${isDrawing ? 'animate-spin' : ''}`} aria-hidden="true" />
                {isDrawing ? 'Mengacak Nama...' : revealedWinner ? 'Undi Pemenang Berikutnya' : 'Mulai Undian'}
              </button>

              {revealedWinner && !isDrawing && (
                <button
                  type="button"
                  onClick={() => {
                    handleRemoveWinner(revealedWinner.id);
                    setRevealedWinner(null);
                    setDisplayCandidate(null);
                  }}
                  className="min-h-[52px] px-5 rounded-2xl border border-white/20 hover:bg-white/10 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  Undi Ulang
                </button>
              )}
            </div>
          </>
        )}

        {visualMode === 'spin' && (
          <>
            <SpinWheelStage
              pool={eligiblePool}
              soundEnabled={soundEnabled}
              accentColor={activeTheme.swatch}
              confettiColors={activeTheme.confetti}
              accentText={activeTheme.accentText}
              accentBtn={activeTheme.accentBtn}
              accentBtnHover={activeTheme.accentBtnHover}
              accentBtnText={activeTheme.accentBtnText}
              subText={activeTheme.subText}
              isFullscreen={isFullscreen}
              onSpinStart={() => {
                setStatusNotice(null);
                setRevealedWinner(null);
              }}
              onWinner={recordWinner}
              onEmptyPool={() => setStatusNotice(getEmptyPoolMessage())}
              revealedWinnerLabel={
                revealedWinner
                  ? `Selamat kepada pemenang — diundi adil dari ${revealedWinner.poolSize} kandidat`
                  : null
              }
              onResetWinner={
                revealedWinner
                  ? () => {
                      handleRemoveWinner(revealedWinner.id);
                      setRevealedWinner(null);
                    }
                  : undefined
              }
            />
            {statusNotice && (
              <p className="text-xs sm:text-sm text-amber-200 max-w-lg leading-relaxed">
                {statusNotice}
              </p>
            )}
          </>
        )}

        {visualMode === 'card' && (
          <>
            <CardDrawStage
              pool={eligiblePool}
              soundEnabled={soundEnabled}
              accentText={activeTheme.accentText}
              accentBtn={activeTheme.accentBtn}
              accentBtnHover={activeTheme.accentBtnHover}
              accentBtnText={activeTheme.accentBtnText}
              subText={activeTheme.subText}
              onDrawStart={() => {
                setStatusNotice(null);
                setRevealedWinner(null);
              }}
              onWinner={recordWinner}
              onEmptyPool={() => setStatusNotice(getEmptyPoolMessage())}
              revealedWinnerLabel={
                revealedWinner
                  ? `Selamat kepada pemenang — diundi adil dari ${revealedWinner.poolSize} kandidat`
                  : null
              }
              onResetWinner={
                revealedWinner
                  ? () => {
                      handleRemoveWinner(revealedWinner.id);
                      setRevealedWinner(null);
                    }
                  : undefined
              }
            />
            {statusNotice && (
              <p className="text-xs sm:text-sm text-amber-200 max-w-lg leading-relaxed">
                {statusNotice}
              </p>
            )}
          </>
        )}

        {/* Fair draw rules footer inside stage */}
        <div className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs ${activeTheme.subText}`}>
          {drawMode === 'regular' ? (
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyCheckedIn}
                onChange={(e) => setOnlyCheckedIn(e.target.checked)}
                className="accent-amber-400 w-4 h-4 rounded"
              />
              Hanya peserta sudah Check-In
            </label>
          ) : (
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'combined', label: `Semua (${filledPutraCount + filledPutriCount}/10)` },
                  { id: 'putra', label: `Putra 1–7 (${filledPutraCount}/7)` },
                  { id: 'putri', label: `Putri 1–3 (${filledPutriCount}/3)` },
                ] as Array<{ id: SpecialPoolScope; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSpecialScope(opt.id)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    specialScope === opt.id ? 'bg-white/20 text-white' : 'bg-white/5 hover:bg-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <span aria-hidden="true" className="opacity-40">·</span>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={excludeWinners}
              onChange={(e) => setExcludeWinners(e.target.checked)}
              className="accent-amber-400 w-4 h-4 rounded"
            />
            Kecualikan pemenang sebelumnya
          </label>
          <span aria-hidden="true" className="opacity-40">·</span>
          <span className="font-mono tabular-nums">Pool: {eligiblePool.length} peserta</span>
        </div>
      </section>

      {/* Special Door Prize Podium 10K Roster */}
      {drawMode === 'special' && (
        <section className="rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Daftar Finalis Door Prize Spesial — Podium 10K
              </h2>
              <p className="text-xs text-[#9FC4B8] mt-0.5">
                Klik slot untuk menetapkan peserta dari data Fun Run: Putra Potensial 1–7 dan Putri Potensial 1–3.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSlots(INITIAL_SLOTS)}
              className="text-xs text-[#9FC4B8] hover:text-rose-300 transition-colors cursor-pointer self-start sm:self-center"
            >
              Kosongkan semua slot
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Podium 10K Putra: Potensial 1-7 */}
            <div className="lg:col-span-7 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center justify-between">
                <span>Podium 10K Putra — Potensial 1–7</span>
                <span className="font-mono text-xs text-[#9FC4B8] tabular-nums">{filledPutraCount}/7 terisi</span>
              </h3>
              <ul className="divide-y divide-[#133329] border-t border-[#184235]">
                {slots
                  .filter((s) => s.group === 'putra')
                  .map((s) => {
                    const p = s.bib ? participantMap.get(s.bib.toUpperCase()) : null;
                    return (
                      <li key={s.slot} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="font-mono text-xs font-semibold text-amber-300 w-7 tabular-nums shrink-0">
                            #{s.rank}
                          </span>
                          {s.bib ? (
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {p?.nama || `BIB ${s.bib}`}
                              </p>
                              <p className="text-xs font-mono text-[#9FC4B8] tabular-nums">BIB {s.bib}</p>
                            </div>
                          ) : (
                            <span className="text-xs text-[#6F998C]">Belum dipilih</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPickingSlot(s.slot)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#143B30] hover:bg-[#1C5041] text-[#E3EFEA] text-xs font-medium transition-colors cursor-pointer"
                          >
                            {s.bib ? 'Ganti' : 'Pilih'}
                          </button>
                          {s.bib && (
                            <button
                              type="button"
                              onClick={() => handleAssignSlot(s.slot, null)}
                              aria-label={`Hapus ${s.label}`}
                              className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-rose-500/20 text-[#9FC4B8] hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </div>

            {/* Podium 10K Putri: Potensial 1-3 */}
            <div className="lg:col-span-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center justify-between">
                <span>Podium 10K Putri — Potensial 1–3</span>
                <span className="font-mono text-xs text-[#9FC4B8] tabular-nums">{filledPutriCount}/3 terisi</span>
              </h3>
              <ul className="divide-y divide-[#133329] border-t border-[#184235]">
                {slots
                  .filter((s) => s.group === 'putri')
                  .map((s) => {
                    const p = s.bib ? participantMap.get(s.bib.toUpperCase()) : null;
                    return (
                      <li key={s.slot} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="font-mono text-xs font-semibold text-amber-300 w-7 tabular-nums shrink-0">
                            #{s.rank}
                          </span>
                          {s.bib ? (
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {p?.nama || `BIB ${s.bib}`}
                              </p>
                              <p className="text-xs font-mono text-[#9FC4B8] tabular-nums">BIB {s.bib}</p>
                            </div>
                          ) : (
                            <span className="text-xs text-[#6F998C]">Belum dipilih</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPickingSlot(s.slot)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#143B30] hover:bg-[#1C5041] text-[#E3EFEA] text-xs font-medium transition-colors cursor-pointer"
                          >
                            {s.bib ? 'Ganti' : 'Pilih'}
                          </button>
                          {s.bib && (
                            <button
                              type="button"
                              onClick={() => handleAssignSlot(s.slot, null)}
                              aria-label={`Hapus ${s.label}`}
                              className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-rose-500/20 text-[#9FC4B8] hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Prizes & Winners Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Prize list manager */}
        <section className="lg:col-span-5 rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 flex flex-col gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Daftar Hadiah</h2>
            <p className="text-xs text-[#9FC4B8] mt-0.5">
              Pilih hadiah aktif yang sedang diundi di panggung.
            </p>
          </div>

          <ul className="divide-y divide-[#133329] border-t border-[#184235] flex-1">
            {visiblePrizes.map((pr) => {
              const active = pr.id === activePrize.id;
              return (
                <li key={pr.id} className="py-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPrizeId(pr.id)}
                    className={`flex-1 text-left text-sm transition-colors cursor-pointer truncate ${
                      active ? 'text-amber-300 font-semibold' : 'text-[#E3EFEA] hover:text-white'
                    }`}
                  >
                    {pr.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePrize(pr.id)}
                    aria-label={`Hapus ${pr.name}`}
                    className="min-h-[34px] min-w-[34px] rounded-lg text-[#7AA396] hover:text-rose-300 hover:bg-rose-500/15 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
            {visiblePrizes.length === 0 && (
              <li className="py-4 text-xs text-[#9FC4B8]">Belum ada hadiah di kategori ini. Tambahkan di bawah.</li>
            )}
          </ul>

          <form onSubmit={handleAddPrize} className="flex gap-2 pt-2 border-t border-[#184235]">
            <input
              type="text"
              value={newPrizeName}
              onChange={(e) => setNewPrizeName(e.target.value)}
              placeholder="Tambah nama hadiah..."
              className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-[#1E4F40] bg-[#051612] px-3.5 text-sm text-white placeholder:text-[#5F8A7C] focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newPrizeName.trim()}
              className="min-h-[42px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-[#1B3D32] disabled:text-[#7AA396] text-[#051612] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Tambah
            </button>
          </form>
        </section>

        {/* Transparent Winners Log */}
        <section className="lg:col-span-7 rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">Pemenang Tercatat</h2>
              <p className="text-xs text-[#9FC4B8] mt-0.5 tabular-nums">
                {winners.length} pemenang tersimpan · Transparan lengkap dengan jumlah kandidat &amp; waktu undian
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowResetModal(true)}
                disabled={winners.length === 0 && filledPutraCount + filledPutriCount === 0 && !displayCandidate}
                className="min-h-[38px] px-3.5 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset Undian
              </button>
              <button
                type="button"
                onClick={handleExportWinners}
                disabled={winners.length === 0}
                className="min-h-[38px] px-3.5 rounded-xl border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#E3EFEA] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Unduh CSV
              </button>
            </div>
          </div>

          {winners.length === 0 ? (
            <p className="text-xs text-[#9FC4B8] border-t border-[#184235] pt-6">
              Belum ada pemenang yang diundi. Tekan <strong className="text-white">Mulai Undian</strong> di panggung utama untuk memulai.
            </p>
          ) : (
            <ul className="divide-y divide-[#133329] border-t border-[#184235] max-h-[360px] overflow-y-auto pr-1">
              {winners.map((w) => (
                <li key={w.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-sm font-semibold text-amber-300 tabular-nums">{w.bib}</span>
                      <span className="text-sm font-semibold text-white">{w.nama}</span>
                    </div>
                    <p className="text-xs text-[#9FC4B8]">
                      {w.prizeName}
                      <span aria-hidden="true"> · </span>
                      {w.categoryLabel}
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">1/{w.poolSize} kandidat</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs text-[#9FC4B8] tabular-nums">{formatClock(w.wonAt)}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveWinner(w.id)}
                      aria-label={`Hapus pemenang ${w.nama}`}
                      title="Hapus pemenang"
                      className="min-h-[32px] min-w-[32px] rounded-lg text-[#7AA396] hover:text-rose-300 hover:bg-rose-500/15 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Modal picker for Special Podium 10K slots */}
      {pickingSlot && currentSlotObj && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setPickingSlot(null);
            setPickerQuery('');
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[#1E4F40] bg-[#082019] p-5 sm:p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  Pilih Podium 10K {currentSlotObj.group === 'putra' ? 'Putra' : 'Putri'} — Potensial {currentSlotObj.rank}
                </h3>
                <p className="text-xs text-[#9FC4B8]">Cari dari data peserta Fun Run yang tersinkron.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPickingSlot(null);
                  setPickerQuery('');
                }}
                aria-label="Tutup pemilih peserta"
                className="w-9 h-9 rounded-lg text-[#9FC4B8] hover:text-white hover:bg-[#103329] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#7AA396] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                autoFocus
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Cari nomor BIB, nama, atau NIP..."
                className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-[#1E4F40] bg-[#051612] text-sm text-white placeholder:text-[#5F8A7C] focus:border-amber-400 focus:outline-none"
              />
            </div>

            <ul className="divide-y divide-[#133329] overflow-y-auto flex-1 pr-1">
              {pickerCandidates.length === 0 ? (
                <li className="py-8 text-center text-xs text-[#9FC4B8]">
                  {participants.length === 0
                    ? 'Data peserta belum dimuat. Hubungkan Google Apps Script terlebih dahulu di tab Koneksi.'
                    : 'Tidak ada peserta yang cocok dengan pencarian.'}
                </li>
              ) : (
                pickerCandidates.map((p) => (
                  <li key={p.bib}>
                    <button
                      type="button"
                      onClick={() => handleAssignSlot(currentSlotObj.slot, p.bib)}
                      className="w-full py-3 px-2 rounded-lg hover:bg-[#0F3127] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">{p.nama}</p>
                        <p className="text-xs text-[#9FC4B8]">
                          NIP <span className="font-mono">{p.nip || '-'}</span>
                          {p.kategori ? ` · ${p.kategori}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-amber-300 tabular-nums shrink-0">
                        {p.bib}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Confirmation dialog for Reset Undian */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-draw-title"
          onClick={() => setShowResetModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-rose-400/35 bg-[#082019] p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 id="reset-draw-title" className="font-display text-lg font-bold text-white">
                Reset Undian Door Prize?
              </h3>
              <p className="text-xs sm:text-sm text-[#B8D0C6] leading-relaxed">
                Tindakan ini akan menghapus {winners.length} pemenang tercatat dan mengembalikan seluruh peserta ke pool undian. Daftar hadiah dan tema tetap tersimpan.
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => handleResetDraw(false)}
                className="w-full min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-[#051612] text-sm font-semibold transition-colors cursor-pointer"
              >
                Reset Pemenang Saja
              </button>
              <button
                type="button"
                onClick={() => handleResetDraw(true)}
                className="w-full min-h-[44px] rounded-xl border border-rose-400/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-sm font-semibold transition-colors cursor-pointer"
              >
                Reset Pemenang &amp; Slot Podium 10K
              </button>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="w-full min-h-[42px] rounded-xl text-[#9FC4B8] hover:text-white text-xs font-medium transition-colors cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
