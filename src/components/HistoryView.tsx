import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import type { CheckInLogEntry, CheckInSource } from '../types';
import { formatClock } from '../utils/audio';

interface HistoryViewProps {
  logs: CheckInLogEntry[];
}

function sourceLabel(source: CheckInSource): string {
  switch (source) {
    case 'camera':
      return 'Kamera QR';
    case 'manual':
      return 'Input Manual';
    case 'list':
      return 'Daftar Peserta';
    case 'queue_retry':
      return 'Sinkron Antrean';
  }
}

export function HistoryView({ logs }: HistoryViewProps) {
  return (
    <section className="rounded-2xl border border-[#184235] bg-[#0A221B] overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-[#184235]">
        <h2 className="font-display text-xl font-semibold text-white">Riwayat Check-In</h2>
        <p className="text-xs text-[#9FC4B8] mt-0.5 tabular-nums">
          {logs.length} aktivitas tercatat · Disiarkan real-time ke seluruh perangkat yang terbuka
        </p>
      </div>

      {logs.length === 0 ? (
        <div className="px-6 py-14 text-center space-y-2">
          <p className="text-sm font-medium text-white">Belum ada aktivitas scan</p>
          <p className="text-xs text-[#9FC4B8]">
            Setiap scan QR, input manual, maupun check-in dari perangkat lain akan muncul di sini secara otomatis.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[#133329]">
          {logs.map((entry) => {
            const Icon =
              entry.status === 'success'
                ? CheckCircle2
                : entry.status === 'already_checked_in' || entry.status === 'queued'
                  ? Clock
                  : AlertCircle;

            const iconColor =
              entry.status === 'success'
                ? 'text-emerald-400'
                : entry.status === 'already_checked_in' || entry.status === 'queued'
                  ? 'text-amber-300'
                  : 'text-rose-400';

            const statusText =
              entry.status === 'success'
                ? 'Berhasil'
                : entry.status === 'already_checked_in'
                  ? 'Duplikat'
                  : entry.status === 'queued'
                    ? 'Antrean'
                    : 'Gagal';

            return (
              <li
                key={entry.id}
                className="px-5 sm:px-6 py-4 flex items-start justify-between gap-4 hover:bg-[#0D2B22] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 mt-1 ${iconColor}`} aria-hidden="true" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-sm font-semibold text-amber-300 tabular-nums">
                        {entry.bib}
                      </span>
                      <span className="text-sm font-medium text-white truncate">
                        {entry.nama !== '-' ? entry.nama : statusText}
                      </span>
                    </div>
                    <p className="text-xs text-[#9FC4B8]">
                      {statusText}
                      <span aria-hidden="true"> · </span>
                      {sourceLabel(entry.source)}
                      <span aria-hidden="true"> · </span>
                      {entry.message}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs text-[#9FC4B8] tabular-nums shrink-0 mt-0.5">
                  {formatClock(entry.timestamp)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
