import { useMemo, useState } from 'react';
import { Check, Download, Search, Loader2 } from 'lucide-react';
import type { CheckInSource, Participant, SyncStatus } from '../types';

type FilterMode = 'all' | 'checked_in' | 'pending';

interface ParticipantsViewProps {
  participants: Participant[];
  status: SyncStatus;
  onCheckIn: (bib: string, source: CheckInSource) => Promise<void>;
  checkingBib: string | null;
  onOpenConnection: () => void;
}

function isDone(p: Participant): boolean {
  return String(p.statusCheckIn || '').toLowerCase().includes('sudah');
}

function escapeCsvCell(val: string | undefined): string {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function ParticipantsView({
  participants,
  status,
  onCheckIn,
  checkingBib,
  onOpenConnection,
}: ParticipantsViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  const counts = useMemo(() => {
    const done = participants.filter(isDone).length;
    return {
      all: participants.length,
      checked_in: done,
      pending: Math.max(0, participants.length - done),
    };
  }, [participants]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return participants.filter((p) => {
      if (filter === 'checked_in' && !isDone(p)) return false;
      if (filter === 'pending' && isDone(p)) return false;
      if (!q) return true;
      return (
        p.bib.toLowerCase().includes(q) ||
        p.nama.toLowerCase().includes(q) ||
        p.nip.toLowerCase().includes(q)
      );
    });
  }, [participants, query, filter]);

  const handleExportCsv = () => {
    const headers = ['BIB', 'Nama', 'NIP', 'Status Check-In', 'Waktu Check-In', 'Kontak Darurat', 'Catatan Medis'];
    const rows = filtered.map((p) =>
      [p.bib, p.nama, p.nip, p.statusCheckIn, p.waktuCheckIn, p.darurat, p.medis].map(escapeCsvCell).join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `peserta-funrun-2027-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="rounded-2xl border border-[#184235] bg-[#0A221B] overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-[#184235] flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Daftar Peserta</h2>
          <p className="text-xs text-[#9FC4B8] mt-0.5 tabular-nums">
            {filtered.length} ditampilkan dari {participants.length} peserta · Diperbarui otomatis dari Spreadsheet
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-[#7AA396] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari BIB, nama, atau NIP..."
              className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-[#1E4F40] bg-[#051612] text-sm text-white placeholder:text-[#5F8A7C] focus:border-amber-400 focus:outline-none transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="min-h-[42px] px-4 rounded-xl border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#E3EFEA] text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Unduh CSV
          </button>
        </div>
      </div>

      {/* Interactive segmented filter tabs */}
      <div className="px-5 sm:px-6 py-3 border-b border-[#14352B] flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'all', label: `Semua (${counts.all})` },
            { id: 'checked_in', label: `Sudah Check-In (${counts.checked_in})` },
            { id: 'pending', label: `Belum Hadir (${counts.pending})` },
          ] as Array<{ id: FilterMode; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
              filter === tab.id
                ? 'bg-[#174235] text-white'
                : 'text-[#9FC4B8] hover:text-white hover:bg-[#0E2E24]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {participants.length === 0 ? (
        <div className="px-6 py-14 text-center space-y-3">
          <p className="text-sm font-medium text-white">
            {status === 'auth_required'
              ? 'Belum dapat memuat peserta karena Apps Script meminta login Google'
              : status === 'syncing' || status === 'connecting'
                ? 'Memuat data peserta dari Google Apps Script...'
                : 'Belum ada data peserta'}
          </p>
          <p className="text-xs text-[#9FC4B8] max-w-md mx-auto leading-relaxed">
            {status === 'auth_required'
              ? 'Buka halaman Koneksi untuk melihat panduan membuka izin deployment ke "Anyone" agar peserta muncul otomatis.'
              : 'Pastikan tab Spreadsheet memiliki kolom BIB, Nama, NIP, Status Check-In, dan Waktu Check-In.'}
          </p>
          {status === 'auth_required' && (
            <button
              type="button"
              onClick={onOpenConnection}
              className="mt-2 min-h-[42px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#051612] text-xs font-semibold transition-colors cursor-pointer"
            >
              Buka Pengaturan Koneksi
            </button>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-12 text-center text-sm text-[#9FC4B8]">
          Tidak ada peserta yang cocok dengan pencarian &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#184235] text-xs font-medium text-[#9FC4B8]">
                <th className="py-3.5 px-5 sm:px-6 whitespace-nowrap">BIB</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Nama Peserta</th>
                <th className="py-3.5 px-4 whitespace-nowrap hidden md:table-cell">NIP</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-3.5 px-4 whitespace-nowrap hidden lg:table-cell">Waktu Check-In</th>
                <th className="py-3.5 px-5 sm:px-6 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#133329] text-sm">
              {filtered.map((p) => {
                const checked = isDone(p);
                const busy = checkingBib === p.bib;
                return (
                  <tr key={p.bib} className="hover:bg-[#0D2B22] transition-colors">
                    <td className="py-3.5 px-5 sm:px-6 font-mono font-semibold text-amber-300 tabular-nums whitespace-nowrap">
                      {p.bib}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-white">{p.nama}</div>
                      <div className="text-xs text-[#9FC4B8] md:hidden font-mono">{p.nip || '-'}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#B8D0C6] hidden md:table-cell whitespace-nowrap">
                      {p.nip || '-'}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={`text-xs font-medium ${checked ? 'text-emerald-300' : 'text-[#9FC4B8]'}`}>
                        {checked ? 'Sudah Check-In' : 'Belum Hadir'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#B8D0C6] tabular-nums hidden lg:table-cell whitespace-nowrap">
                      {p.waktuCheckIn || '-'}
                    </td>
                    <td className="py-3.5 px-5 sm:px-6 text-right whitespace-nowrap">
                      {checked ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Hadir
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onCheckIn(p.bib, 'list')}
                          disabled={busy}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#163F33] hover:bg-amber-400 hover:text-[#051612] text-[#F1F7F4] text-xs font-medium transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                          Check-In
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
