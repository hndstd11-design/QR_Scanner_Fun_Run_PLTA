import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, Clock, X } from 'lucide-react';
import type { CheckInResponse } from '../types';

interface CheckInModalProps {
  result: CheckInResponse | null;
  autoDismiss: boolean;
  onClose: () => void;
}

export function CheckInModal({ result, autoDismiss, onClose }: CheckInModalProps) {
  useEffect(() => {
    if (!result || !autoDismiss) return;
    const timer = setTimeout(onClose, 2600);
    return () => clearTimeout(timer);
  }, [result, autoDismiss, onClose]);

  if (!result) return null;

  const isSuccess = result.status === 'success';
  const isAlready = result.status === 'already_checked_in';
  const isQueued = result.status === 'queued';

  const icon = isSuccess ? (
    <CheckCircle2 className="w-8 h-8 text-emerald-400" aria-hidden="true" />
  ) : isAlready || isQueued ? (
    <Clock className="w-8 h-8 text-amber-300" aria-hidden="true" />
  ) : (
    <AlertCircle className="w-8 h-8 text-rose-400" aria-hidden="true" />
  );

  const label = isSuccess
    ? 'Check-In Berhasil'
    : isAlready
      ? 'Sudah Check-In Sebelumnya'
      : isQueued
        ? 'Disimpan ke Antrean Otomatis'
        : 'BIB Tidak Ditemukan';

  const accentBorder = isSuccess
    ? 'border-emerald-400/40'
    : isAlready || isQueued
      ? 'border-amber-400/45'
      : 'border-rose-400/40';

  const p = result.participant;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkin-modal-title"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-md rounded-2xl border ${accentBorder} bg-[#082019] p-6 sm:p-7 shadow-2xl space-y-5 relative`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup dialog"
          className="absolute top-4 right-4 w-10 h-10 rounded-lg flex items-center justify-center text-[#9FC4B8] hover:text-white hover:bg-[#103329] transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 pr-10">
          {icon}
          <div>
            <h2 id="checkin-modal-title" className="text-lg font-bold text-white leading-snug">
              {label}
            </h2>
            <p className="text-xs text-[#9FC4B8] mt-0.5">{result.message}</p>
          </div>
        </div>

        <div className="border-y border-[#184235] py-5 text-center space-y-1.5">
          <p className="text-xs text-[#9FC4B8]">Nomor BIB</p>
          <p className="font-mono text-4xl font-bold text-amber-300 tabular-nums tracking-wide">
            {p?.bib || result.bib}
          </p>
          {p && (
            <>
              <p className="font-display text-xl font-bold text-white pt-1.5">{p.nama}</p>
              <p className="text-xs text-[#9FC4B8]">
                NIP <span className="font-mono text-[#E3EFEA]">{p.nip || '-'}</span>
                {p.waktuCheckIn && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums text-[#E3EFEA]">{p.waktuCheckIn}</span>
                  </>
                )}
              </p>
            </>
          )}
        </div>

        {p && (p.darurat !== '-' || (p.medis && p.medis.toLowerCase() !== 'tidak ada')) && (
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <p className="text-[#9FC4B8]">Kontak Darurat</p>
              <p className="text-white font-medium mt-0.5 break-words">{p.darurat || '-'}</p>
            </div>
            <div>
              <p className="text-[#9FC4B8]">Catatan Medis</p>
              <p className="text-white font-medium mt-0.5 break-words">{p.medis || 'Tidak ada'}</p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-[#051612] text-sm font-semibold transition-colors cursor-pointer"
        >
          Lanjutkan Scan
        </button>
      </div>
    </div>
  );
}
