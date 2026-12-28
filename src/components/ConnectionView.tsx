import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, RefreshCw, Send } from 'lucide-react';
import type { ConnectionDiagnostic, QueuedCheckIn, SyncStatus } from '../types';
import { APPS_SCRIPT_CODE_GS } from '../constants/appsScriptTemplate';
import { formatClock } from '../utils/audio';

interface ConnectionViewProps {
  status: SyncStatus;
  statusMessage: string;
  appsScriptUrl: string;
  syncIntervalMs: number;
  lastSyncedAt: string | null;
  diagnostic: ConnectionDiagnostic;
  queue: QueuedCheckIn[];
  onSaveConfig: (url: string, intervalMs: number) => Promise<{ ok: boolean; error?: string }>;
  onSyncNow: () => Promise<void>;
  onFlushQueue: () => Promise<void>;
}

const INTERVAL_OPTIONS = [
  { label: '2 detik', value: 2000 },
  { label: '4 detik', value: 4000 },
  { label: '10 detik', value: 10000 },
  { label: '30 detik', value: 30000 },
];

export function ConnectionView({
  status,
  statusMessage,
  appsScriptUrl,
  syncIntervalMs,
  lastSyncedAt,
  diagnostic,
  queue,
  onSaveConfig,
  onSyncNow,
  onFlushQueue,
}: ConnectionViewProps) {
  const [urlInput, setUrlInput] = useState(appsScriptUrl);
  const [intervalInput, setIntervalInput] = useState(syncIntervalMs);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setUrlInput(appsScriptUrl);
  }, [appsScriptUrl]);

  useEffect(() => {
    setIntervalInput(syncIntervalMs);
  }, [syncIntervalMs]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const result = await onSaveConfig(urlInput, intervalInput);
    setSaving(false);
    if (result.ok) {
      setFeedback({ kind: 'ok', text: 'Pengaturan disimpan. Sinkronisasi otomatis langsung berjalan.' });
    } else {
      setFeedback({ kind: 'err', text: result.error || 'Gagal menyimpan pengaturan.' });
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    await onSyncNow();
    setChecking(false);
  };

  const handleFlush = async () => {
    setFlushing(true);
    await onFlushQueue();
    setFlushing(false);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE_GS);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setFeedback({ kind: 'err', text: 'Gagal menyalin kode. Blok kode secara manual lalu salin.' });
    }
  };

  const statusText =
    status === 'connected'
      ? 'Terhubung otomatis'
      : status === 'auth_required'
        ? 'Perlu akses "Anyone" di Apps Script'
        : status === 'syncing' || status === 'connecting'
          ? 'Menghubungkan...'
          : 'Koneksi terganggu';

  const statusTone =
    status === 'connected'
      ? 'text-emerald-300'
      : status === 'auth_required'
        ? 'text-amber-300'
        : status === 'error'
          ? 'text-rose-300'
          : 'text-[#E3EFEA]';

  const safeHref = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(appsScriptUrl)
    ? appsScriptUrl
    : undefined;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Form konfigurasi Apps Script */}
        <section className="lg:col-span-7 rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 flex flex-col gap-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">Koneksi Google Apps Script</h2>
            <p className="text-xs text-[#9FC4B8] mt-1 leading-relaxed">
              Server berjalan otomatis di latar belakang mengambil data peserta dan menyiarkannya ke semua perangkat tanpa perlu refresh manual.
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="webapp-url-input" className="block text-xs font-medium text-[#D6E4DE]">
                URL Deployment Web App (/exec)
              </label>
              <input
                id="webapp-url-input"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                required
                className="w-full min-h-[44px] rounded-xl border border-[#1E4F40] bg-[#051612] px-4 text-xs sm:text-sm font-mono text-white placeholder:text-[#5F8A7C] focus:border-amber-400 focus:outline-none transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#D6E4DE]">Interval sinkronisasi otomatis</label>
              <div className="flex flex-wrap gap-1.5">
                {INTERVAL_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setIntervalInput(opt.value)}
                    className={`min-h-[40px] px-4 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      intervalInput === opt.value
                        ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                        : 'border-[#1E4F40] bg-[#051612] text-[#B8D0C6] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {feedback && (
              <p
                className={`text-xs rounded-lg px-3.5 py-2.5 border ${
                  feedback.kind === 'ok'
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#051612] text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                Simpan &amp; Terapkan
              </button>
              <button
                type="button"
                onClick={handleCheck}
                disabled={checking}
                className="min-h-[44px] px-4 rounded-xl border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-[#E3EFEA] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                Uji Koneksi Sekarang
              </button>
              {safeHref && (
                <a
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 rounded-xl text-[#9FC4B8] hover:text-amber-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  Buka URL
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </form>
        </section>

        {/* Diagnostik live server */}
        <section className="lg:col-span-5 rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <h2 className="font-display text-xl font-semibold text-white">Diagnostik Langsung</h2>
            <dl className="divide-y divide-[#133329] text-xs sm:text-sm">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#9FC4B8]">Status</dt>
                <dd className={`font-semibold text-right ${statusTone}`}>{statusText}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#9FC4B8]">HTTP / Redirect</dt>
                <dd className="font-mono text-white tabular-nums text-right">
                  {diagnostic.httpStatus ?? '-'}
                  {diagnostic.latencyMs !== null ? ` · ${diagnostic.latencyMs} ms` : ''}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#9FC4B8]">Terakhir Dicek</dt>
                <dd className="font-mono text-[#E3EFEA] tabular-nums">{formatClock(diagnostic.checkedAt)}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#9FC4B8]">Sinkronisasi Sukses</dt>
                <dd className="font-mono text-[#E3EFEA] tabular-nums">{formatClock(lastSyncedAt)}</dd>
              </div>
            </dl>
            <p className="text-xs text-[#B8D0C6] leading-relaxed border-t border-[#184235] pt-3">
              {statusMessage}
            </p>
          </div>

          {queue.length > 0 && (
            <div className="border-t border-[#184235] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-amber-300 tabular-nums">
                  {queue.length} check-in menunggu koneksi pulih
                </p>
                <button
                  type="button"
                  onClick={handleFlush}
                  disabled={flushing || status !== 'connected'}
                  className="min-h-[36px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-[#1B3D32] disabled:text-[#7AA396] text-[#051612] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Send className="w-3 h-3" aria-hidden="true" />
                  Kirim Sekarang
                </button>
              </div>
              <div className="text-xs font-mono text-[#B8D0C6] break-words">
                BIB: {queue.map((q) => q.bib).join(', ')}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Panduan 3 langkah & Template Code.gs */}
      <section className="rounded-2xl border border-[#184235] bg-[#0A221B] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Agar Apps Script Terhubung Otomatis Tanpa Login
            </h2>
            <p className="text-xs text-[#9FC4B8] mt-0.5">
              1. Buka Google Apps Script &rarr; Deploy &rarr; Manage deployments &rarr; Edit &rarr; New version. &nbsp;2. Set &ldquo;Execute as: Me&rdquo; dan &ldquo;Who has access: Anyone&rdquo;. &nbsp;3. Aplikasi otomatis terhubung dalam hitungan detik.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="min-h-[40px] px-4 rounded-xl border border-[#1E4F40] bg-[#071A14] hover:bg-[#103329] text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
            {copied ? 'Code.gs Disalin' : 'Salin Code.gs'}
          </button>
        </div>

        <pre className="rounded-xl border border-[#14352B] bg-[#04110D] p-4 overflow-x-auto max-h-80 text-xs font-mono text-[#C8DDD4] leading-relaxed">
          <code>{APPS_SCRIPT_CODE_GS}</code>
        </pre>
      </section>
    </div>
  );
}
