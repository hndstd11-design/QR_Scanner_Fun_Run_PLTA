import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import type {
  CheckInLogEntry,
  CheckInResponse,
  CheckInSource,
  ConnectionDiagnostic,
  Participant,
  QueuedCheckIn,
  ServerStateSnapshot,
  SyncStatus,
} from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbydc4Mwl0EEKf7XLyQmFSNq4PvsnH8AsycaDUpQ2CzIS37uUWqRJ8gFQ8FAtkkpR6sM/exec';
const DEFAULT_SYNC_INTERVAL_MS = 4000;
const MIN_SYNC_INTERVAL_MS = 2000;
const MAX_SYNC_INTERVAL_MS = 60000;
const MAX_LOGS = 200;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'sync-state.json');

const ALLOWED_REDIRECT_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

interface PersistedState {
  appsScriptUrl?: string;
  syncIntervalMs?: number;
  queue?: QueuedCheckIn[];
  logs?: CheckInLogEntry[];
}

function validateAppsScriptUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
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

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'URL harus menggunakan HTTPS.' };
  }

  if (parsed.hostname !== 'script.google.com') {
    return { ok: false, error: 'Domain harus script.google.com (deployment Web App Google Apps Script).' };
  }

  if (!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(parsed.pathname)) {
    return {
      ok: false,
      error: 'URL harus berupa link deployment Web App berakhiran /exec (contoh: https://script.google.com/macros/s/.../exec).',
    };
  }

  parsed.search = '';
  parsed.hash = '';
  return { ok: true, url: parsed.toString() };
}

function sanitizeBib(raw: string): string {
  const text = String(raw || '').trim().toUpperCase();
  if (!text) return '';

  // Support QR payloads that contain URLs, JSON, or full ticket text with BIB numbers
  const matchPrimary = text.match(/\b(10\d{3,})\b/) || text.match(/\b(\d{4,})\b/);
  const candidate = matchPrimary?.[1]
    ? matchPrimary[1]
    : text.replace(/^['"`]+|[\s\u200B-\u200D\uFEFF]+/g, '');

  return candidate.replace(/[^A-Z0-9_-]/g, '').slice(0, 64);
}

function isCheckedIn(participant?: Participant): boolean {
  if (!participant) return false;
  return String(participant.statusCheckIn || '').toLowerCase().includes('sudah');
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

function parseJsonOrJsonp(rawText: string): Record<string, unknown> {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('Respons kosong dari Google Apps Script.');
  }
  if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    throw new Error('Server mengembalikan halaman HTML, bukan JSON. Periksa fungsi doGet() dan izin akses "Anyone".');
  }
  const jsonpMatch = trimmed.match(/^[a-zA-Z0-9_$.]+\(([\s\S]*)\)\s*;?$/);
  const jsonText = jsonpMatch?.[1] ? jsonpMatch[1] : trimmed;
  return JSON.parse(jsonText) as Record<string, unknown>;
}

interface SafeFetchResult {
  kind: 'json' | 'auth_required' | 'http_error' | 'network_error';
  httpStatus: number | null;
  redirectLocation: string | null;
  latencyMs: number;
  data?: Record<string, unknown>;
  errorMessage?: string;
}

async function fetchAppsScriptSafe(
  baseUrl: string,
  params: Record<string, string>,
  timeoutMs = 12000
): Promise<SafeFetchResult> {
  const startedAt = Date.now();
  const initialUrl = new URL(baseUrl);
  Object.entries(params).forEach(([k, v]) => initialUrl.searchParams.set(k, v));
  initialUrl.searchParams.set('_t', String(Date.now()));

  let currentUrl = initialUrl.toString();
  let lastRedirectLocation: string | null = null;
  let lastStatus: number | null = null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop < 4; hop++) {
      const parsed = new URL(currentUrl);
      if (parsed.protocol !== 'https:' || !ALLOWED_REDIRECT_HOSTS.has(parsed.hostname)) {
        if (parsed.hostname.includes('accounts.google.com')) {
          return {
            kind: 'auth_required',
            httpStatus: lastStatus ?? 302,
            redirectLocation: parsed.origin + parsed.pathname,
            latencyMs: Date.now() - startedAt,
            errorMessage: 'Google Apps Script meminta login Google. Ubah akses deployment menjadi "Anyone".',
          };
        }
        return {
          kind: 'http_error',
          httpStatus: lastStatus,
          redirectLocation: parsed.origin,
          latencyMs: Date.now() - startedAt,
          errorMessage: `Redirect menuju host tidak diizinkan: ${parsed.hostname}`,
        };
      }

      const resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          Accept: 'application/json, text/javascript, text/plain;q=0.9, */*;q=0.5',
        },
      });

      lastStatus = resp.status;

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) {
          return {
            kind: 'http_error',
            httpStatus: resp.status,
            redirectLocation: null,
            latencyMs: Date.now() - startedAt,
            errorMessage: `HTTP ${resp.status} tanpa header redirect.`,
          };
        }

        const nextUrl = new URL(loc, currentUrl);
        lastRedirectLocation = nextUrl.origin + nextUrl.pathname;

        if (nextUrl.hostname === 'accounts.google.com' || nextUrl.pathname.includes('ServiceLogin')) {
          return {
            kind: 'auth_required',
            httpStatus: resp.status,
            redirectLocation: lastRedirectLocation,
            latencyMs: Date.now() - startedAt,
            errorMessage:
              'Deployment Apps Script masih terkunci login Google (ServiceLogin). Ubah "Who has access" ke "Anyone" lalu Deploy ulang.',
          };
        }

        if (!ALLOWED_REDIRECT_HOSTS.has(nextUrl.hostname)) {
          return {
            kind: 'http_error',
            httpStatus: resp.status,
            redirectLocation: lastRedirectLocation,
            latencyMs: Date.now() - startedAt,
            errorMessage: `Redirect menuju ${nextUrl.hostname} tidak diizinkan.`,
          };
        }

        currentUrl = nextUrl.toString();
        continue;
      }

      const text = await resp.text();
      if (!resp.ok) {
        return {
          kind: 'http_error',
          httpStatus: resp.status,
          redirectLocation: lastRedirectLocation,
          latencyMs: Date.now() - startedAt,
          errorMessage: `HTTP ${resp.status} dari Google Apps Script.`,
        };
      }

      try {
        const parsedJson = parseJsonOrJsonp(text);
        return {
          kind: 'json',
          httpStatus: resp.status,
          redirectLocation: lastRedirectLocation,
          latencyMs: Date.now() - startedAt,
          data: parsedJson,
        };
      } catch (parseErr) {
        return {
          kind: 'http_error',
          httpStatus: resp.status,
          redirectLocation: lastRedirectLocation,
          latencyMs: Date.now() - startedAt,
          errorMessage: parseErr instanceof Error ? parseErr.message : 'Gagal membaca respons JSON.',
        };
      }
    }

    return {
      kind: 'http_error',
      httpStatus: lastStatus,
      redirectLocation: lastRedirectLocation,
      latencyMs: Date.now() - startedAt,
      errorMessage: 'Terlalu banyak redirect dari Google Apps Script.',
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      kind: 'network_error',
      httpStatus: lastStatus,
      redirectLocation: lastRedirectLocation,
      latencyMs: Date.now() - startedAt,
      errorMessage: isAbort
        ? `Koneksi timeout setelah ${Math.round(timeoutMs / 1000)} detik.`
        : err instanceof Error
          ? err.message
          : 'Gagal terhubung ke Google Apps Script.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function loadPersistedState(): PersistedState {
  try {
    if (!fs.existsSync(STATE_FILE)) return {};
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return JSON.parse(raw) as PersistedState;
  } catch {
    return {};
  }
}

const persisted = loadPersistedState();
const envUrl = process.env.APPS_SCRIPT_URL?.trim();
const initialRawUrl = envUrl || persisted.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL;
const validatedInit = validateAppsScriptUrl(initialRawUrl);

const envInterval = Number(process.env.SYNC_INTERVAL_MS);
const initialInterval = Number.isFinite(envInterval) && envInterval >= MIN_SYNC_INTERVAL_MS
  ? Math.min(envInterval, MAX_SYNC_INTERVAL_MS)
  : Number.isFinite(persisted.syncIntervalMs) && Number(persisted.syncIntervalMs) >= MIN_SYNC_INTERVAL_MS
    ? Math.min(Number(persisted.syncIntervalMs), MAX_SYNC_INTERVAL_MS)
    : DEFAULT_SYNC_INTERVAL_MS;

const state = {
  status: (validatedInit.ok ? 'connecting' : 'unconfigured') as SyncStatus,
  statusMessage: validatedInit.ok
    ? 'Menghubungkan otomatis ke Google Apps Script...'
    : 'URL Web App Google Apps Script belum diatur.',
  appsScriptUrl: validatedInit.ok ? validatedInit.url : '',
  syncIntervalMs: initialInterval,
  lastSyncedAt: null as string | null,
  participants: [] as Participant[],
  logs: Array.isArray(persisted.logs) ? persisted.logs.slice(0, MAX_LOGS) : ([] as CheckInLogEntry[]),
  queue: Array.isArray(persisted.queue) ? persisted.queue : ([] as QueuedCheckIn[]),
  diagnostic: {
    httpStatus: null,
    redirectLocation: null,
    latencyMs: null,
    checkedAt: null,
    errorCode: null,
    summary: validatedInit.ok ? 'Menunggu respons pertama...' : 'Belum dikonfigurasi',
  } as ConnectionDiagnostic,
};

function savePersistedState() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const payload: PersistedState = {
      appsScriptUrl: state.appsScriptUrl,
      syncIntervalMs: state.syncIntervalMs,
      queue: state.queue,
      logs: state.logs.slice(0, MAX_LOGS),
    };
    fs.writeFileSync(STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Read-only filesystem fallback: keep running in memory
  }
}

const sseClients = new Set<Response>();
let isSyncInFlight = false;
let isFlushingQueue = false;
let syncTimer: NodeJS.Timeout | null = null;
let consecutiveFailures = 0;

function getSnapshot(): ServerStateSnapshot {
  return {
    status: state.status,
    statusMessage: state.statusMessage,
    appsScriptUrl: state.appsScriptUrl,
    syncIntervalMs: state.syncIntervalMs,
    lastSyncedAt: state.lastSyncedAt,
    connectedClients: sseClients.size,
    participants: state.participants,
    logs: state.logs,
    queue: state.queue,
    diagnostic: state.diagnostic,
  };
}

function broadcast(event: string, data: unknown) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function pushLog(entry: Omit<CheckInLogEntry, 'id' | 'timestamp'>): CheckInLogEntry {
  const full: CheckInLogEntry = {
    ...entry,
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  };
  state.logs = [full, ...state.logs].slice(0, MAX_LOGS);
  savePersistedState();
  return full;
}

function scheduleNextSync(delayMs?: number) {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  const baseDelay = delayMs ?? (
    consecutiveFailures > 0
      ? Math.min(state.syncIntervalMs * Math.min(consecutiveFailures + 1, 4), 15000)
      : state.syncIntervalMs
  );
  syncTimer = setTimeout(() => {
    void runBackgroundSync();
  }, baseDelay);
}

async function flushQueueInternal() {
  if (isFlushingQueue || state.queue.length === 0 || state.status !== 'connected') {
    return;
  }
  isFlushingQueue = true;
  try {
    const pending = [...state.queue];
    let changed = false;

    for (const item of pending) {
      const res = await fetchAppsScriptSafe(state.appsScriptUrl, {
        action: 'checkin',
        bib: item.bib,
      });

      if (res.kind !== 'json') {
        item.attempts += 1;
        item.lastError = res.errorMessage;
        changed = true;
        if (res.kind === 'auth_required') {
          state.status = 'auth_required';
          state.statusMessage = res.errorMessage || 'Akses deployment perlu dibuka ke "Anyone".';
          broadcast('state', getSnapshot());
          break;
        }
        continue;
      }

      const payload = res.data || {};
      const ok = payload.success === true;
      state.queue = state.queue.filter((q) => q.id !== item.id);
      changed = true;

      if (ok && payload.participant && typeof payload.participant === 'object') {
        const participant = normalizeParticipant(payload.participant as Record<string, unknown>);
        if (participant) {
          upsertParticipant(participant);
          pushLog({
            bib: participant.bib,
            nama: participant.nama,
            nip: participant.nip,
            source: 'queue_retry',
            status: payload.alreadyCheckedIn ? 'already_checked_in' : 'success',
            message: payload.alreadyCheckedIn
              ? 'Antrean tersinkron (sudah check-in sebelumnya).'
              : 'Antrean offline berhasil dikirim ke Spreadsheet.',
            waktuCheckIn: participant.waktuCheckIn,
          });
        }
      } else {
        pushLog({
          bib: item.bib,
          nama: '-',
          nip: '-',
          source: 'queue_retry',
          status: 'error',
          message: String(payload.message || `BIB ${item.bib} gagal disinkronkan dari antrean.`),
        });
      }
    }

    if (changed) {
      savePersistedState();
      broadcast('state', getSnapshot());
    }
  } finally {
    isFlushingQueue = false;
  }
}

function upsertParticipant(participant: Participant) {
  const idx = state.participants.findIndex(
    (p) => p.bib.trim().toUpperCase() === participant.bib.trim().toUpperCase()
  );
  if (idx >= 0) {
    state.participants[idx] = participant;
  } else {
    state.participants = [participant, ...state.participants];
  }
}

async function runBackgroundSync(isManualTrigger = false): Promise<void> {
  if (isSyncInFlight) return;

  if (!state.appsScriptUrl) {
    state.status = 'unconfigured';
    state.statusMessage = 'URL Web App Google Apps Script belum diatur.';
    state.diagnostic = {
      httpStatus: null,
      redirectLocation: null,
      latencyMs: null,
      checkedAt: new Date().toISOString(),
      errorCode: 'UNCONFIGURED',
      summary: 'Masukkan URL deployment /exec pada halaman Koneksi.',
    };
    broadcast('state', getSnapshot());
    return;
  }

  isSyncInFlight = true;
  if (isManualTrigger || state.status === 'connecting') {
    state.status = 'syncing';
    broadcast('state', getSnapshot());
  }

  try {
    const res = await fetchAppsScriptSafe(state.appsScriptUrl, { action: 'getparticipants' });
    const checkedAt = new Date().toISOString();

    if (res.kind === 'json') {
      const payload = res.data || {};
      if (payload.success === false) {
        consecutiveFailures += 1;
        state.status = 'error';
        state.statusMessage = String(payload.message || 'Server Apps Script mengembalikan error.');
        state.diagnostic = {
          httpStatus: res.httpStatus,
          redirectLocation: res.redirectLocation,
          latencyMs: res.latencyMs,
          checkedAt,
          errorCode: 'GAS_APP_ERROR',
          summary: state.statusMessage,
        };
      } else {
        const rawList = Array.isArray(payload.participants)
          ? payload.participants
          : Array.isArray(payload.data)
            ? payload.data
            : [];

        const normalized = rawList
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
          .map(normalizeParticipant)
          .filter((p): p is Participant => p !== null);

        consecutiveFailures = 0;
        state.participants = normalized;
        state.status = 'connected';
        state.lastSyncedAt = checkedAt;
        state.statusMessage = `Terhubung otomatis · ${normalized.length} peserta tersinkron.`;
        state.diagnostic = {
          httpStatus: res.httpStatus,
          redirectLocation: res.redirectLocation,
          latencyMs: res.latencyMs,
          checkedAt,
          errorCode: null,
          summary: `HTTP ${res.httpStatus ?? 200} · JSON valid (${normalized.length} baris, ${res.latencyMs}ms)`,
        };
      }
    } else if (res.kind === 'auth_required') {
      consecutiveFailures += 1;
      state.status = 'auth_required';
      state.statusMessage =
        res.errorMessage ||
        'Akses Google Apps Script terkunci login Google (ServiceLogin). Ubah menjadi "Anyone".';
      state.diagnostic = {
        httpStatus: res.httpStatus,
        redirectLocation: res.redirectLocation,
        latencyMs: res.latencyMs,
        checkedAt,
        errorCode: 'AUTH_REQUIRED',
        summary: `HTTP ${res.httpStatus ?? 302} diarahkan ke ${res.redirectLocation || 'accounts.google.com/ServiceLogin'}.`,
      };
    } else {
      consecutiveFailures += 1;
      state.status = 'error';
      state.statusMessage = res.errorMessage || 'Gagal terhubung ke Google Apps Script.';
      state.diagnostic = {
        httpStatus: res.httpStatus,
        redirectLocation: res.redirectLocation,
        latencyMs: res.latencyMs,
        checkedAt,
        errorCode: res.kind.toUpperCase(),
        summary: state.statusMessage,
      };
    }

    broadcast('state', getSnapshot());

    if (state.status === 'connected' && state.queue.length > 0) {
      await flushQueueInternal();
    }
  } finally {
    isSyncInFlight = false;
    scheduleNextSync();
  }
}

async function start() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // SSE stream for instant multi-device real-time updates
  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    sseClients.add(res);
    res.write(`event: state\ndata: ${JSON.stringify(getSnapshot())}\n\n`);
    broadcast('presence', { connectedClients: sseClients.size });

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
      broadcast('presence', { connectedClients: sseClients.size });
    });
  });

  app.get('/api/state', (_req: Request, res: Response) => {
    res.json(getSnapshot());
  });

  app.post('/api/sync-now', async (_req: Request, res: Response) => {
    await runBackgroundSync(true);
    res.json(getSnapshot());
  });

  app.post('/api/queue/flush', async (_req: Request, res: Response) => {
    await flushQueueInternal();
    res.json(getSnapshot());
  });

  app.post('/api/config', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.appsScriptUrl === 'string' ? req.body.appsScriptUrl : state.appsScriptUrl;
    const rawInterval = Number(req.body?.syncIntervalMs);

    const validated = validateAppsScriptUrl(rawUrl);
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const nextInterval = Number.isFinite(rawInterval)
      ? Math.max(MIN_SYNC_INTERVAL_MS, Math.min(MAX_SYNC_INTERVAL_MS, Math.round(rawInterval)))
      : state.syncIntervalMs;

    const urlChanged = validated.url !== state.appsScriptUrl;
    state.appsScriptUrl = validated.url;
    state.syncIntervalMs = nextInterval;
    if (urlChanged) {
      state.participants = [];
      state.lastSyncedAt = null;
      consecutiveFailures = 0;
    }
    savePersistedState();

    await runBackgroundSync(true);
    res.json({ ok: true, state: getSnapshot() });
  });

  app.post('/api/checkin', async (req: Request, res: Response) => {
    const cleanBib = sanitizeBib(String(req.body?.bib || ''));
    const allowedSources: CheckInSource[] = ['camera', 'manual', 'list'];
    const rawSource = String(req.body?.source || 'manual') as CheckInSource;
    const source: CheckInSource = allowedSources.includes(rawSource) ? rawSource : 'manual';

    if (!cleanBib) {
      const response: CheckInResponse = {
        ok: false,
        status: 'error',
        bib: '',
        message: 'Nomor BIB tidak valid atau kosong.',
      };
      res.status(400).json(response);
      return;
    }

    if (!state.appsScriptUrl) {
      const response: CheckInResponse = {
        ok: false,
        status: 'error',
        bib: cleanBib,
        message: 'URL Web App Google Apps Script belum dikonfigurasi.',
      };
      res.status(400).json(response);
      return;
    }

    const remote = await fetchAppsScriptSafe(state.appsScriptUrl, {
      action: 'checkin',
      bib: cleanBib,
    });

    if (remote.kind === 'json') {
      const payload = remote.data || {};
      if (payload.success === true) {
        const rawParticipant = payload.participant && typeof payload.participant === 'object'
          ? normalizeParticipant(payload.participant as Record<string, unknown>)
          : state.participants.find((p) => p.bib.trim().toUpperCase() === cleanBib);

        const participant: Participant = rawParticipant || {
          bib: cleanBib,
          nama: '-',
          nip: '-',
          darurat: '-',
          medis: 'Tidak ada',
          statusCheckIn: 'Sudah Check-in',
          waktuCheckIn: new Date().toLocaleString('id-ID'),
        };

        const already = Boolean(payload.alreadyCheckedIn);
        upsertParticipant(participant);
        const logEntry = pushLog({
          bib: participant.bib,
          nama: participant.nama,
          nip: participant.nip,
          source,
          status: already ? 'already_checked_in' : 'success',
          message: already
            ? 'Peserta sudah check-in sebelumnya.'
            : 'Check-in tersimpan otomatis di Google Spreadsheet.',
          waktuCheckIn: participant.waktuCheckIn,
        });

        state.status = 'connected';
        state.lastSyncedAt = new Date().toISOString();
        broadcast('checkin', { entry: logEntry, participant, alreadyCheckedIn: already });
        broadcast('state', getSnapshot());

        const response: CheckInResponse = {
          ok: true,
          status: already ? 'already_checked_in' : 'success',
          bib: participant.bib,
          participant,
          alreadyCheckedIn: already,
          message: logEntry.message,
        };
        res.json(response);
        return;
      }

      // Check local cached list in case Apps Script returned false without explicit notFound
      const localMatch = state.participants.find((p) => p.bib.trim().toUpperCase() === cleanBib);
      if (localMatch && isCheckedIn(localMatch)) {
        const logEntry = pushLog({
          bib: localMatch.bib,
          nama: localMatch.nama,
          nip: localMatch.nip,
          source,
          status: 'already_checked_in',
          message: 'Peserta sudah check-in sebelumnya.',
          waktuCheckIn: localMatch.waktuCheckIn,
        });
        broadcast('state', getSnapshot());
        const response: CheckInResponse = {
          ok: true,
          status: 'already_checked_in',
          bib: localMatch.bib,
          participant: localMatch,
          alreadyCheckedIn: true,
          message: logEntry.message,
        };
        res.json(response);
        return;
      }

      const errorMsg = String(payload.message || `Nomor BIB ${cleanBib} tidak ditemukan di Spreadsheet.`);
      pushLog({
        bib: cleanBib,
        nama: localMatch?.nama || '-',
        nip: localMatch?.nip || '-',
        source,
        status: 'error',
        message: errorMsg,
      });
      broadcast('state', getSnapshot());

      const response: CheckInResponse = {
        ok: false,
        status: payload.notFound ? 'not_found' : 'error',
        bib: cleanBib,
        message: errorMsg,
      };
      res.status(payload.notFound ? 404 : 422).json(response);
      return;
    }

    // Remote unreachable or locked: queue idempotently so zero scans are lost
    const existing = state.queue.find((q) => q.bib === cleanBib);
    if (!existing) {
      state.queue.push({
        id: crypto.randomUUID(),
        bib: cleanBib,
        source,
        queuedAt: new Date().toISOString(),
        attempts: 1,
        lastError: remote.errorMessage,
      });
    } else {
      existing.attempts += 1;
      existing.lastError = remote.errorMessage;
    }

    if (remote.kind === 'auth_required') {
      state.status = 'auth_required';
      state.statusMessage = remote.errorMessage || 'Akses deployment perlu dibuka ke "Anyone".';
    } else {
      state.status = 'error';
      state.statusMessage = remote.errorMessage || 'Gagal mengirim ke Google Apps Script.';
    }

    const cached = state.participants.find((p) => p.bib.trim().toUpperCase() === cleanBib);
    const queuedMsg =
      remote.kind === 'auth_required'
        ? `BIB ${cleanBib} masuk antrean otomatis. Buka akses Apps Script ke "Anyone" agar langsung terkirim.`
        : `Koneksi terputus — BIB ${cleanBib} masuk antrean & akan otomatis dikirim ulang.`;

    const logEntry = pushLog({
      bib: cleanBib,
      nama: cached?.nama || '-',
      nip: cached?.nip || '-',
      source,
      status: 'queued',
      message: queuedMsg,
    });
    savePersistedState();
    broadcast('checkin', { entry: logEntry, queued: true });
    broadcast('state', getSnapshot());

    const response: CheckInResponse = {
      ok: false,
      status: 'queued',
      queued: true,
      bib: cleanBib,
      participant: cached,
      message: queuedMsg,
    };
    res.status(202).json(response);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fun Run 2027 Live Scanner server running on http://0.0.0.0:${PORT}`);
    void runBackgroundSync();
  });
}

void start();
