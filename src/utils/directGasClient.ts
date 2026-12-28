import type {
  CheckInLogEntry,
  CheckInResponse,
  CheckInSource,
  ConnectionDiagnostic,
  Participant,
  QueuedCheckIn,
  ServerStateSnapshot,
  SyncStatus,
} from '../types';

const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbydc4Mwl0EEKf7XLyQmFSNq4PvsnH8AsycaDUpQ2CzIS37uUWqRJ8gFQ8FAtkkpR6sM/exec';
const STORAGE_KEY_URL = 'funrun2027_webapp_url';
const STORAGE_KEY_INTERVAL = 'funrun2027_sync_interval_ms';
const STORAGE_KEY_QUEUE = 'funrun2027_offline_queue';
const STORAGE_KEY_LOGS = 'funrun2027_checkin_logs';
const MAX_LOGS = 200;

export function isStaticHostMode(): boolean {
  const host = window.location.hostname.toLowerCase();
  return host.endsWith('.github.io') || host.endsWith('.netlify.app') || host.endsWith('.pages.dev');
}

export function validateClientAppsScriptUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const cleaned = String(rawUrl || '')
    .replace(/[\s\u200B-\u200D\uFEFF]+/g, '')
    .trim();
  if (!cleaned) {
    return { ok: false, error: 'URL Web App Google Apps Script tidak boleh kosong.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, error: 'Format URL tidak valid.' };
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com') {
    return { ok: false, error: 'URL harus HTTPS dengan domain script.google.com.' };
  }
  if (!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(parsed.pathname)) {
    return { ok: false, error: 'URL harus berupa link deployment Web App berakhiran /exec.' };
  }
  parsed.search = '';
  parsed.hash = '';
  return { ok: true, url: parsed.toString() };
}

function sanitizeBib(raw: string): string {
  const text = String(raw || '').trim().toUpperCase();
  if (!text) return '';
  const match = text.match(/\b(10\d{3,})\b/) || text.match(/\b(\d{4,})\b/);
  const candidate = match?.[1]
    ? match[1]
    : text.replace(/^['"`]+|[\s\u200B-\u200D\uFEFF]+/g, '');
  return candidate.replace(/[^A-Z0-9_-]/g, '').slice(0, 64);
}

function normalizeParticipant(raw: Record<string, unknown>): Participant | null {
  const bib = String(raw.bib ?? raw.BIB ?? raw.noBib ?? '').trim();
  if (!bib) return null;
  return {
    bib,
    nama: String(raw.nama ?? raw.Nama ?? raw.name ?? '-').trim() || '-',
    nip: String(raw.nip ?? raw.NIP ?? raw.idPegawai ?? '-').trim() || '-',
    darurat: String(raw.darurat ?? raw.Darurat ?? raw.kontakDarurat ?? '-').trim() || '-',
    medis: String(raw.medis ?? raw.Medis ?? raw.catatanMedis ?? 'Tidak ada').trim() || 'Tidak ada',
    statusCheckIn: String(raw.statusCheckIn ?? raw.status ?? 'Belum Check-in').trim() || 'Belum Check-in',
    waktuCheckIn: String(raw.waktuCheckIn ?? raw.waktu ?? '').trim(),
    kategori: raw.kategori ? String(raw.kategori).trim() : undefined,
    ukuranJersey: raw.ukuranJersey ? String(raw.ukuranJersey).trim() : undefined,
  };
}

function requestGasJsonpOnly(
  baseUrl: string,
  params: Record<string, string>,
  timeoutMs = 15000
): Promise<Record<string, unknown>> {
  const url = new URL(baseUrl);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set('_t', String(Date.now()));

  return new Promise((resolve, reject) => {
    const cbName = `funrunStaticCb_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      script.parentNode?.removeChild(script);
      try {
        delete (window as unknown as Record<string, unknown>)[cbName];
      } catch {
        (window as unknown as Record<string, unknown>)[cbName] = undefined;
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Timeout menghubungi Apps Script. Pastikan deployment diatur ke "Anyone".'));
    }, timeoutMs);

    (window as unknown as Record<string, unknown>)[cbName] = (payload: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('AUTH_REQUIRED'));
    };

    url.searchParams.set('callback', cbName);
    script.src = url.toString();
    document.body.appendChild(script);
  });
}

function requestGasJsonOrJsonp(
  baseUrl: string,
  params: Record<string, string>,
  timeoutMs = 12000
): Promise<Record<string, unknown>> {
  const url = new URL(baseUrl);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set('_t', String(Date.now()));

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (ok: boolean, val: unknown) => {
      if (settled) return;
      settled = true;
      if (ok) resolve(val as Record<string, unknown>);
      else reject(val);
    };

    // 1. Standard CORS fetch first (read-only operations only)
    const controller = new AbortController();
    const fetchTimer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 8000));
    fetch(url.toString(), { method: 'GET', cache: 'no-store', credentials: 'omit', signal: controller.signal })
      .then(async (resp) => {
        clearTimeout(fetchTimer);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const text = (await resp.text()).trim();
        if (text.startsWith('<')) throw new Error('AUTH_OR_HTML');
        const jsonpMatch = text.match(/^[a-zA-Z0-9_$.]+\(([\s\S]*)\)\s*;?$/);
        const parsed = JSON.parse(jsonpMatch?.[1] || text) as Record<string, unknown>;
        finish(true, parsed);
      })
      .catch(() => {
        clearTimeout(fetchTimer);
        // 2. Fallback to JSONP <script> for Apps Script cross-origin redirects
        requestGasJsonpOnly(baseUrl, params, timeoutMs).then(
          (data) => finish(true, data),
          (err) => finish(false, err)
        );
      });
  });
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export class DirectGasSyncClient {
  private appsScriptUrl: string;
  private syncIntervalMs: number;
  private status: SyncStatus = 'connecting';
  private statusMessage = 'Menghubungkan langsung ke Google Apps Script...';
  private lastSyncedAt: string | null = null;
  private participants: Participant[] = [];
  private logs: CheckInLogEntry[];
  private queue: QueuedCheckIn[];
  private diagnostic: ConnectionDiagnostic = {
    httpStatus: null,
    redirectLocation: null,
    latencyMs: null,
    checkedAt: null,
    errorCode: null,
    summary: 'Menunggu respons...',
  };
  private timer: number | null = null;
  private inFlight = false;
  private listeners = new Set<(snapshot: ServerStateSnapshot) => void>();

  constructor() {
    const savedUrl = localStorage.getItem(STORAGE_KEY_URL) || DEFAULT_APPS_SCRIPT_URL;
    const valid = validateClientAppsScriptUrl(savedUrl);
    this.appsScriptUrl = valid.ok ? valid.url : DEFAULT_APPS_SCRIPT_URL;
    const savedInterval = Number(localStorage.getItem(STORAGE_KEY_INTERVAL));
    this.syncIntervalMs = Number.isFinite(savedInterval) && savedInterval >= 2000 ? savedInterval : 4000;
    this.queue = readJsonStorage<QueuedCheckIn[]>(STORAGE_KEY_QUEUE, []);
    this.logs = readJsonStorage<CheckInLogEntry[]>(STORAGE_KEY_LOGS, []);
  }

  getSnapshot(): ServerStateSnapshot {
    return {
      status: this.status,
      statusMessage: this.statusMessage,
      appsScriptUrl: this.appsScriptUrl,
      syncIntervalMs: this.syncIntervalMs,
      lastSyncedAt: this.lastSyncedAt,
      connectedClients: 1,
      participants: this.participants,
      logs: this.logs,
      queue: this.queue,
      diagnostic: this.diagnostic,
    };
  }

  subscribe(listener: (snapshot: ServerStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    if (this.timer === null) {
      void this.syncNow();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.timer !== null) {
        window.clearTimeout(this.timer);
        this.timer = null;
      }
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private persist() {
    try {
      localStorage.setItem(STORAGE_KEY_URL, this.appsScriptUrl);
      localStorage.setItem(STORAGE_KEY_INTERVAL, String(this.syncIntervalMs));
      localStorage.setItem(STORAGE_KEY_QUEUE, JSON.stringify(this.queue));
      localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(this.logs.slice(0, MAX_LOGS)));
    } catch {
      // Ignore storage quota issues
    }
  }

  private scheduleNext() {
    if (this.timer !== null) window.clearTimeout(this.timer);
    if (this.listeners.size === 0) return;
    const delay = this.status === 'connected' ? this.syncIntervalMs : Math.max(this.syncIntervalMs, 8000);
    this.timer = window.setTimeout(() => void this.syncNow(), delay);
  }

  async syncNow(): Promise<ServerStateSnapshot> {
    if (this.inFlight) return this.getSnapshot();
    this.inFlight = true;
    const started = Date.now();
    try {
      const payload = await requestGasJsonOrJsonp(this.appsScriptUrl, { action: 'getparticipants' });
      const latencyMs = Date.now() - started;
      const checkedAt = new Date().toISOString();

      if (payload.success === false) {
        this.status = 'error';
        this.statusMessage = String(payload.message || 'Apps Script mengembalikan error.');
        this.diagnostic = {
          httpStatus: 200,
          redirectLocation: null,
          latencyMs,
          checkedAt,
          errorCode: 'GAS_ERROR',
          summary: this.statusMessage,
        };
      } else {
        const rawList = Array.isArray(payload.participants)
          ? payload.participants
          : Array.isArray(payload.data)
            ? payload.data
            : [];
        this.participants = rawList
          .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
          .map(normalizeParticipant)
          .filter((p): p is Participant => p !== null);
        this.status = 'connected';
        this.lastSyncedAt = checkedAt;
        this.statusMessage = `Terhubung langsung · ${this.participants.length} peserta tersinkron.`;
        this.diagnostic = {
          httpStatus: 200,
          redirectLocation: null,
          latencyMs,
          checkedAt,
          errorCode: null,
          summary: `JSON valid (${this.participants.length} baris, ${latencyMs}ms)`,
        };
      }
      this.emit();
      if (this.status === 'connected' && this.queue.length > 0) {
        await this.flushQueue();
      }
    } catch (err) {
      const isAuth = err instanceof Error && err.message === 'AUTH_REQUIRED';
      this.status = isAuth ? 'auth_required' : 'error';
      this.statusMessage = isAuth
        ? 'Akses deployment Google Apps Script masih terkunci login Google. Ubah "Who has access" menjadi "Anyone".'
        : err instanceof Error
          ? err.message
          : 'Gagal terhubung ke Google Apps Script.';
      this.diagnostic = {
        httpStatus: isAuth ? 302 : null,
        redirectLocation: isAuth ? 'https://accounts.google.com/ServiceLogin' : null,
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString(),
        errorCode: isAuth ? 'AUTH_REQUIRED' : 'NETWORK_ERROR',
        summary: this.statusMessage,
      };
      this.emit();
    } finally {
      this.inFlight = false;
      this.scheduleNext();
    }
    return this.getSnapshot();
  }

  async updateConfig(rawUrl: string, intervalMs: number): Promise<{ ok: boolean; error?: string; state?: ServerStateSnapshot }> {
    const valid = validateClientAppsScriptUrl(rawUrl);
    if (!valid.ok) return { ok: false, error: valid.error };
    if (valid.url !== this.appsScriptUrl) {
      this.participants = [];
      this.lastSyncedAt = null;
    }
    this.appsScriptUrl = valid.url;
    this.syncIntervalMs = Math.max(2000, Math.min(60000, Math.round(intervalMs || 4000)));
    this.persist();
    const snap = await this.syncNow();
    return { ok: true, state: snap };
  }

  private pushLog(entry: Omit<CheckInLogEntry, 'id' | 'timestamp'>): CheckInLogEntry {
    const full: CheckInLogEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
    };
    this.logs = [full, ...this.logs].slice(0, MAX_LOGS);
    this.persist();
    return full;
  }

  async submitCheckIn(rawBib: string, source: CheckInSource): Promise<CheckInResponse> {
    const cleanBib = sanitizeBib(rawBib);
    if (!cleanBib) {
      return { ok: false, status: 'error', bib: '', message: 'Nomor BIB tidak valid atau kosong.' };
    }

    try {
      // Single JSONP call for mutations so Apps Script never executes check-in twice
      const payload = await requestGasJsonpOnly(this.appsScriptUrl, { action: 'checkin', bib: cleanBib });
      if (payload.success === true) {
        const p =
          payload.participant && typeof payload.participant === 'object'
            ? normalizeParticipant(payload.participant as Record<string, unknown>)
            : null;
        const participant: Participant = p || {
          bib: cleanBib,
          nama: '-',
          nip: '-',
          darurat: '-',
          medis: 'Tidak ada',
          statusCheckIn: 'Sudah Check-in',
          waktuCheckIn: new Date().toLocaleString('id-ID'),
        };
        const already = Boolean(payload.alreadyCheckedIn);
        const idx = this.participants.findIndex((x) => x.bib.toUpperCase() === participant.bib.toUpperCase());
        if (idx >= 0) this.participants[idx] = participant;
        else this.participants = [participant, ...this.participants];

        const log = this.pushLog({
          bib: participant.bib,
          nama: participant.nama,
          nip: participant.nip,
          source,
          status: already ? 'already_checked_in' : 'success',
          message: already ? 'Peserta sudah check-in sebelumnya.' : 'Check-in tersimpan di Google Spreadsheet.',
          waktuCheckIn: participant.waktuCheckIn,
        });
        this.emit();
        return {
          ok: true,
          status: already ? 'already_checked_in' : 'success',
          bib: participant.bib,
          participant,
          alreadyCheckedIn: already,
          message: log.message,
        };
      }

      const msg = String(payload.message || `Nomor BIB ${cleanBib} tidak ditemukan di Spreadsheet.`);
      this.pushLog({ bib: cleanBib, nama: '-', nip: '-', source, status: 'error', message: msg });
      this.emit();
      return { ok: false, status: payload.notFound ? 'not_found' : 'error', bib: cleanBib, message: msg };
    } catch (err) {
      if (!this.queue.some((q) => q.bib === cleanBib)) {
        this.queue.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          bib: cleanBib,
          source,
          queuedAt: new Date().toISOString(),
          attempts: 1,
          lastError: err instanceof Error ? err.message : 'Offline',
        });
      }
      const msg = `BIB ${cleanBib} masuk antrean otomatis dan akan dikirim ulang saat Apps Script terhubung.`;
      this.pushLog({ bib: cleanBib, nama: '-', nip: '-', source, status: 'queued', message: msg });
      this.persist();
      this.emit();
      return { ok: false, status: 'queued', queued: true, bib: cleanBib, message: msg };
    }
  }

  async flushQueue(): Promise<ServerStateSnapshot> {
    if (this.queue.length === 0 || this.status !== 'connected') return this.getSnapshot();
    const pending = [...this.queue];
    for (const item of pending) {
      try {
        const payload = await requestGasJsonpOnly(this.appsScriptUrl, { action: 'checkin', bib: item.bib });
        this.queue = this.queue.filter((q) => q.id !== item.id);
        if (payload.success === true && payload.participant && typeof payload.participant === 'object') {
          const p = normalizeParticipant(payload.participant as Record<string, unknown>);
          if (p) {
            const idx = this.participants.findIndex((x) => x.bib.toUpperCase() === p.bib.toUpperCase());
            if (idx >= 0) this.participants[idx] = p;
            else this.participants = [p, ...this.participants];
            this.pushLog({
              bib: p.bib,
              nama: p.nama,
              nip: p.nip,
              source: 'queue_retry',
              status: payload.alreadyCheckedIn ? 'already_checked_in' : 'success',
              message: 'Antrean otomatis berhasil dikirim ke Spreadsheet.',
              waktuCheckIn: p.waktuCheckIn,
            });
          }
        }
      } catch {
        break;
      }
    }
    this.persist();
    this.emit();
    return this.getSnapshot();
  }
}
