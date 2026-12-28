import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Gift,
  History,
  Settings,
  Users,
  AlertCircle,
  ScanLine,
} from 'lucide-react';
import type {
  CheckInResponse,
  CheckInSource,
  ServerStateSnapshot,
} from './types';
import { ConnectionBanner } from './components/ConnectionBanner';
import { QrScannerPanel } from './components/QrScannerPanel';
import { CheckInModal } from './components/CheckInModal';
import { ParticipantsView } from './components/ParticipantsView';
import { HistoryView } from './components/HistoryView';
import { ConnectionView } from './components/ConnectionView';
import { DoorPrizeView } from './components/DoorPrizeView';
import { formatClock, playScanBeep, SOUND_OPTIONS, type SoundStyle } from './utils/audio';
import { DirectGasSyncClient, isStaticHostMode } from './utils/directGasClient';

type ActiveTab = 'scanner' | 'participants' | 'doorprize' | 'history' | 'connection';

const INITIAL_STATE: ServerStateSnapshot = {
  status: 'connecting',
  statusMessage: 'Menghubungkan otomatis ke Google Apps Script...',
  appsScriptUrl: '',
  syncIntervalMs: 4000,
  lastSyncedAt: null,
  connectedClients: 1,
  participants: [],
  logs: [],
  queue: [],
  diagnostic: {
    httpStatus: null,
    redirectLocation: null,
    latencyMs: null,
    checkedAt: null,
    errorCode: null,
    summary: 'Menghubungkan...',
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('scanner');
  const [state, setState] = useState<ServerStateSnapshot>(INITIAL_STATE);
  const [sseConnected, setSseConnected] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingBib, setCheckingBib] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [modalResult, setModalResult] = useState<CheckInResponse | null>(null);
  const [lastResult, setLastResult] = useState<CheckInResponse | null>(null);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('funrun_sound') !== 'off';
    } catch {
      return true;
    }
  });
  const [soundStyle, setSoundStyle] = useState<SoundStyle>(() => {
    try {
      const saved = localStorage.getItem('funrun_sound_style') as SoundStyle | null;
      return saved && SOUND_OPTIONS.some((o) => o.id === saved) ? saved : 'chime';
    } catch {
      return 'chime';
    }
  });
  const [autoDismissModal, setAutoDismissModal] = useState<boolean>(() => {
    try {
      return localStorage.getItem('funrun_auto_dismiss') !== 'off';
    } catch {
      return true;
    }
  });

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const soundStyleRef = useRef(soundStyle);
  soundStyleRef.current = soundStyle;
  const submittingRef = useRef(false);
  const directClientRef = useRef<DirectGasSyncClient | null>(null);
  const [useDirectMode, setUseDirectMode] = useState<boolean>(() => isStaticHostMode());

  // Real-time connection: SSE server mode on Node/AI Studio, direct Apps Script polling on static hosts like GitHub Pages
  useEffect(() => {
    let active = true;
    let unsubscribeDirect: (() => void) | null = null;
    let es: EventSource | null = null;

    const activateDirectMode = () => {
      if (!active) return;
      if (!directClientRef.current) {
        directClientRef.current = new DirectGasSyncClient();
      }
      setUseDirectMode(true);
      setSseConnected(true);
      unsubscribeDirect = directClientRef.current.subscribe((snapshot) => {
        if (active) setState(snapshot);
      });
    };

    if (useDirectMode) {
      activateDirectMode();
      return () => {
        active = false;
        unsubscribeDirect?.();
      };
    }

    // Probe backend briefly so custom static domains fall back cleanly without staying stuck offline
    fetch('/api/state', { cache: 'no-store' })
      .then((resp) => {
        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok || !contentType.includes('application/json')) {
          throw new Error('NO_BACKEND');
        }
        return resp.json() as Promise<ServerStateSnapshot>;
      })
      .then((snapshot) => {
        if (!active) return;
        setState(snapshot);
        setSseConnected(true);
        es = new EventSource('/api/events');

        es.onopen = () => {
          setSseConnected(true);
        };

        es.addEventListener('state', (evt) => {
          try {
            const nextSnap = JSON.parse((evt as MessageEvent).data) as ServerStateSnapshot;
            setState(nextSnap);
            setSseConnected(true);
          } catch {
            // Ignore malformed event payload
          }
        });

        es.addEventListener('presence', (evt) => {
          try {
            const payload = JSON.parse((evt as MessageEvent).data) as { connectedClients: number };
            setState((prev) => ({ ...prev, connectedClients: payload.connectedClients }));
          } catch {
            // Ignore malformed presence payload
          }
        });

        es.onerror = () => {
          setSseConnected(false);
        };
      })
      .catch(() => {
        activateDirectMode();
      });

    return () => {
      active = false;
      es?.close();
      unsubscribeDirect?.();
    };
  }, [useDirectMode]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('funrun_sound', next ? 'on' : 'off');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const handleSoundStyleChange = useCallback((next: SoundStyle) => {
    setSoundStyle(next);
    try {
      localStorage.setItem('funrun_sound_style', next);
    } catch {
      // Ignore storage error
    }
  }, []);

  const toggleAutoDismiss = useCallback(() => {
    setAutoDismissModal((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('funrun_auto_dismiss', next ? 'on' : 'off');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const handleSubmitBib = useCallback(async (bib: string, source: CheckInSource) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    if (source === 'list') setCheckingBib(bib);
    try {
      let data: CheckInResponse;
      if (directClientRef.current) {
        data = await directClientRef.current.submitCheckIn(bib, source);
      } else {
        const resp = await fetch('/api/checkin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bib, source }),
        });
        data = (await resp.json()) as CheckInResponse;
      }
      setLastResult(data);
      setModalResult(data);

      if (data.status === 'success') {
        playScanBeep('success', soundRef.current, soundStyleRef.current);
      } else if (data.status === 'already_checked_in' || data.status === 'queued') {
        playScanBeep('warning', soundRef.current, soundStyleRef.current);
      } else {
        playScanBeep('error', soundRef.current, soundStyleRef.current);
      }
    } catch {
      const fallback: CheckInResponse = {
        ok: false,
        status: 'error',
        bib,
        message: 'Tidak dapat menghubungi server sinkronisasi. Periksa koneksi jaringan.',
      };
      setLastResult(fallback);
      setModalResult(fallback);
      playScanBeep('error', soundRef.current, soundStyleRef.current);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setCheckingBib(null);
    }
  }, []);

  const handleSyncNow = useCallback(async () => {
    setRetrying(true);
    try {
      if (directClientRef.current) {
        const snapshot = await directClientRef.current.syncNow();
        setState(snapshot);
      } else {
        const resp = await fetch('/api/sync-now', { method: 'POST' });
        if (resp.ok) {
          const snapshot = (await resp.json()) as ServerStateSnapshot;
          setState(snapshot);
        }
      }
    } finally {
      setRetrying(false);
    }
  }, []);

  const handleFlushQueue = useCallback(async () => {
    if (directClientRef.current) {
      const snapshot = await directClientRef.current.flushQueue();
      setState(snapshot);
      return;
    }
    const resp = await fetch('/api/queue/flush', { method: 'POST' });
    if (resp.ok) {
      const snapshot = (await resp.json()) as ServerStateSnapshot;
      setState(snapshot);
    }
  }, []);

  const handleSaveConfig = useCallback(async (appsScriptUrl: string, syncIntervalMs: number) => {
    try {
      if (directClientRef.current) {
        const result = await directClientRef.current.updateConfig(appsScriptUrl, syncIntervalMs);
        if (result.state) setState(result.state);
        return { ok: result.ok, error: result.error };
      }
      const resp = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appsScriptUrl, syncIntervalMs }),
      });
      const data = (await resp.json()) as { ok: boolean; error?: string; state?: ServerStateSnapshot };
      if (!resp.ok || !data.ok) {
        return { ok: false, error: data.error || 'Gagal menyimpan konfigurasi.' };
      }
      if (data.state) setState(data.state);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal menyimpan pengaturan koneksi.' };
    }
  }, []);

  const kpi = useMemo(() => {
    const total = state.participants.length;
    const checkedIn = state.participants.filter((p) =>
      String(p.statusCheckIn || '').toLowerCase().includes('sudah')
    ).length;
    const pending = Math.max(0, total - checkedIn);
    const pct = total > 0 ? Math.round((checkedIn / total) * 100) : 0;
    return { total, checkedIn, pending, pct };
  }, [state.participants]);

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof ScanLine }> = [
    { id: 'scanner', label: 'Scanner', icon: ScanLine },
    { id: 'participants', label: 'Peserta', icon: Users },
    { id: 'doorprize', label: 'Door Prize', icon: Gift },
    { id: 'history', label: 'Riwayat', icon: History },
    { id: 'connection', label: 'Koneksi', icon: Settings },
  ];

  const handleSelectTab = (tab: ActiveTab) => {
    if (tab !== 'scanner' && cameraActive) {
      setCameraActive(false);
    }
    setActiveTab(tab);
  };

  const handlePrimaryCameraAction = () => {
    if (activeTab !== 'scanner') {
      setActiveTab('scanner');
      setCameraActive(true);
    } else {
      setCameraActive((prev) => !prev);
    }
  };

  return (
    <div className="min-h-screen bg-[#051612] text-[#F1F7F4] flex flex-col">
      {/* Three-zone top bar contract */}
      <header className="sticky top-0 z-30 border-b border-[#14352B] bg-[#051612]/92 backdrop-blur-md">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('scanner')}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Fun Run 2027
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="Navigasi utama">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'text-white border-amber-400'
                      : 'text-[#9FC4B8] border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handlePrimaryCameraAction}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cameraActive && activeTab === 'scanner'
                ? 'bg-rose-500/20 border border-rose-400/40 text-rose-200 hover:bg-rose-500/30'
                : 'bg-amber-400 hover:bg-amber-300 text-[#051612]'
            }`}
          >
            {cameraActive && activeTab === 'scanner' ? (
              <>
                <CameraOff className="w-3.5 h-3.5" aria-hidden="true" />
                Stop Kamera
              </>
            ) : (
              <>
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                Mulai Kamera
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-12 space-y-6">
        <ConnectionBanner
          status={state.status}
          sseConnected={sseConnected}
          lastSyncedAt={state.lastSyncedAt}
          syncIntervalMs={state.syncIntervalMs}
          connectedClients={state.connectedClients}
          diagnostic={state.diagnostic}
          queueCount={state.queue.length}
          onOpenConnection={() => setActiveTab('connection')}
          onRetryNow={() => void handleSyncNow()}
          retrying={retrying}
        />

        {/* Compact 4-column live KPI strip */}
        {activeTab === 'scanner' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="rounded-xl border border-[#184235] bg-[#0A221B] px-4 py-3.5 sm:px-5 sm:py-4">
                <p className="text-xs text-[#9FC4B8]">Total Peserta</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-1">
                  {kpi.total}
                </p>
              </div>
              <div className="rounded-xl border border-[#184235] bg-[#0A221B] px-4 py-3.5 sm:px-5 sm:py-4">
                <p className="text-xs text-[#9FC4B8]">Sudah Check-In</p>
                <div className="flex items-baseline gap-2 mt-1">
                  <p className="font-display text-2xl sm:text-3xl font-bold text-emerald-400 tabular-nums">
                    {kpi.checkedIn}
                  </p>
                  {kpi.total > 0 && (
                    <span className="font-mono text-xs text-[#9FC4B8] tabular-nums">{kpi.pct}%</span>
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-[#184235] bg-[#0A221B] px-4 py-3.5 sm:px-5 sm:py-4">
                <p className="text-xs text-[#9FC4B8]">Belum Hadir</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-amber-300 tabular-nums mt-1">
                  {kpi.pending}
                </p>
              </div>
              <div className="rounded-xl border border-[#184235] bg-[#0A221B] px-4 py-3.5 sm:px-5 sm:py-4">
                <p className="text-xs text-[#9FC4B8]">Antrean Offline</p>
                <p className={`font-display text-2xl sm:text-3xl font-bold tabular-nums mt-1 ${state.queue.length > 0 ? 'text-amber-300' : 'text-white'}`}>
                  {state.queue.length}
                </p>
              </div>
            </div>

            {/* Balanced 2-column Scanner workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-6">
                <QrScannerPanel
                  cameraActive={cameraActive}
                  onCameraActiveChange={setCameraActive}
                  onSubmitBib={handleSubmitBib}
                  submitting={submitting}
                  isPaused={Boolean(modalResult) || submitting}
                  soundEnabled={soundEnabled}
                  onToggleSound={toggleSound}
                  soundStyle={soundStyle}
                  onSoundStyleChange={handleSoundStyleChange}
                  autoDismissModal={autoDismissModal}
                  onToggleAutoDismiss={toggleAutoDismiss}
                />
              </div>

              <div className="lg:col-span-6 flex flex-col gap-6">
                {/* Latest check-in verification panel */}
                <section className="rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-semibold text-white">Hasil Check-In Terakhir</h2>
                    {kpi.total > 0 && (
                      <span className="font-mono text-xs text-[#9FC4B8] tabular-nums">
                        {kpi.checkedIn}/{kpi.total} hadir
                      </span>
                    )}
                  </div>

                  {lastResult ? (
                    <div className="border-t border-[#184235] pt-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        {lastResult.status === 'success' ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                            <span className="text-emerald-300">Tersimpan ke Google Spreadsheet</span>
                          </>
                        ) : lastResult.status === 'already_checked_in' ? (
                          <>
                            <Clock className="w-4 h-4 text-amber-300" aria-hidden="true" />
                            <span className="text-amber-200">Sudah check-in sebelumnya</span>
                          </>
                        ) : lastResult.status === 'queued' ? (
                          <>
                            <Clock className="w-4 h-4 text-amber-300" aria-hidden="true" />
                            <span className="text-amber-200">Masuk antrean kirim otomatis</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-4 h-4 text-rose-400" aria-hidden="true" />
                            <span className="text-rose-300">{lastResult.message}</span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-display text-xl font-bold text-white">
                          {lastResult.participant?.nama || `BIB ${lastResult.bib}`}
                        </p>
                        <p className="font-mono text-2xl font-bold text-amber-300 tabular-nums">
                          {lastResult.participant?.bib || lastResult.bib}
                        </p>
                      </div>

                      {lastResult.participant && (
                        <div className="text-xs text-[#9FC4B8] flex flex-wrap gap-x-3 gap-y-1">
                          <span>NIP: <span className="text-[#E3EFEA] font-mono">{lastResult.participant.nip || '-'}</span></span>
                          <span aria-hidden="true">·</span>
                          <span>Darurat: <span className="text-[#E3EFEA]">{lastResult.participant.darurat || '-'}</span></span>
                          <span aria-hidden="true">·</span>
                          <span>Medis: <span className="text-[#E3EFEA]">{lastResult.participant.medis || 'Tidak ada'}</span></span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="border-t border-[#184235] pt-6 pb-2 text-center space-y-1.5">
                      <p className="text-sm text-[#D6E4DE]">Menunggu QR Code atau Nomor BIB</p>
                      <p className="text-xs text-[#9FC4B8]">
                        Data peserta akan diverifikasi otomatis dan langsung disiarkan ke seluruh perangkat panitia.
                      </p>
                    </div>
                  )}
                </section>

                {/* Live recent activity feed */}
                <section className="rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 flex-1 flex flex-col">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <h2 className="font-display text-lg font-semibold text-white">Aktivitas Terbaru</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      className="text-xs text-[#9FC4B8] hover:text-amber-300 transition-colors cursor-pointer"
                    >
                      Lihat semua
                    </button>
                  </div>

                  {state.logs.length === 0 ? (
                    <p className="text-xs text-[#9FC4B8] border-t border-[#184235] pt-5 flex-1">
                      Belum ada scan masuk. Semua check-in baru dari kamera, input manual, maupun perangkat lain akan muncul di sini seketika.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#133329] border-t border-[#184235]">
                      {state.logs.slice(0, 5).map((entry) => (
                        <li key={entry.id} className="py-3 flex items-center justify-between gap-3 text-xs sm:text-sm">
                          <div className="min-w-0 flex items-baseline gap-2.5">
                            <span className="font-mono font-semibold text-amber-300 tabular-nums shrink-0">
                              {entry.bib}
                            </span>
                            <span className="text-white truncate">
                              {entry.nama !== '-' ? entry.nama : entry.message}
                            </span>
                          </div>
                          <span className="font-mono text-xs text-[#9FC4B8] tabular-nums shrink-0">
                            {formatClock(entry.timestamp)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'participants' && (
          <ParticipantsView
            participants={state.participants}
            status={state.status}
            onCheckIn={handleSubmitBib}
            checkingBib={checkingBib}
            onOpenConnection={() => setActiveTab('connection')}
          />
        )}

        {activeTab === 'doorprize' && (
          <DoorPrizeView participants={state.participants} />
        )}

        {activeTab === 'history' && <HistoryView logs={state.logs} />}

        {activeTab === 'connection' && (
          <ConnectionView
            status={state.status}
            statusMessage={state.statusMessage}
            appsScriptUrl={state.appsScriptUrl}
            syncIntervalMs={state.syncIntervalMs}
            lastSyncedAt={state.lastSyncedAt}
            diagnostic={state.diagnostic}
            queue={state.queue}
            onSaveConfig={handleSaveConfig}
            onSyncNow={handleSyncNow}
            onFlushQueue={handleFlushQueue}
          />
        )}
      </main>

      {/* Mobile thumb-zone bottom navigation */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#14352B] bg-[#051612]/95 backdrop-blur-md grid grid-cols-5 h-16"
        aria-label="Navigasi bawah"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active ? 'text-amber-300' : 'text-[#9FC4B8]'
              }`}
            >
              <Icon className="w-4.5 h-4.5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <CheckInModal
        result={modalResult}
        autoDismiss={autoDismissModal}
        onClose={() => setModalResult(null)}
      />
    </div>
  );
}
