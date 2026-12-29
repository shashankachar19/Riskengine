import type {
  AuditReportResponse,
  AuthRole,
  AuthTokenResponse,
  CitizenReportRequest,
  HealthResponse,
  HitlDecisionType,
  IncidentStateResponse,
  InjectBlockageRequest,
  RiskEngineEvent,
  SiteTopologyResponse,
  TriggerIncidentRequest,
} from '../types/protocol';

const DEFAULT_API_BASE_URL = 'http://localhost:8000';
const DEFAULT_WS_BASE_URL = 'ws://localhost:8000';
const DEFAULT_HEALTH_TIMEOUT_MS = 4000;
const DEFAULT_MUTATION_TIMEOUT_MS = 90000;

/** Optional dependency injection and base URL overrides for testing. */
export interface ApiClientOptions {
  apiBaseUrl?: string;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

/** Optional WebSocket overrides for testing. */
export interface SocketClientOptions {
  wsBaseUrl?: string;
  WebSocketCtor?: typeof WebSocket;
}

/** Event callbacks registered on an incident WebSocket stream. */
export interface IncidentSocketHandlers {
  onOpen?: () => void;
  onEvent: (event: RiskEngineEvent) => void;
  onError?: (error: Event | Error) => void;
  onClose?: (event: CloseEvent) => void;
}

/** Handle returned by `connectIncidentSocket` for sending events and teardown. */
export interface IncidentSocketHandle {
  sendEvent: (event: RiskEngineEvent) => void;
  close: () => void;
}

/** Normalized HTTP error returned by FastAPI REST endpoints. */
export class RiskEngineApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly payload: unknown;

  constructor(message: string, status: number, detail: string, payload: unknown = null) {
    super(message);
    this.name = 'RiskEngineApiError';
    this.status = status;
    this.detail = detail;
    this.payload = payload;
  }
}

function readEnvVar(key: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (proc?.env && Object.prototype.hasOwnProperty.call(proc.env, key)) {
    const nodeVal = proc.env[key];
    return typeof nodeVal === 'string' && nodeVal.trim() ? nodeVal.trim() : undefined;
  }
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  if (metaEnv && typeof metaEnv[key] === 'string' && metaEnv[key]?.trim()) {
    return metaEnv[key]!.trim();
  }
  return undefined;
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.replace(/\/+$/, '');
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

function shouldUseDevProxyForEnvUrl(envUrl: string): boolean {
  if (typeof window === 'undefined' || !window.location?.hostname) {
    return false;
  }
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
  if (!metaEnv?.DEV) {
    return false;
  }
  try {
    const target = new URL(envUrl);
    return (
      isLoopbackHost(target.hostname) &&
      !isLoopbackHost(window.location.hostname)
    );
  } catch {
    return false;
  }
}

/** Resolve HTTP API base URL from override, env var, browser same-origin relative path, or Node default. */
export function getApiBaseUrl(override?: string): string {
  if (override) {
    return normalizeBaseUrl(override);
  }
  const envUrl = readEnvVar('VITE_API_BASE_URL');
  if (envUrl) {
    if (shouldUseDevProxyForEnvUrl(envUrl)) {
      return '';
    }
    return normalizeBaseUrl(envUrl);
  }
  if (typeof window !== 'undefined') {
    return '';
  }
  return DEFAULT_API_BASE_URL;
}

/** Resolve WebSocket base URL from override, env var, browser window.location, or Node default. */
export function getWsBaseUrl(override?: string): string {
  if (override) {
    return normalizeBaseUrl(override);
  }
  const envUrl = readEnvVar('VITE_WS_BASE_URL');
  if (envUrl && !shouldUseDevProxyForEnvUrl(envUrl)) {
    return normalizeBaseUrl(envUrl);
  }
  if (typeof window !== 'undefined' && window.location?.host) {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProtocol}//${window.location.host}`;
  }
  return DEFAULT_WS_BASE_URL;
}

function extractErrorDetail(payload: unknown, fallbackStatus: number): string {
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.detail === 'string' && obj.detail.trim()) {
      return obj.detail;
    }
    if (Array.isArray(obj.detail) && obj.detail.length > 0) {
      const first = obj.detail[0];
      if (first && typeof first === 'object' && typeof (first as { msg?: unknown }).msg === 'string') {
        return (first as { msg: string }).msg;
      }
    }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message;
    }
  }
  return `Request failed with HTTP status ${fallbackStatus}`;
}

export async function apiRequest<T>(
  path: string,
  init: {
    method: 'GET' | 'POST';
    token?: string;
    body?: unknown;
  },
  options?: ApiClientOptions
): Promise<T> {
  const fetchFn = options?.fetchFn ?? globalThis.fetch;
  const url = `${getApiBaseUrl(options?.apiBaseUrl)}${path}`;
  const headers: Record<string, string> = {};

  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (init.token) {
    headers['Authorization'] = `Bearer ${init.token}`;
  }

  const controller = new AbortController();
  const callerSignal = options?.signal;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  let timerId: ReturnType<typeof setTimeout> | undefined;
  if (options?.timeoutMs && options.timeoutMs > 0) {
    timerId = setTimeout(() => controller.abort(), options.timeoutMs);
  }

  try {
    const response = await fetchFn(url, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });

    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const detail = extractErrorDetail(payload, response.status);
      throw new RiskEngineApiError(detail, response.status, detail, payload);
    }

    if (response.status === 204) {
      return null as T;
    }

    const rawText = await response.text();
    if (!rawText) {
      return null as T;
    }
    return JSON.parse(rawText) as T;
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

/** Query `GET /api/health` to verify backend availability and LLM mode. */
export async function checkHealth(
  signal?: AbortSignal,
  options?: Omit<ApiClientOptions, 'signal'>
): Promise<HealthResponse> {
  return apiRequest<HealthResponse>(
    '/api/health',
    { method: 'GET' },
    {
      ...options,
      signal,
      timeoutMs: options?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    }
  );
}

/** Request a signed demo JWT from `POST /api/auth/demo-token`. */
export async function fetchDemoToken(
  role: AuthRole,
  tenantId: string,
  username: string,
  options?: ApiClientOptions
): Promise<AuthTokenResponse> {
  return apiRequest<AuthTokenResponse>(
    '/api/auth/demo-token',
    {
      method: 'POST',
      body: {
        role,
        tenant_id: tenantId,
        username,
      },
    },
    options
  );
}

/** Create an operational incident via `POST /api/incidents`. */
export async function createIncident(
  token: string,
  siteId: string,
  options?: ApiClientOptions
): Promise<IncidentStateResponse> {
  return apiRequest<IncidentStateResponse>(
    '/api/incidents',
    {
      method: 'POST',
      token,
      body: { site_id: siteId },
    },
    options
  );
}

/** Start the 7-agent LangGraph workflow via `POST /api/incidents/{id}/trigger`. */
export async function triggerIncident(
  token: string,
  incidentId: string,
  payload: TriggerIncidentRequest = {},
  options?: ApiClientOptions
): Promise<IncidentStateResponse> {
  return apiRequest<IncidentStateResponse>(
    `/api/incidents/${encodeURIComponent(incidentId)}/trigger`,
    {
      method: 'POST',
      token,
      body: payload,
    },
    {
      ...options,
      timeoutMs: options?.timeoutMs ?? DEFAULT_MUTATION_TIMEOUT_MS,
    }
  );
}

/** Inject a clicked GeoJSON `[lng, lat]` blockage via `POST /api/incidents/{id}/inject-blockage`. */
export async function injectBlockage(
  token: string,
  incidentId: string,
  payload: InjectBlockageRequest,
  options?: ApiClientOptions
): Promise<IncidentStateResponse> {
  return apiRequest<IncidentStateResponse>(
    `/api/incidents/${encodeURIComponent(incidentId)}/inject-blockage`,
    {
      method: 'POST',
      token,
      body: payload,
    },
    {
      ...options,
      timeoutMs: options?.timeoutMs ?? DEFAULT_MUTATION_TIMEOUT_MS,
    }
  );
}

/** Submit `approve` or `reject_replan` at the HITL-409 checkpoint. */
export async function submitHitlDecision(
  token: string,
  incidentId: string,
  decision: HitlDecisionType,
  commanderNote = '',
  options?: ApiClientOptions
): Promise<IncidentStateResponse> {
  return apiRequest<IncidentStateResponse>(
    `/api/incidents/${encodeURIComponent(incidentId)}/hitl`,
    {
      method: 'POST',
      token,
      body: {
        decision,
        commander_note: commanderNote,
      },
    },
    {
      ...options,
      timeoutMs: options?.timeoutMs ?? DEFAULT_MUTATION_TIMEOUT_MS,
    }
  );
}

/** Persist citizen/operator field obstruction report and trigger CitizenIntel evaluation. */
export async function submitCitizenReport(
  token: string,
  incidentId: string,
  payload: CitizenReportRequest,
  options?: ApiClientOptions
): Promise<IncidentStateResponse> {
  return apiRequest<IncidentStateResponse>(
    `/api/incidents/${encodeURIComponent(incidentId)}/citizen-reports`,
    {
      method: 'POST',
      token,
      body: payload,
    },
    {
      ...options,
      timeoutMs: options?.timeoutMs ?? DEFAULT_MUTATION_TIMEOUT_MS,
    }
  );
}

/** Fetch database-backed telemetry, tool traces, and HITL audit trail. */
export async function fetchAuditReport(
  token: string,
  incidentId: string,
  options?: ApiClientOptions
): Promise<AuditReportResponse> {
  return apiRequest<AuditReportResponse>(
    `/api/incidents/${encodeURIComponent(incidentId)}/audit`,
    {
      method: 'GET',
      token,
    },
    options
  );
}

/** Fetch deduplicated .graphml road network nodes and edges for 2D/3D site rendering. */
export async function fetchSiteTopology(
  siteId: string,
  options?: ApiClientOptions
): Promise<SiteTopologyResponse> {
  return apiRequest<SiteTopologyResponse>(
    `/api/sites/${encodeURIComponent(siteId)}/topology`,
    {
      method: 'GET',
    },
    options
  );
}

function isProtocolEvent(value: unknown): value is RiskEngineEvent {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.type === 'string' &&
    typeof candidate.event_id === 'string' &&
    typeof candidate.incident_id === 'string'
  );
}

/**
 * Connect to `WS /ws/incidents/{id}?token=<jwt>` with deterministic teardown.
 */
export function connectIncidentSocket(
  incidentId: string,
  token: string,
  handlers: IncidentSocketHandlers,
  options?: SocketClientOptions
): IncidentSocketHandle {
  const Ctor = options?.WebSocketCtor ?? globalThis.WebSocket;
  const wsUrl = `${getWsBaseUrl(options?.wsBaseUrl)}/ws/incidents/${encodeURIComponent(
    incidentId
  )}?token=${encodeURIComponent(token)}`;
  const socket = new Ctor(wsUrl);
  const wsConnecting = Ctor.CONNECTING ?? 0;
  const wsOpen = Ctor.OPEN ?? 1;
  let closed = false;

  socket.onopen = () => {
    if (closed) {
      return;
    }
    handlers.onOpen?.();
  };

  socket.onmessage = (message: MessageEvent) => {
    if (closed) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(String(message.data));
      if (!isProtocolEvent(parsed)) {
        handlers.onError?.(new Error('Invalid protocol event frame received.'));
        return;
      }
      handlers.onEvent(parsed);
    } catch (err) {
      handlers.onError?.(
        err instanceof Error ? err : new Error('Failed to parse WebSocket JSON frame.')
      );
    }
  };

  socket.onerror = (event: Event) => {
    if (closed) {
      return;
    }
    handlers.onError?.(event);
  };

  socket.onclose = (event: CloseEvent) => {
    if (closed) {
      return;
    }
    closed = true;
    handlers.onClose?.(event);
  };

  return {
    sendEvent: (event: RiskEngineEvent) => {
      if (closed || socket.readyState !== wsOpen) {
        return;
      }
      socket.send(JSON.stringify(event));
    },
    close: () => {
      if (closed) {
        return;
      }
      closed = true;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (socket.readyState === wsConnecting || socket.readyState === wsOpen) {
        socket.close(1000, 'Client disconnect');
      }
    },
  };
}
