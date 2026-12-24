import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type {
  BurstRecord,
  GeneratedApi,
  HttpMethod,
  MethodChoice,
  PortRoute,
  ResponseMode,
  SchemaTemplate,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_APIS_IN_MEMORY = 250_000;
const MAX_BATCH_SIZE = 50_000;
const MAX_PERSISTED_APIS = 5_000;
const MAX_BURST_HISTORY = 40;

const ALLOWED_METHODS: readonly HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const ALLOWED_METHOD_CHOICES: readonly MethodChoice[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'MIXED'];
const ALLOWED_RESPONSE_MODES: readonly ResponseMode[] = ['json', 'echo', 'health'];
const ALLOWED_SCHEMAS: readonly SchemaTemplate[] = ['user', 'order', 'telemetry', 'product', 'health'];
const SLUG_REGEX = /^[a-zA-Z0-9_-]{1,48}$/;
const PREFIX_REGEX = /^\/?[a-zA-Z0-9/_-]{1,48}$/;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.resolve(DATA_DIR, 'registry.json');

if (!DATA_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid registry storage path configuration.');
}

interface PersistedState {
  ports: PortRoute[];
  apis: GeneratedApi[];
  bursts: BurstRecord[];
  totalApisCreatedLifetime: number;
  totalRequestsServed: number;
  peakRatePerSec: number;
}

const portsById = new Map<string, PortRoute>();
const portByNumberAndSlug = new Map<string, string>();
const defaultPortIdByNumber = new Map<number, string>();

const apisMap = new Map<string, GeneratedApi>();
const apiOrder: string[] = [];
let bursts: BurstRecord[] = [];
let totalApisCreatedLifetime = 0;
let totalRequestsServed = 0;
let peakRatePerSec = 0;
const serverStartTime = Date.now();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

function getBaseUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/+$/, '');
  }
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : req.protocol;
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function validatePublicTunnelUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'टनल URL मान्य टेक्स्ट होना चाहिए।' };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 512) {
    return { ok: false, error: 'टनल URL बहुत लंबा है।' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'कृपया पूरा http:// या https:// URL दर्ज करें।' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'केवल http:// या https:// टनल URL की अनुमति है।' };
  }
  const host = parsed.hostname.toLowerCase();
  const isBlockedPrivate =
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (isBlockedPrivate) {
    return { ok: false, error: 'लोकल या प्राइवेट IP की जगह पब्लिक टनल URL (जैसे trycloudflare.com) डालें।' };
  }
  return { ok: true, value: parsed.toString() };
}

function decoratePort(route: PortRoute, baseUrl: string): PortRoute {
  return {
    id: route.id,
    port: route.port,
    slug: route.slug,
    label: route.label,
    corsEnabled: route.corsEnabled,
    active: route.active,
    responseMode: route.responseMode,
    customPayload: route.customPayload,
    bridgeToken: route.bridgeToken,
    createdAt: route.createdAt,
    hits: route.hits,
    lastHitAt: route.lastHitAt,
    externalTunnelUrl: route.externalTunnelUrl ?? null,
    publicUrl: `${baseUrl}/p/${route.port}/${route.slug}`,
    shortUrl: `${baseUrl}/port/${route.port}`,
    permanentRedirectUrl: `${baseUrl}/go/${route.port}/${route.slug}`,
    apiBaseUrl: `${baseUrl}/api/v1/p/${route.port}`,
  };
}

function decorateApi(api: GeneratedApi, baseUrl: string): GeneratedApi {
  return {
    id: api.id,
    port: api.port,
    method: api.method,
    path: api.path,
    prefix: api.prefix,
    schema: api.schema,
    apiKey: api.apiKey,
    active: api.active,
    createdAt: api.createdAt,
    hits: api.hits,
    lastHitAt: api.lastHitAt,
    publicUrl: `${baseUrl}/live/${api.id}`,
  };
}

function indexPortRoute(route: PortRoute): void {
  portsById.set(route.id, route);
  portByNumberAndSlug.set(`${route.port}:${route.slug.toLowerCase()}`, route.id);
  if (!defaultPortIdByNumber.has(route.port)) {
    defaultPortIdByNumber.set(route.port, route.id);
  }
}

function unindexPortRoute(route: PortRoute): void {
  portsById.delete(route.id);
  portByNumberAndSlug.delete(`${route.port}:${route.slug.toLowerCase()}`);
  if (defaultPortIdByNumber.get(route.port) === route.id) {
    defaultPortIdByNumber.delete(route.port);
    for (const candidate of portsById.values()) {
      if (candidate.port === route.port) {
        defaultPortIdByNumber.set(route.port, candidate.id);
        break;
      }
    }
  }
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const latestApiIds = apiOrder.slice(-MAX_PERSISTED_APIS);
      const persistedApis: GeneratedApi[] = [];
      for (let i = 0; i < latestApiIds.length; i += 1) {
        const record = apisMap.get(latestApiIds[i]);
        if (record) persistedApis.push(record);
      }
      const payload: PersistedState = {
        ports: Array.from(portsById.values()),
        apis: persistedApis,
        bursts: bursts.slice(0, MAX_BURST_HISTORY),
        totalApisCreatedLifetime,
        totalRequestsServed,
        peakRatePerSec,
      };
      const tmpFile = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmpFile, DATA_FILE);
    } catch (err) {
      console.error('Registry save error:', err);
    }
  }, 450);
}

function normalizePrefix(raw: string): string {
  const trimmed = raw.trim().replace(/\/+/g, '/').replace(/\/$/, '');
  if (!trimmed) return '/api/gen';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (!PREFIX_REGEX.test(withSlash)) {
    return '/api/gen';
  }
  return withSlash;
}

function runBatchGeneration(params: {
  port: number;
  count: number;
  method: MethodChoice;
  prefix: string;
  schema: SchemaTemplate;
}): { burst: BurstRecord; sample: GeneratedApi[] } {
  const { port, count, method, schema } = params;
  const prefix = normalizePrefix(params.prefix);
  const nowIso = new Date().toISOString();

  // Single random buffer allocation keeps per-second throughput very high.
  const idBytesLen = 6;
  const keyBytesLen = 9;
  const stride = idBytesLen + keyBytesLen;
  const randBuf = crypto.randomBytes(count * stride);

  const sample: GeneratedApi[] = [];
  const sampleLimit = Math.min(20, count);
  const baseIndex = totalApisCreatedLifetime + 1;
  const startNs = process.hrtime.bigint();

  for (let i = 0; i < count; i += 1) {
    const offset = i * stride;
    const rawId = randBuf.subarray(offset, offset + idBytesLen).toString('base64url');
    const id = `${port}-${rawId}`;
    const apiKey = `ps_${randBuf.subarray(offset + idBytesLen, offset + stride).toString('base64url')}`;
    const chosenMethod: HttpMethod =
      method === 'MIXED' ? ALLOWED_METHODS[i % ALLOWED_METHODS.length] : method;
    const seq = baseIndex + i;

    const record: GeneratedApi = {
      id,
      port,
      method: chosenMethod,
      path: `${prefix}/${port}/${seq}`,
      prefix,
      schema,
      apiKey,
      active: true,
      createdAt: nowIso,
      hits: 0,
      lastHitAt: null,
    };

    if (apisMap.has(id)) {
      const uniqueId = `${id}-${i}`;
      record.id = uniqueId;
    }

    apisMap.set(record.id, record);
    apiOrder.push(record.id);

    if (i < sampleLimit) {
      sample.push(record);
    }
  }

  // Enforce bounded memory cap cleanly.
  if (apiOrder.length > MAX_APIS_IN_MEMORY) {
    const overflow = apiOrder.length - MAX_APIS_IN_MEMORY;
    const removed = apiOrder.splice(0, overflow);
    for (let i = 0; i < removed.length; i += 1) {
      apisMap.delete(removed[i]);
    }
  }

  const endNs = process.hrtime.bigint();
  const elapsedMsRaw = Number(endNs - startNs) / 1_000_000;
  const elapsedMs = Math.max(0.05, Number(elapsedMsRaw.toFixed(2)));
  const ratePerSec = Math.round((count / Math.max(elapsedMsRaw, 0.05)) * 1000);

  totalApisCreatedLifetime += count;
  if (ratePerSec > peakRatePerSec) {
    peakRatePerSec = ratePerSec;
  }

  const burst: BurstRecord = {
    id: `burst_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: nowIso,
    port,
    count,
    elapsedMs,
    ratePerSec,
    method,
    prefix,
    schema,
  };

  bursts.unshift(burst);
  if (bursts.length > MAX_BURST_HISTORY) {
    bursts = bursts.slice(0, MAX_BURST_HISTORY);
  }

  scheduleSave();
  return { burst, sample };
}

function buildSchemaResponse(schema: SchemaTemplate, api: GeneratedApi): Record<string, unknown> {
  const ts = new Date().toISOString();
  switch (schema) {
    case 'user':
      return {
        id: api.id,
        name: 'Aarav Sharma',
        role: 'developer',
        region: 'ap-south-1',
        active: true,
        updatedAt: ts,
      };
    case 'order':
      return {
        orderId: `ORD-${api.id.slice(-6).toUpperCase()}`,
        amountInr: 2499,
        currency: 'INR',
        paymentStatus: 'settled',
        port: api.port,
        createdAt: ts,
      };
    case 'product':
      return {
        sku: `SKU-${api.id.slice(-5).toUpperCase()}`,
        title: 'Cloud Gateway Node',
        inStock: true,
        priceInr: 4999,
        updatedAt: ts,
      };
    case 'health':
      return {
        status: 'ok',
        port: api.port,
        hits: api.hits,
        timestamp: ts,
      };
    case 'telemetry':
    default:
      return {
        endpointId: api.id,
        port: api.port,
        throughputHint: 'high',
        sequence: api.hits,
        timestamp: ts,
      };
  }
}

function seedInitialData(): void {
  const seeds: Array<{
    port: number;
    slug: string;
    label: string;
    responseMode: ResponseMode;
    customPayload: string;
  }> = [
    {
      port: 3000,
      slug: 'web-app',
      label: 'मुख्य वेब ऐप सेवा',
      responseMode: 'json',
      customPayload: JSON.stringify(
        { service: 'web-app', region: 'asia-south1', message: 'PortSetu पब्लिक रूट तैयार है।' },
        null,
        2,
      ),
    },
    {
      port: 8080,
      slug: 'payments-api',
      label: 'पेमेंट और ऑर्डर API गेटवे',
      responseMode: 'echo',
      customPayload: JSON.stringify(
        { service: 'payments-api', currency: 'INR', gateway: 'active' },
        null,
        2,
      ),
    },
    {
      port: 5000,
      slug: 'analytics-feed',
      label: 'लाइव डेटा और इवेंट फीड',
      responseMode: 'health',
      customPayload: JSON.stringify(
        { service: 'analytics-feed', stream: 'enabled', status: 'healthy' },
        null,
        2,
      ),
    },
  ];

  const nowIso = new Date().toISOString();
  for (const seed of seeds) {
    const route: PortRoute = {
      id: `prt_${crypto.randomBytes(5).toString('hex')}`,
      port: seed.port,
      slug: seed.slug,
      label: seed.label,
      corsEnabled: true,
      active: true,
      responseMode: seed.responseMode,
      customPayload: seed.customPayload,
      bridgeToken: `br_${crypto.randomBytes(12).toString('base64url')}`,
      createdAt: nowIso,
      hits: 0,
      lastHitAt: null,
    };
    indexPortRoute(route);
  }

  runBatchGeneration({
    port: 8080,
    count: 1000,
    method: 'MIXED',
    prefix: '/api/v1',
    schema: 'order',
  });
}

function loadState(): void {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      seedInitialData();
      return;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (Array.isArray(parsed.ports)) {
      for (const route of parsed.ports) {
        if (route && typeof route.id === 'string' && typeof route.port === 'number' && typeof route.slug === 'string') {
          indexPortRoute(route);
        }
      }
    }
    if (Array.isArray(parsed.apis)) {
      for (const api of parsed.apis) {
        if (api && typeof api.id === 'string' && !apisMap.has(api.id)) {
          apisMap.set(api.id, api);
          apiOrder.push(api.id);
        }
      }
    }
    if (Array.isArray(parsed.bursts)) {
      bursts = parsed.bursts.slice(0, MAX_BURST_HISTORY);
    }
    totalApisCreatedLifetime = typeof parsed.totalApisCreatedLifetime === 'number' ? parsed.totalApisCreatedLifetime : apiOrder.length;
    totalRequestsServed = typeof parsed.totalRequestsServed === 'number' ? parsed.totalRequestsServed : 0;
    peakRatePerSec = typeof parsed.peakRatePerSec === 'number' ? parsed.peakRatePerSec : 0;

    if (portsById.size === 0) {
      seedInitialData();
    }
  } catch (err) {
    console.error('Failed to load registry state, initializing fresh store:', err);
    seedInitialData();
  }
}

function parsePort(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
  return num;
}

function safeJsonParse(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false, error: 'कस्टम JSON फ़ॉर्मेट मान्य नहीं है।' };
  }
}

function applyPublicCors(res: Response, enabled: boolean): void {
  if (!enabled) return;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
}

loadState();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));

// Lightweight ping route for real throughput measurements
app.get('/api/ping', (_req: Request, res: Response) => {
  res.json({ ok: true, t: Date.now() });
});

// Management API: Overview
app.get('/api/overview', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const allPorts = Array.from(portsById.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((p) => decoratePort(p, baseUrl));

  const memMb = Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1));
  res.json({
    baseUrl,
    totalPorts: allPorts.length,
    activePorts: allPorts.filter((p) => p.active).length,
    totalApisActive: apisMap.size,
    totalApisCreatedLifetime,
    maxApiCapacity: MAX_APIS_IN_MEMORY,
    totalRequestsServed,
    peakRatePerSec,
    lastBurstRatePerSec: bursts[0]?.ratePerSec ?? 0,
    memoryMb: memMb,
    uptimeSec: Math.floor((Date.now() - serverStartTime) / 1000),
    recentBursts: bursts.slice(0, 16),
    ports: allPorts,
  });
});

// Management API: Ports CRUD
app.get('/api/ports', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';

  let list = Array.from(portsById.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  if (status === 'active') list = list.filter((p) => p.active);
  if (status === 'paused') list = list.filter((p) => !p.active);
  if (q) {
    list = list.filter(
      (p) =>
        String(p.port).includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q),
    );
  }

  res.json({
    baseUrl,
    items: list.map((p) => decoratePort(p, baseUrl)),
  });
});

app.post('/api/ports', (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const port = parsePort(body?.port);
  if (!port) {
    res.status(400).json({ error: 'कृपया 1 से 65535 के बीच मान्य पोर्ट नंबर दर्ज करें।' });
    return;
  }

  const rawSlug = typeof body?.slug === 'string' && body.slug.trim() ? body.slug.trim() : `app-${port}`;
  if (!SLUG_REGEX.test(rawSlug)) {
    res.status(400).json({ error: 'स्लग में केवल अक्षर, अंक, डैश (-) और अंडरस्कोर (_) हो सकते हैं।' });
    return;
  }

  const lookupKey = `${port}:${rawSlug.toLowerCase()}`;
  if (portByNumberAndSlug.has(lookupKey)) {
    res.status(409).json({ error: `पोर्ट ${port} के लिए स्लग "${rawSlug}" पहले से मौजूद है।` });
    return;
  }

  const label =
    typeof body?.label === 'string' && body.label.trim()
      ? body.label.trim().slice(0, 80)
      : `पोर्ट ${port} पब्लिक सेवा`;

  const responseModeRaw = typeof body?.responseMode === 'string' ? body.responseMode : 'json';
  const responseMode: ResponseMode = ALLOWED_RESPONSE_MODES.includes(responseModeRaw as ResponseMode)
    ? (responseModeRaw as ResponseMode)
    : 'json';

  const customPayload =
    typeof body?.customPayload === 'string' && body.customPayload.trim()
      ? body.customPayload.trim()
      : JSON.stringify({ port, service: rawSlug, status: 'live' }, null, 2);

  if (customPayload.length > 16_000) {
    res.status(400).json({ error: 'कस्टम JSON पेलोड 16KB से छोटा होना चाहिए।' });
    return;
  }

  const jsonCheck = safeJsonParse(customPayload);
  if (!jsonCheck.ok) {
    res.status(400).json({ error: jsonCheck.error });
    return;
  }

  const corsEnabled = typeof body?.corsEnabled === 'boolean' ? body.corsEnabled : true;
  const tunnelCheck = validatePublicTunnelUrl(body?.externalTunnelUrl);
  if (!tunnelCheck.ok) {
    res.status(400).json({ error: tunnelCheck.error });
    return;
  }

  const route: PortRoute = {
    id: `prt_${crypto.randomBytes(5).toString('hex')}`,
    port,
    slug: rawSlug,
    label,
    corsEnabled,
    active: true,
    responseMode,
    customPayload,
    bridgeToken: `br_${crypto.randomBytes(12).toString('base64url')}`,
    createdAt: new Date().toISOString(),
    hits: 0,
    lastHitAt: null,
    externalTunnelUrl: tunnelCheck.value,
  };

  indexPortRoute(route);
  scheduleSave();

  const baseUrl = getBaseUrl(req);
  res.status(201).json(decoratePort(route, baseUrl));
});

app.patch('/api/ports/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const existing = portsById.get(id);
  if (!existing) {
    res.status(404).json({ error: 'पोर्ट रूट नहीं मिला।' });
    return;
  }

  const body = req.body as Record<string, unknown>;
  if (typeof body?.active === 'boolean') existing.active = body.active;
  if (typeof body?.corsEnabled === 'boolean') existing.corsEnabled = body.corsEnabled;
  if (typeof body?.label === 'string' && body.label.trim()) {
    existing.label = body.label.trim().slice(0, 80);
  }
  if (typeof body?.responseMode === 'string' && ALLOWED_RESPONSE_MODES.includes(body.responseMode as ResponseMode)) {
    existing.responseMode = body.responseMode as ResponseMode;
  }
  if (typeof body?.customPayload === 'string') {
    if (body.customPayload.length > 16_000) {
      res.status(400).json({ error: 'कस्टम JSON पेलोड 16KB से छोटा होना चाहिए।' });
      return;
    }
    const jsonCheck = safeJsonParse(body.customPayload);
    if (!jsonCheck.ok) {
      res.status(400).json({ error: jsonCheck.error });
      return;
    }
    existing.customPayload = body.customPayload.trim();
  }
  if ('externalTunnelUrl' in body) {
    const tunnelCheck = validatePublicTunnelUrl(body.externalTunnelUrl);
    if (!tunnelCheck.ok) {
      res.status(400).json({ error: tunnelCheck.error });
      return;
    }
    existing.externalTunnelUrl = tunnelCheck.value;
  }

  scheduleSave();
  res.json(decoratePort(existing, getBaseUrl(req)));
});

app.delete('/api/ports/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const existing = portsById.get(id);
  if (!existing) {
    res.status(404).json({ error: 'पोर्ट रूट नहीं मिला।' });
    return;
  }
  unindexPortRoute(existing);
  scheduleSave();
  res.json({ ok: true, id });
});

app.get('/api/ports/:id/tunnel', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const route = portsById.get(id);
  if (!route) {
    res.status(404).json({ error: 'पोर्ट रूट नहीं मिला।' });
    return;
  }
  const baseUrl = getBaseUrl(req);
  const publicUrl = `${baseUrl}/p/${route.port}/${route.slug}`;
  let domainHost = 'example.com';
  try {
    domainHost = new URL(baseUrl).hostname;
  } catch {
    domainHost = 'example.com';
  }

  const cloudflared = `# लोकल पोर्ट ${route.port} को पब्लिक HTTPS URL से जोड़ें\ncloudflared tunnel --url http://localhost:${route.port}`;
  const nginx = `server {\n  listen 80;\n  server_name port-${route.port}.${domainHost};\n\n  location / {\n    proxy_pass http://127.0.0.1:${route.port};\n    proxy_set_header Host $host;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_set_header X-PortSetu-Token "${route.bridgeToken}";\n  }\n}`;
  const viteProxy = `// vite.config.ts में जोड़ें\nserver: {\n  proxy: {\n    '/p/${route.port}/${route.slug}': {\n      target: 'http://127.0.0.1:${route.port}',\n      changeOrigin: true,\n    },\n  },\n}`;
  const nodeBridge = `// bridge-${route.port}.mjs — अपने सिस्टम पर चलाएं (node bridge-${route.port}.mjs)\nimport http from 'node:http';\n\nconst LOCAL_PORT = ${route.port};\nconst TARGET = '${publicUrl}';\n\nconst server = http.createServer(async (req, res) => {\n  const r = await fetch(TARGET, {\n    method: req.method,\n    headers: { 'x-portsetu-token': '${route.bridgeToken}' },\n  });\n  res.writeHead(r.status, { 'content-type': 'application/json' });\n  res.end(await r.text());\n});\n\nserver.listen(LOCAL_PORT + 1000, () => {\n  console.log('PortSetu bridge active ->', TARGET);\n});`;

  res.json({
    port: route.port,
    publicUrl,
    bridgeToken: route.bridgeToken,
    cloudflared,
    nginx,
    viteProxy,
    nodeBridge,
  });
});

// Management API: High-Throughput Per-Second Generator
app.post('/api/generator/batch', (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const port = parsePort(body?.port) ?? 8080;
  const rawCount = Number(body?.count);
  if (!Number.isInteger(rawCount) || rawCount < 1 || rawCount > MAX_BATCH_SIZE) {
    res.status(400).json({ error: `बैच साइज 1 से ${MAX_BATCH_SIZE.toLocaleString('en-IN')} के बीच होना चाहिए।` });
    return;
  }

  const rawMethod = typeof body?.method === 'string' ? body.method.toUpperCase() : 'MIXED';
  const method: MethodChoice = ALLOWED_METHOD_CHOICES.includes(rawMethod as MethodChoice)
    ? (rawMethod as MethodChoice)
    : 'MIXED';

  const rawSchema = typeof body?.schema === 'string' ? body.schema : 'telemetry';
  const schema: SchemaTemplate = ALLOWED_SCHEMAS.includes(rawSchema as SchemaTemplate)
    ? (rawSchema as SchemaTemplate)
    : 'telemetry';

  const prefix = typeof body?.prefix === 'string' ? normalizePrefix(body.prefix) : '/api/gen';
  const { burst, sample } = runBatchGeneration({ port, count: rawCount, method, prefix, schema });
  const baseUrl = getBaseUrl(req);
  const memMb = Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1));

  res.status(201).json({
    burst,
    sample: sample.map((api) => decorateApi(api, baseUrl)),
    totalApisActive: apisMap.size,
    totalApisCreatedLifetime,
    peakRatePerSec,
    memoryMb: memMb,
  });
});

// Management API: Fast O(1) Lookup Benchmark
app.post('/api/benchmark', (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const lookups = Math.min(200_000, Math.max(1_000, Number(body?.lookups) || 50_000));
  const poolSize = apiOrder.length;
  if (poolSize === 0) {
    res.status(400).json({ error: 'बेंचमार्क के लिए पहले कम से कम 1 API जनरेट करें।' });
    return;
  }

  const startNs = process.hrtime.bigint();
  let matched = 0;
  for (let i = 0; i < lookups; i += 1) {
    const id = apiOrder[i % poolSize];
    if (apisMap.get(id)?.active) matched += 1;
  }
  const endNs = process.hrtime.bigint();
  const elapsedMsRaw = Math.max(0.05, Number(endNs - startNs) / 1_000_000);
  const routesPerSec = Math.round((matched / elapsedMsRaw) * 1000);
  const avgMicros = Number(((elapsedMsRaw * 1000) / Math.max(1, matched)).toFixed(3));

  res.json({
    lookups: matched,
    elapsedMs: Number(elapsedMsRaw.toFixed(2)),
    routesPerSec,
    avgMicros,
    activePool: poolSize,
  });
});

// Management API: Searchable & Paginated API Explorer
app.get('/api/apis', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(10, Number.parseInt(String(req.query.limit ?? '40'), 10) || 40));
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const portFilter = req.query.port ? parsePort(req.query.port) : null;
  const methodFilter = typeof req.query.method === 'string' ? req.query.method.toUpperCase() : 'ALL';

  const hasFilter = Boolean(q || portFilter || (methodFilter && methodFilter !== 'ALL'));
  const items: GeneratedApi[] = [];
  let total = 0;

  if (!hasFilter) {
    total = apiOrder.length;
    const startFromEnd = (page - 1) * limit;
    const endIdx = apiOrder.length - 1 - startFromEnd;
    const minIdx = Math.max(-1, endIdx - limit);
    for (let i = endIdx; i > minIdx; i -= 1) {
      const api = apisMap.get(apiOrder[i]);
      if (api) items.push(decorateApi(api, baseUrl));
    }
  } else {
    const startSkip = (page - 1) * limit;
    const maxMatchesToScan = apiOrder.length;
    let scanned = 0;
    for (let i = apiOrder.length - 1; i >= 0 && scanned < maxMatchesToScan; i -= 1) {
      scanned += 1;
      const api = apisMap.get(apiOrder[i]);
      if (!api) continue;
      if (portFilter && api.port !== portFilter) continue;
      if (methodFilter !== 'ALL' && api.method !== methodFilter) continue;
      if (
        q &&
        !api.id.toLowerCase().includes(q) &&
        !api.path.toLowerCase().includes(q) &&
        !api.apiKey.toLowerCase().includes(q) &&
        !String(api.port).includes(q)
      ) {
        continue;
      }
      if (total >= startSkip && items.length < limit) {
        items.push(decorateApi(api, baseUrl));
      }
      total += 1;
    }
  }

  res.json({
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    baseUrl,
  });
});

app.get('/api/apis/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const api = apisMap.get(id);
  if (!api) {
    res.status(404).json({ error: 'API एंडपॉइंट नहीं मिला।' });
    return;
  }
  res.json(decorateApi(api, getBaseUrl(req)));
});

app.patch('/api/apis/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const api = apisMap.get(id);
  if (!api) {
    res.status(404).json({ error: 'API एंडपॉइंट नहीं मिला।' });
    return;
  }
  const body = req.body as Record<string, unknown>;
  if (typeof body?.active === 'boolean') {
    api.active = body.active;
  }
  scheduleSave();
  res.json(decorateApi(api, getBaseUrl(req)));
});

app.delete('/api/apis/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (!apisMap.has(id)) {
    res.status(404).json({ error: 'API एंडपॉइंट नहीं मिला।' });
    return;
  }
  apisMap.delete(id);
  const idx = apiOrder.indexOf(id);
  if (idx !== -1) apiOrder.splice(idx, 1);
  scheduleSave();
  res.json({ ok: true, id });
});

app.post('/api/apis/clear', (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const portFilter = body?.port ? parsePort(body.port) : null;
  if (!portFilter) {
    apisMap.clear();
    apiOrder.length = 0;
    scheduleSave();
    res.json({ ok: true, remaining: 0 });
    return;
  }

  let kept = 0;
  for (let i = 0; i < apiOrder.length; i += 1) {
    const id = apiOrder[i];
    const api = apisMap.get(id);
    if (api && api.port === portFilter) {
      apisMap.delete(id);
    } else if (api) {
      apiOrder[kept] = id;
      kept += 1;
    }
  }
  apiOrder.length = kept;
  scheduleSave();
  res.json({ ok: true, remaining: kept });
});

// Export endpoints (OpenAPI 3.0.3, CSV, JSON)
app.get('/api/export/openapi', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const paths: Record<string, Record<string, unknown>> = {};

  for (const route of portsById.values()) {
    paths[`/p/${route.port}/${route.slug}`] = {
      get: {
        summary: route.label,
        tags: [`Port ${route.port}`],
        responses: {
          '200': {
            description: 'Live PortSetu public route response',
          },
        },
      },
    };
  }

  const maxExport = Math.min(2000, apiOrder.length);
  for (let i = apiOrder.length - 1; i >= apiOrder.length - maxExport; i -= 1) {
    const api = apisMap.get(apiOrder[i]);
    if (!api) continue;
    const methodLower = api.method.toLowerCase();
    paths[`/live/${api.id}`] = {
      [methodLower]: {
        summary: `${api.path} (${api.schema})`,
        tags: [`Port ${api.port}`],
        parameters: [
          {
            name: 'x-api-key',
            in: 'header',
            required: false,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': { description: 'Generated live API response' },
        },
      },
    };
  }

  const spec = {
    openapi: '3.0.3',
    info: {
      title: 'PortSetu Generated API Directory',
      version: '1.0.0',
      description: 'Exported port-mapped public URLs and generated high-throughput API endpoints.',
    },
    servers: [{ url: baseUrl }],
    paths,
  };

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="portsetu-openapi.json"');
  res.send(JSON.stringify(spec, null, 2));
});

app.get('/api/export/csv', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const maxExport = Math.min(10_000, apiOrder.length);
  const lines = ['id,port,method,path,public_url,schema,api_key,active,hits,created_at'];

  for (let i = apiOrder.length - 1; i >= apiOrder.length - maxExport; i -= 1) {
    const api = apisMap.get(apiOrder[i]);
    if (!api) continue;
    lines.push(
      [
        sanitizeCsvCell(api.id),
        sanitizeCsvCell(api.port),
        sanitizeCsvCell(api.method),
        sanitizeCsvCell(api.path),
        sanitizeCsvCell(`${baseUrl}/live/${api.id}`),
        sanitizeCsvCell(api.schema),
        sanitizeCsvCell(api.apiKey),
        sanitizeCsvCell(api.active),
        sanitizeCsvCell(api.hits),
        sanitizeCsvCell(api.createdAt),
      ].join(','),
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="portsetu-apis.csv"');
  res.send(lines.join('\n'));
});

app.get('/api/export/json', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const maxExport = Math.min(10_000, apiOrder.length);
  const exportedApis: GeneratedApi[] = [];
  for (let i = apiOrder.length - 1; i >= apiOrder.length - maxExport; i -= 1) {
    const api = apisMap.get(apiOrder[i]);
    if (api) exportedApis.push(decorateApi(api, baseUrl));
  }
  const output = {
    exportedAt: new Date().toISOString(),
    baseUrl,
    ports: Array.from(portsById.values()).map((p) => decoratePort(p, baseUrl)),
    apis: exportedApis,
  };
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="portsetu-export.json"');
  res.send(JSON.stringify(output, null, 2));
});

// Live Public Port Route Handler
function handlePublicPortRoute(req: Request, res: Response): void {
  const port = parsePort(req.params.port);
  if (!port) {
    res.status(400).json({ ok: false, error: 'अमान्य पोर्ट नंबर।' });
    return;
  }

  const slugParam = typeof req.params.slug === 'string' ? req.params.slug.toLowerCase() : null;
  let routeId: string | undefined;
  if (slugParam) {
    routeId = portByNumberAndSlug.get(`${port}:${slugParam}`);
  } else {
    routeId = defaultPortIdByNumber.get(port);
  }

  const route = routeId ? portsById.get(routeId) : undefined;
  if (!route) {
    res.status(404).json({
      ok: false,
      error: `पोर्ट ${port}${slugParam ? ` / ${slugParam}` : ''} के लिए कोई पब्लिक रूट मैप नहीं है।`,
    });
    return;
  }

  applyPublicCors(res, route.corsEnabled);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (!route.active) {
    res.status(503).json({
      ok: false,
      status: 'paused',
      port: route.port,
      slug: route.slug,
      message: 'यह पोर्ट पब्लिक रूट अभी रोका गया है।',
    });
    return;
  }

  route.hits += 1;
  route.lastHitAt = new Date().toISOString();
  totalRequestsServed += 1;
  scheduleSave();

  const baseUrl = getBaseUrl(req);
  const parsedCustom = safeJsonParse(route.customPayload);
  const payloadData = parsedCustom.ok ? parsedCustom.value : { raw: route.customPayload };

  if (route.responseMode === 'health') {
    res.json({
      ok: true,
      status: 'healthy',
      port: route.port,
      slug: route.slug,
      hits: route.hits,
      timestamp: route.lastHitAt,
      data: payloadData,
    });
    return;
  }

  if (route.responseMode === 'echo') {
    res.json({
      ok: true,
      mode: 'echo',
      port: route.port,
      slug: route.slug,
      publicUrl: `${baseUrl}/p/${route.port}/${route.slug}`,
      method: req.method,
      path: req.originalUrl,
      query: req.query,
      receivedBody: req.body ?? null,
      hits: route.hits,
      timestamp: route.lastHitAt,
      data: payloadData,
    });
    return;
  }

  res.json({
    ok: true,
    port: route.port,
    slug: route.slug,
    label: route.label,
    publicUrl: `${baseUrl}/p/${route.port}/${route.slug}`,
    method: req.method,
    hits: route.hits,
    timestamp: route.lastHitAt,
    data: payloadData,
  });
}

app.all('/port/:port', handlePublicPortRoute);
app.all('/p/:port', handlePublicPortRoute);
app.all('/p/:port/:slug', handlePublicPortRoute);
app.all('/p/:port/:slug/*', handlePublicPortRoute);
app.all('/api/v1/p/:port', handlePublicPortRoute);
app.all('/api/v1/p/:port/:slug', handlePublicPortRoute);

// Permanent Redirect Route: Always keeps the same public domain URL even when a laptop tunnel URL changes
function handlePermanentRedirect(req: Request, res: Response): void {
  const port = parsePort(req.params.port);
  if (!port) {
    res.status(400).json({ ok: false, error: 'अमान्य पोर्ट नंबर।' });
    return;
  }
  const slugParam = typeof req.params.slug === 'string' ? req.params.slug.toLowerCase() : null;
  const routeId = slugParam
    ? portByNumberAndSlug.get(`${port}:${slugParam}`)
    : defaultPortIdByNumber.get(port);
  const route = routeId ? portsById.get(routeId) : undefined;
  if (!route || !route.active) {
    res.status(404).json({ ok: false, error: `पोर्ट ${port} का सक्रिय पब्लिक रूट नहीं मिला।` });
    return;
  }

  route.hits += 1;
  route.lastHitAt = new Date().toISOString();
  totalRequestsServed += 1;
  scheduleSave();

  const tunnelCheck = validatePublicTunnelUrl(route.externalTunnelUrl);
  if (tunnelCheck.ok && tunnelCheck.value) {
    res.redirect(302, tunnelCheck.value);
    return;
  }

  res.redirect(302, `/p/${route.port}/${route.slug}`);
}

app.get('/go/:port', handlePermanentRedirect);
app.get('/go/:port/:slug', handlePermanentRedirect);

// Live Generated API Route Handler (O(1) lookup)
app.all('/live/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const api = apisMap.get(id);
  if (!api) {
    res.status(404).json({ ok: false, error: 'यह API एंडपॉइंट मौजूद नहीं है या हटा दिया गया है।' });
    return;
  }

  applyPublicCors(res, true);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (!api.active) {
    res.status(503).json({ ok: false, error: 'यह API एंडपॉइंट अभी निष्क्रिय है।' });
    return;
  }

  const headerKey = req.get('x-api-key');
  const strict = req.query.strict === '1';
  if (strict && headerKey !== api.apiKey) {
    res.status(401).json({ ok: false, error: 'अमान्य या अनुपस्थित x-api-key हेडर।' });
    return;
  }

  api.hits += 1;
  api.lastHitAt = new Date().toISOString();
  totalRequestsServed += 1;
  scheduleSave();

  res.json({
    ok: true,
    endpoint: {
      id: api.id,
      port: api.port,
      method: api.method,
      requestMethod: req.method,
      path: api.path,
      schema: api.schema,
      hits: api.hits,
      keyVerified: headerKey === api.apiKey,
    },
    data: buildSchemaResponse(api.schema, api),
  });
});

// Unknown /api/* JSON 404
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API रूट नहीं मिला।' });
});

// Global error guard
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Server error:', err);
  res.status(500).json({ error: 'आंतरिक सर्वर त्रुटि।' });
});

async function start(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`PortSetu listening on http://${HOST}:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start PortSetu server:', err);
  process.exit(1);
});
