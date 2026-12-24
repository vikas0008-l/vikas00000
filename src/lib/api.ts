import type {
  ApisPageResponse,
  BatchGenerateRequest,
  BatchGenerateResult,
  BenchmarkResult,
  LiveTestResult,
  OverviewStats,
  PortRoute,
  ResponseMode,
  TunnelConfigs,
} from '../shared/types';

async function handleJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `अनुरोध विफल रहा (${res.status})`);
  }
  return data;
}

export async function fetchOverview(): Promise<OverviewStats> {
  const res = await fetch('/api/overview');
  return handleJson<OverviewStats>(res);
}

export async function fetchPorts(q = '', status = 'all'): Promise<{ baseUrl: string; items: PortRoute[] }> {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (status !== 'all') params.set('status', status);
  const res = await fetch(`/api/ports?${params.toString()}`);
  return handleJson<{ baseUrl: string; items: PortRoute[] }>(res);
}

export async function createPortRoute(input: {
  port: number;
  slug: string;
  label: string;
  responseMode: ResponseMode;
  customPayload: string;
  corsEnabled: boolean;
  externalTunnelUrl?: string | null;
}): Promise<PortRoute> {
  const res = await fetch('/api/ports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleJson<PortRoute>(res);
}

export async function updatePortRoute(
  id: string,
  patch: Partial<
    Pick<PortRoute, 'active' | 'corsEnabled' | 'label' | 'responseMode' | 'customPayload' | 'externalTunnelUrl'>
  >,
): Promise<PortRoute> {
  const res = await fetch(`/api/ports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleJson<PortRoute>(res);
}

export async function deletePortRoute(id: string): Promise<void> {
  const res = await fetch(`/api/ports/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await handleJson<{ ok: boolean }>(res);
}

export async function fetchTunnelConfigs(id: string): Promise<TunnelConfigs> {
  const res = await fetch(`/api/ports/${encodeURIComponent(id)}/tunnel`);
  return handleJson<TunnelConfigs>(res);
}

export async function generateApiBatch(input: BatchGenerateRequest): Promise<BatchGenerateResult> {
  const res = await fetch('/api/generator/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleJson<BatchGenerateResult>(res);
}

export async function fetchApis(params: {
  page: number;
  limit: number;
  q?: string;
  port?: string;
  method?: string;
}): Promise<ApisPageResponse> {
  const sp = new URLSearchParams();
  sp.set('page', String(params.page));
  sp.set('limit', String(params.limit));
  if (params.q?.trim()) sp.set('q', params.q.trim());
  if (params.port?.trim()) sp.set('port', params.port.trim());
  if (params.method && params.method !== 'ALL') sp.set('method', params.method);
  const res = await fetch(`/api/apis?${sp.toString()}`);
  return handleJson<ApisPageResponse>(res);
}

export async function toggleApiStatus(id: string, active: boolean): Promise<void> {
  const res = await fetch(`/api/apis/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active }),
  });
  await handleJson<unknown>(res);
}

export async function deleteGeneratedApi(id: string): Promise<void> {
  const res = await fetch(`/api/apis/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await handleJson<unknown>(res);
}

export async function clearGeneratedApis(port?: number): Promise<{ ok: boolean; remaining: number }> {
  const res = await fetch('/api/apis/clear', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(port ? { port } : {}),
  });
  return handleJson<{ ok: boolean; remaining: number }>(res);
}

export async function runLookupBenchmark(lookups = 50_000): Promise<BenchmarkResult> {
  const res = await fetch('/api/benchmark', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lookups }),
  });
  return handleJson<BenchmarkResult>(res);
}

export async function testLiveEndpoint(url: string, method = 'GET', apiKey?: string): Promise<LiveTestResult> {
  const parsed = new URL(url, window.location.origin);
  const sameOriginPath = `${parsed.pathname}${parsed.search}`;
  const safeMethod = method.toUpperCase();
  const headers: Record<string, string> = {};
  if (apiKey) headers['x-api-key'] = apiKey;
  const hasBody = ['POST', 'PUT', 'PATCH'].includes(safeMethod);
  if (hasBody) headers['Content-Type'] = 'application/json';

  const started = performance.now();
  const res = await fetch(sameOriginPath, {
    method: safeMethod,
    headers,
    body: hasBody ? JSON.stringify({ test: true, source: 'PortSetu UI' }) : undefined,
  });
  const latencyMs = Number((performance.now() - started).toFixed(1));
  const text = await res.text();
  let formatted = text;
  try {
    formatted = JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    formatted = text;
  }

  return {
    url: `${window.location.origin}${sameOriginPath}`,
    method: safeMethod,
    status: res.status,
    statusText: res.statusText || (res.ok ? 'OK' : 'Error'),
    latencyMs,
    body: formatted,
    ok: res.ok,
  };
}
