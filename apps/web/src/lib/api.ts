import type {
  AgentInspectorDto,
  AppearanceDescriptor,
  ChallengeSummaryDto,
  CharacterAssetDto,
  CostEstimate,
  CreateRunRequest,
  EventsPageDto,
  ImportReport,
  ParticipantDetail,
  ParticipantSummary,
  PersonaRecord,
  RunStatusDto,
  UsageSummary,
} from '@pixel/shared';
import type { WorldState } from '@pixel/sim-core';

/** Typed client for the Pixel Society API (docs/03-api-contract.md). The browser never talks to Claude. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(`${API_URL}/api${path}`, {
    method,
    credentials: 'include',
    headers: isForm || body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    cache: 'no-store',
    ...init,
  });
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } })?.error;
    throw new ApiFailure(res.status, err?.code ?? 'INTERNAL', err?.message ?? res.statusText, err?.details);
  }
  return data as T;
}

export interface RunRecordDto {
  id: string;
  name: string;
  mode: string;
  preset: string;
  simulationMode: string;
  executionMode: string;
  seed: number;
  status: string;
  winners: string[] | null;
  agents: Array<{ agentId: string; participantId: string; displayName: string; spriteKey: string }>;
  config: Record<string, unknown>;
  createdAt: string;
  live: boolean;
  statusDto?: RunStatusDto | null;
}

export interface AnalyticsDto {
  counts: Record<string, number>;
  graph: { nodes: Array<{ id: string; name: string; status: string }>; edges: Array<{ source: string; target: string; teams: number; proposals: number; accepted: number; rejected: number; messages: number }> };
  partnerships: Array<{ challengeNumber: number; members: [string, string]; repeat: boolean }>;
  repeatPartnershipRate: number;
  negotiationDurations: Array<{ challengeNumber: number; simMs: number | null }>;
  volunteers: Record<string, number>;
  conversationInitiations: Record<string, number>;
  results: WorldState['results'];
  eliminations: WorldState['eliminations'];
  winners: string[];
  history: WorldState['history'];
}

export const api = {
  health: () => request<{ ok: boolean; simulationMode: string; storage: string; composer: boolean }>('GET', '/health'),
  me: () => request<{ role: 'admin' | 'spectator' }>('GET', '/auth/me'),
  login: (password: string) => request<{ role: string }>('POST', '/auth/login', { password }),
  logout: () => request<{ role: string }>('POST', '/auth/logout'),

  rules: () => request<{ version: string; hash: string; markdown: string; notice: string }>('GET', '/rules'),
  challenges: () => request<ChallengeSummaryDto[]>('GET', '/challenges'),
  challenge: (n: number) => request<ChallengeSummaryDto & { brief: string; artifactFields: unknown[]; rubric: unknown; limits: Record<string, number>; objects: Array<{ id: string; name: string; description: string; actions: Array<{ name: string; description: string }> }> }>('GET', `/challenges/${n}`),

  participants: () => request<ParticipantSummary[]>('GET', '/participants'),
  participant: (id: string) => request<ParticipantDetail>('GET', `/participants/${id}`),
  importParticipants: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<ImportReport>('POST', '/participants/import', fd);
  },
  seedDemo: () => request<{ imported: number; activated: number; characters: number }>('POST', '/demo/seed'),
  patchParticipant: (id: string, body: { alias?: string; photoConsent?: boolean }) => request<ParticipantDetail>('PATCH', `/participants/${id}`, body),
  generatePersona: (id: string, mode?: 'mock' | 'live') => request<PersonaRecord>('POST', `/participants/${id}/persona/generate`, { mode }),
  generateAllPersonas: (mode?: 'mock' | 'live', batch?: boolean) => request<{ generated: number; failed: number }>('POST', '/personas/generate-all', { mode, batch }),
  correctPersona: (id: string, correction: Record<string, unknown>) => request<PersonaRecord>('PUT', `/participants/${id}/persona`, correction),
  approvePersona: (id: string) => request<PersonaRecord>('POST', `/participants/${id}/persona/approve`),
  activate: (id: string, active: boolean) => request<ParticipantDetail>('POST', `/participants/${id}/${active ? 'activate' : 'deactivate'}`),
  exportParticipant: (id: string) => request<Record<string, unknown>>('GET', `/participants/${id}/export`),
  eraseParticipant: (id: string) => request<{ erased: boolean }>('DELETE', `/participants/${id}?confirm=true`),

  uploadPhoto: (file: File, kind: 'group' | 'individual') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('kind', kind);
    return request<{ id: string; kind: string; width: number | null; height: number | null; url: string }>('POST', '/photos', fd);
  },
  assignCrop: (photoId: string, participantId: string, rect: { x: number; y: number; w: number; h: number }, png: Blob) => {
    const fd = new FormData();
    fd.append('participantId', participantId);
    fd.append('rect', JSON.stringify(rect));
    fd.append('file', png, 'crop.png');
    return request<{ id: string; suggestedAppearance: AppearanceDescriptor | null }>('POST', `/photos/${photoId}/crops`, fd);
  },
  previewAppearance: (id: string, d: AppearanceDescriptor) => request<CharacterAssetDto>('PUT', `/participants/${id}/appearance`, d),
  generateCharacter: (id: string, descriptor?: AppearanceDescriptor) => request<CharacterAssetDto>('POST', `/participants/${id}/character/generate`, { descriptor, activate: true }),

  runs: () => request<RunRecordDto[]>('GET', '/runs'),
  run: (id: string) => request<RunRecordDto>('GET', `/runs/${id}`),
  createRun: (body: CreateRunRequest & { allowFixture?: boolean }) => request<RunRecordDto>('POST', '/runs', body),
  control: (id: string, action: 'start' | 'pause' | 'resume' | 'stop' | 'step' | 'emergency-stop') => request<RunStatusDto>('POST', `/runs/${id}/${action}`),
  speed: (id: string, speed: number) => request<RunStatusDto>('POST', `/runs/${id}/speed`, { speed }),
  concurrency: (id: string, executionMode: 'parallel' | 'sequential' | 'hybrid', maxConcurrentInstances: number) => request<RunStatusDto>('POST', `/runs/${id}/concurrency`, { executionMode, maxConcurrentInstances }),
  announce: (id: string, challengeNumber?: number) => request<RunStatusDto>('POST', `/runs/${id}/challenges/announce`, { challengeNumber }),
  extendNegotiation: (id: string, extraRounds: number, extraUsd: number) => request<RunStatusDto>('POST', `/runs/${id}/negotiation/extend`, { extraRounds, extraUsd }),
  proceedUnresolved: (id: string) => request<RunStatusDto>('POST', `/runs/${id}/negotiation/proceed-unresolved`, { confirm: true }),
  approveBudget: (id: string, scope: string, newLimitUsd: number) => request<RunStatusDto>('POST', `/runs/${id}/budget/approve`, { scope, newLimitUsd }),
  resetMemory: (id: string) => request<{ ok: boolean }>('POST', `/runs/${id}/memory/reset`, {}),
  addCustomChallenge: (id: string, body: unknown) => request<ChallengeSummaryDto>('POST', `/runs/${id}/custom-challenges`, body),
  events: (id: string, fromSeq: number, limit = 2000) => request<EventsPageDto>('GET', `/runs/${id}/events?fromSeq=${fromSeq}&limit=${limit}`),
  inspector: (id: string, agentId: string) => request<AgentInspectorDto>('GET', `/runs/${id}/agents/${agentId}`),
  usage: (id: string) => request<UsageSummary>('GET', `/runs/${id}/usage`),
  analytics: (id: string) => request<AnalyticsDto>('GET', `/runs/${id}/analytics`),
  compare: (ids: string[]) => request<{ runs: Array<Record<string, unknown>>; note: string }>('GET', `/analytics/compare?runIds=${ids.join(',')}`),
  estimate: (preset: string, challenges?: number[], singleModel?: boolean) =>
    request<CostEstimate>('GET', `/estimate?preset=${preset}${challenges ? `&challenges=${challenges.join(',')}` : ''}${singleModel ? '&singleModel=true' : ''}`),
  models: () => request<{ models: Record<string, string>; defaultMode: string; presets: Record<string, Record<string, { tier: string; effort: string; maxTokens: number; enabled: boolean }>>; budgets: Record<string, number> }>('GET', '/settings/models'),
  verifyModels: () => request<Array<{ tier: string; model: string; ok: boolean; issues: string[] }>>('POST', '/settings/models/verify'),
  pricing: () => request<{ version: string; effectiveDate: string; source: string; models: Record<string, unknown> }>('GET', '/pricing'),
  auditLogs: (limit = 100) => request<Array<{ id: string; actor: string; action: string; target: string | null; details: Record<string, unknown>; createdAt: string }>>('GET', `/audit-logs?limit=${limit}`),
  exportRunUrl: (id: string) => `${API_URL}/api/runs/${id}/export`,
  usageCsvUrl: (id: string) => `${API_URL}/api/runs/${id}/usage/export.csv`,
  spriteUrl: (assetId: string) => `${API_URL}/api/characters/${assetId}/sprite.png`,
};
