import type { HttpMethod, MethodChoice, ResponseMode, SchemaTemplate } from '../shared/types';

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function formatTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('hi-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('hi-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function methodColorClass(method: HttpMethod | MethodChoice): string {
  switch (method) {
    case 'GET':
      return 'text-[#15803D]';
    case 'POST':
      return 'text-[#1D4ED8]';
    case 'PUT':
      return 'text-[#B45309]';
    case 'PATCH':
      return 'text-[#7C3AED]';
    case 'DELETE':
      return 'text-[#B91C1C]';
    default:
      return 'text-[#334155]';
  }
}

export const RESPONSE_MODE_LABELS: Record<ResponseMode, string> = {
  json: 'कस्टम JSON',
  echo: 'इको (Echo)',
  health: 'हेल्थ चेक',
};

export const SCHEMA_LABELS: Record<SchemaTemplate, string> = {
  order: 'ऑर्डर व पेमेंट',
  user: 'यूज़र प्रोफाइल',
  telemetry: 'इवेंट व टेलीमेट्री',
  product: 'प्रोडक्ट कैटलॉग',
  health: 'हेल्थ स्टेटस',
};

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function buildSnippets(url: string, method: string, apiKey?: string): {
  curl: string;
  fetch: string;
  python: string;
} {
  const safeMethod = method.toUpperCase();
  const hasBody = ['POST', 'PUT', 'PATCH'].includes(safeMethod);
  const keyHeaderCurl = apiKey ? ` \\\n  -H "x-api-key: ${apiKey}"` : '';
  const bodyCurl = hasBody ? ` \\\n  -H "Content-Type: application/json" \\\n  -d '{"sample":true}'` : '';

  const curl = `curl -X ${safeMethod} "${url}"${keyHeaderCurl}${bodyCurl}`;

  const fetchHeaders: Record<string, string> = {};
  if (apiKey) fetchHeaders['x-api-key'] = apiKey;
  if (hasBody) fetchHeaders['Content-Type'] = 'application/json';
  const fetchOpts =
    hasBody || apiKey || safeMethod !== 'GET'
      ? `, {\n  method: '${safeMethod}',\n  headers: ${JSON.stringify(fetchHeaders, null, 2).replace(/\n/g, '\n  ')}${
          hasBody ? `,\n  body: JSON.stringify({ sample: true })` : ''
        }\n}`
      : '';
  const fetchCode = `const response = await fetch('${url}'${fetchOpts});\nconst data = await response.json();\nconsole.log(data);`;

  const pyHeaders = apiKey ? `, headers={"x-api-key": "${apiKey}"}` : '';
  const pyBody = hasBody ? `, json={"sample": True}` : '';
  const python = `import requests\n\nres = requests.${safeMethod.toLowerCase()}("${url}"${pyHeaders}${pyBody})\nprint(res.status_code, res.json())`;

  return { curl, fetch: fetchCode, python };
}
