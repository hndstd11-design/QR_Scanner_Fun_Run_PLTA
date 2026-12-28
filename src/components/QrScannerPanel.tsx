import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, SwitchCamera, Volume2, VolumeX, ArrowRight, Loader2 } from 'lucide-react';
import type { CheckInSource } from '../types';
import { playScanBeep, SOUND_OPTIONS, type SoundStyle } from '../utils/audio';

interface QrScannerPanelProps {
  cameraActive: boolean;
  onCameraActiveChange: (active: boolean) => void;
  onSubmitBib: (bib: string, source: CheckInSource) => Promise<void>;
  submitting: boolean;
  isPaused: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  soundStyle: SoundStyle;
  onSoundStyleChange: (style: SoundStyle) => void;
  autoDismissModal: boolean;
  onToggleAutoDismiss: () => void;
}

function normalizeScanKey(raw: string): string {
  const text = String(raw || '').trim().toUpperCase();
  const match = text.match(/\b(10\d{3,})\b/) || text.match(/\b(\d{4,})\b/);
  if (match?.[1]) return match[1];
  return text.replace(/[^A-Z0-9_-]/g, '');
}

export function QrScannerPanel({
  cameraActive,
  onCameraActiveChange,
  onSubmitBib,
  submitting,
  isPaused,
  soundEnabled,
  onToggleSound,
  soundStyle,
  onSoundStyleChange,
  autoDismissModal,
  onToggleAutoDismiss,
}: QrScannerPanelProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastCodeRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const inFlightRef = useRef(false);
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [startingCamera, setStartingCamera] = useState(false);
  const [manualBib, setManualBib] = useState('');

  useEffect(() => {
    let cancelled = false;

    const stopScanner = async () => {
      const instance = scannerRef.current;
      if (instance) {
        try {
          if (instance.isScanning) {
            await instance.stop();
          }
          instance.clear();
        } catch {
          // Ignore teardown race errors
        }
        scannerRef.current = null;
      }
    };

    const startScanner = async () => {
      setCameraError(null);
      setStartingCamera(true);
      try {
        await stopScanner();
        if (cancelled) return;

        const instance = new Html5Qrcode('funrun-qr-reader');
        scannerRef.current = instance;

        await instance.start(
          { facingMode },
          {
            fps: 12,
            qrbox: { width: 220, height: 220 },
            aspectRatio: 1.333,
          },
          (decodedText) => {
            if (pausedRef.current || inFlightRef.current) return;
            const raw = String(decodedText || '').trim();
            const key = normalizeScanKey(raw);
            if (!key) return;
            const now = Date.now();
            // Same QR cooldown: 5 seconds after last scan completion
            if (key === lastCodeRef.current.key && now - lastCodeRef.current.at < 5000) {
              return;
            }
            inFlightRef.current = true;
            lastCodeRef.current = { key, at: now };
            void onSubmitBib(raw, 'camera').finally(() => {
              lastCodeRef.current = { key, at: Date.now() };
              inFlightRef.current = false;
            });
          },
          () => undefined
        );
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Pastikan izin kamera diberikan di browser.';
          setCameraError(`Kamera tidak dapat dibuka: ${msg}`);
          onCameraActiveChange(false);
        }
      } finally {
        if (!cancelled) setStartingCamera(false);
      }
    };

    if (cameraActive) {
      void startScanner();
    } else {
      void stopScanner();
    }

    return () => {
      cancelled = true;
      void stopScanner();
    };
  }, [cameraActive, facingMode, onCameraActiveChange, onSubmitBib]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = manualBib.trim();
    if (!value || submitting) return;
    await onSubmitBib(value, 'manual');
    setManualBib('');
    manualInputRef.current?.focus();
  };

  return (
    <section className="rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 flex flex-col gap-5 h-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Pemindai QR Langsung</h2>
          <p className="text-xs text-[#9FC4B8] mt-0.5">
            {cameraActive ? 'Arahkan QR Code e-ticket ke dalam bingkai.' : 'Aktifkan kamera atau gunakan barcode gun / input manual.'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {cameraActive && (
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              title="Ganti kamera depan/belakang"
              aria-label="Ganti kamera depan atau belakang"
              className="min-h-[40px] min-w-[40px] rounded-lg border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#D6E4DE] flex items-center justify-center transition-colors cursor-pointer"
            >
              <SwitchCamera className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Matikan bunyi beep' : 'Aktifkan bunyi beep'}
            aria-label={soundEnabled ? 'Matikan suara scan' : 'Aktifkan suara scan'}
            className="min-h-[40px] min-w-[40px] rounded-lg border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#D6E4DE] flex items-center justify-center transition-colors cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-[#9FC4B8]" />}
          </button>
        </div>
      </div>

      {/* Camera viewport */}
      <div className="relative rounded-xl border border-[#184235] bg-[#04110D] overflow-hidden min-h-[260px] sm:min-h-[300px] flex items-center justify-center">
        <div id="funrun-qr-reader" className={`w-full h-full ${cameraActive ? 'block' : 'hidden'}`} />

        {!cameraActive && (
          <div className="px-6 py-10 text-center space-y-4 max-w-xs">
            <div className="w-14 h-14 mx-auto rounded-2xl border border-[#1F5343] bg-[#082019] flex items-center justify-center">
              <Camera className="w-6 h-6 text-amber-300" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-white">Kamera belum aktif</p>
              <p className="text-xs text-[#9FC4B8] leading-relaxed">
                Izinkan akses kamera pada browser HP atau laptop untuk check-in otomatis begitu QR terdeteksi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onCameraActiveChange(true)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#051612] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
              Mulai Kamera
            </button>
          </div>
        )}

        {cameraActive && startingCamera && (
          <div className="absolute inset-0 bg-[#04110D]/85 flex flex-col items-center justify-center gap-2 text-xs text-[#D6E4DE]">
            <Loader2 className="w-6 h-6 text-amber-300 animate-spin" aria-hidden="true" />
            Membuka aliran kamera...
          </div>
        )}
      </div>

      {cameraError && (
        <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-lg px-3.5 py-2.5">
          {cameraError}
        </p>
      )}

      {cameraActive && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-[#9FC4B8] cursor-pointer select-none min-h-[36px]">
            <input
              type="checkbox"
              checked={autoDismissModal}
              onChange={onToggleAutoDismiss}
              className="accent-amber-400 w-4 h-4 rounded"
            />
            Tutup otomatis pop-up setelah 2,5 detik
          </label>
          <button
            type="button"
            onClick={() => onCameraActiveChange(false)}
            className="min-h-[40px] px-4 py-2 rounded-lg border border-rose-400/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <CameraOff className="w-3.5 h-3.5" aria-hidden="true" />
            Matikan Kamera
          </button>
        </div>
      )}

      {/* Pengaturan suara scan */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <label htmlFor="scan-sound-select" className="text-[#9FC4B8] shrink-0">
          Suara check-in
        </label>
        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <select
            id="scan-sound-select"
            value={soundStyle}
            disabled={!soundEnabled}
            onChange={(e) => {
              const next = e.target.value as SoundStyle;
              onSoundStyleChange(next);
              playScanBeep('success', true, next);
            }}
            className="min-h-[38px] rounded-lg border border-[#1E4F40] bg-[#051612] px-3 text-xs text-[#F1F7F4] focus:border-amber-400 focus:outline-none transition-colors disabled:opacity-45 cursor-pointer"
          >
            {SOUND_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => playScanBeep('success', true, soundStyle)}
            className="min-h-[38px] px-3 rounded-lg border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#D6E4DE] hover:text-amber-300 font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            Tes Suara
          </button>
        </div>
      </div>

      {/* Manual BIB / Barcode gun input */}
      <form onSubmit={handleManualSubmit} className="pt-4 border-t border-[#184235] space-y-2 mt-auto">
        <label htmlFor="manual-bib-input" className="block text-xs font-medium text-[#D6E4DE]">
          Input manual BIB atau barcode gun
        </label>
        <div className="flex gap-2">
          <input
            ref={manualInputRef}
            id="manual-bib-input"
            type="text"
            value={manualBib}
            onChange={(e) => setManualBib(e.target.value)}
            placeholder="Contoh: 10001"
            autoComplete="off"
            inputMode="text"
            className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#1E4F40] bg-[#051612] px-4 text-sm font-mono uppercase text-white placeholder:text-[#5F8A7C] placeholder:normal-case focus:border-amber-400 focus:outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={submitting || !manualBib.trim()}
            className="min-h-[44px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-[#1B3D32] disabled:text-[#7AA396] text-[#051612] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <>
                Check-In
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
