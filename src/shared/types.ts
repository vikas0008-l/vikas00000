export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type MethodChoice = HttpMethod | 'MIXED';
export type ResponseMode = 'json' | 'echo' | 'health';
export type SchemaTemplate = 'user' | 'order' | 'telemetry' | 'product' | 'health';

export interface PortRoute {
  id: string;
  port: number;
  slug: string;
  label: string;
  corsEnabled: boolean;
  active: boolean;
  responseMode: ResponseMode;
  customPayload: string;
  bridgeToken: string;
  createdAt: string;
  hits: number;
  lastHitAt: string | null;
  externalTunnelUrl?: string | null;
  publicUrl?: string;
  shortUrl?: string;
  permanentRedirectUrl?: string;
  apiBaseUrl?: string;
}

export interface GeneratedApi {
  id: string;
  port: number;
  method: HttpMethod;
  path: string;
  prefix: string;
  schema: SchemaTemplate;
  apiKey: string;
  active: boolean;
  createdAt: string;
  hits: number;
  lastHitAt: string | null;
  publicUrl?: string;
}

export interface BurstRecord {
  id: string;
  timestamp: string;
  port: number;
  count: number;
  elapsedMs: number;
  ratePerSec: number;
  method: MethodChoice;
  prefix: string;
  schema: SchemaTemplate;
}

export interface OverviewStats {
  baseUrl: string;
  totalPorts: number;
  activePorts: number;
  totalApisActive: number;
  totalApisCreatedLifetime: number;
  maxApiCapacity: number;
  totalRequestsServed: number;
  peakRatePerSec: number;
  lastBurstRatePerSec: number;
  memoryMb: number;
  uptimeSec: number;
  recentBursts: BurstRecord[];
  ports: PortRoute[];
}

export interface BatchGenerateRequest {
  port: number;
  count: number;
  method: MethodChoice;
  prefix: string;
  schema: SchemaTemplate;
}

export interface BatchGenerateResult {
  burst: BurstRecord;
  sample: GeneratedApi[];
  totalApisActive: number;
  totalApisCreatedLifetime: number;
  peakRatePerSec: number;
  memoryMb: number;
}

export interface ApisPageResponse {
  items: GeneratedApi[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  baseUrl: string;
}

export interface TunnelConfigs {
  port: number;
  publicUrl: string;
  bridgeToken: string;
  cloudflared: string;
  nginx: string;
  nodeBridge: string;
  viteProxy: string;
}

export interface BenchmarkResult {
  lookups: number;
  elapsedMs: number;
  routesPerSec: number;
  avgMicros: number;
  activePool: number;
}

export interface LiveTestResult {
  url: string;
  method: string;
  status: number;
  statusText: string;
  latencyMs: number;
  body: string;
  ok: boolean;
}
