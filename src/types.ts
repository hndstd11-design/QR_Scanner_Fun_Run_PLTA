export type SyncStatus =
  | 'connecting'
  | 'connected'
  | 'syncing'
  | 'auth_required'
  | 'error'
  | 'unconfigured';

export type CheckInSource = 'camera' | 'manual' | 'list' | 'queue_retry';

export interface Participant {
  bib: string;
  nama: string;
  nip: string;
  darurat: string;
  medis: string;
  statusCheckIn: string;
  waktuCheckIn: string;
  kategori?: string;
  ukuranJersey?: string;
}

export interface CheckInLogEntry {
  id: string;
  bib: string;
  nama: string;
  nip: string;
  source: CheckInSource;
  status: 'success' | 'already_checked_in' | 'queued' | 'error';
  message: string;
  timestamp: string;
  waktuCheckIn?: string;
}

export interface QueuedCheckIn {
  id: string;
  bib: string;
  source: CheckInSource;
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

export interface ConnectionDiagnostic {
  httpStatus: number | null;
  redirectLocation: string | null;
  latencyMs: number | null;
  checkedAt: string | null;
  errorCode: string | null;
  summary: string;
}

export interface ServerStateSnapshot {
  status: SyncStatus;
  statusMessage: string;
  appsScriptUrl: string;
  syncIntervalMs: number;
  lastSyncedAt: string | null;
  connectedClients: number;
  participants: Participant[];
  logs: CheckInLogEntry[];
  queue: QueuedCheckIn[];
  diagnostic: ConnectionDiagnostic;
}

export interface CheckInResponse {
  ok: boolean;
  status: 'success' | 'already_checked_in' | 'queued' | 'not_found' | 'error';
  message: string;
  participant?: Participant;
  alreadyCheckedIn?: boolean;
  queued?: boolean;
  bib: string;
}
