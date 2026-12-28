import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, WifiOff, ArrowRight } from 'lucide-react';
import type { ConnectionDiagnostic, SyncStatus } from '../types';
import { formatRelativeTime } from '../utils/audio';

interface ConnectionBannerProps {
  status: SyncStatus;
  sseConnected: boolean;
  lastSyncedAt: string | null;
  syncIntervalMs: number;
  connectedClients: number;
  diagnostic: ConnectionDiagnostic;
  queueCount: number;
  onOpenConnection: () => void;
  onRetryNow: () => void;
  retrying: boolean;
}

export function ConnectionBanner({
  status,
  sseConnected,
  lastSyncedAt,
  syncIntervalMs,
  connectedClients,
  diagnostic,
  queueCount,
  onOpenConnection,
  onRetryNow,
  retrying,
}: ConnectionBannerProps) {
  const intervalSec = Math.round(syncIntervalMs / 1000);

  if (status === 'auth_required') {
    return (
      <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-amber-200">
              Akses Google Apps Script perlu dibuka ke &ldquo;Anyone&rdquo;
            </p>
            <p className="text-xs sm:text-sm text-[#D6E4DE] leading-relaxed">
              Server sudah mencoba konek otomatis, namun URL Apps Script mengalihkan ke halaman login Google ({diagnostic.httpStatus ? `HTTP ${diagnostic.httpStatus}` : 'ServiceLogin'}). Ubah izin deployment Web App menjadi <strong className="text-white">Anyone</strong> agar data tersinkron real-time otomatis.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 sm:pl-4">
          <button
            type="button"
            onClick={onRetryNow}
            disabled={retrying}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-amber-300/30 bg-transparent hover:bg-amber-400/10 text-amber-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
            Cek Lagi
          </button>
          <button
            type="button"
            onClick={onOpenConnection}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#051612] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cara Perbaiki
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  if (status === 'error' || !sseConnected) {
    return (
      <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-4 py-3 sm:px-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <WifiOff className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 text-xs sm:text-sm text-[#F1F7F4]">
            <span className="font-semibold text-rose-200">
              {!sseConnected ? 'Menyambungkan ulang ke server lokal...' : 'Koneksi ke Google Apps Script terganggu'}
            </span>
            <span className="text-[#B8D0C6]">
              {' · '}
              {!sseConnected
                ? 'Browser otomatis mencoba menyambung kembali.'
                : `${diagnostic.summary} · Otomatis mencoba ulang`}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenConnection}
          className="min-h-[40px] px-3.5 py-2 rounded-lg border border-rose-300/30 text-rose-100 hover:bg-rose-400/10 text-xs font-medium whitespace-nowrap shrink-0 self-start sm:self-center transition-colors cursor-pointer"
        >
          Periksa Koneksi
        </button>
      </div>
    );
  }

  const isWorking = status === 'connecting' || status === 'syncing';

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-[#14352B] pb-3 text-xs text-[#9FC4B8]">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {isWorking ? (
          <Loader2 className="w-3.5 h-3.5 text-amber-300 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
        )}
        <span className={isWorking ? 'text-amber-200 font-medium' : 'text-emerald-300 font-medium'}>
          {isWorking ? 'Menghubungkan otomatis...' : 'Sinkronisasi otomatis aktif'}
        </span>
        <span aria-hidden="true" className="text-[#356154]">·</span>
        <span>Interval {intervalSec} detik</span>
        <span aria-hidden="true" className="text-[#356154]">·</span>
        <span className="font-mono tabular-nums">Terakhir: {formatRelativeTime(lastSyncedAt)}</span>
        {queueCount > 0 && (
          <>
            <span aria-hidden="true" className="text-[#356154]">·</span>
            <span className="text-amber-300 font-medium tabular-nums">{queueCount} antrean otomatis</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-2.5">
        <span className="font-mono tabular-nums">{connectedClients} perangkat terhubung</span>
        <span aria-hidden="true" className="text-[#356154]">·</span>
        <button
          type="button"
          onClick={onOpenConnection}
          className="text-[#D6E4DE] hover:text-amber-300 underline-offset-4 hover:underline transition-colors cursor-pointer"
        >
          Pengaturan
        </button>
      </div>
    </div>
  );
}
