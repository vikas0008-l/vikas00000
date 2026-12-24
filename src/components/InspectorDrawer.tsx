import { useEffect, useState } from 'react';
import { Check, Copy, Play, Terminal, X, ExternalLink } from 'lucide-react';
import type { GeneratedApi, LiveTestResult, PortRoute, TunnelConfigs } from '../shared/types';
import { fetchTunnelConfigs, testLiveEndpoint } from '../lib/api';
import { buildSnippets, copyText, formatDateTime, formatNumber, methodColorClass, RESPONSE_MODE_LABELS, SCHEMA_LABELS } from '../lib/format';
import { QrCodeBox } from './QrCodeBox';

interface InspectorDrawerProps {
  selectedPort: PortRoute | null;
  selectedApi: GeneratedApi | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onRefresh: () => void;
}

type SnippetTab = 'curl' | 'fetch' | 'python';
type TunnelTab = 'cloudflared' | 'nginx' | 'viteProxy' | 'nodeBridge';

export function InspectorDrawer({
  selectedPort,
  selectedApi,
  onClose,
  onNotify,
  onRefresh,
}: InspectorDrawerProps) {
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('curl');
  const [tunnelTab, setTunnelTab] = useState<TunnelTab>('cloudflared');
  const [tunnel, setTunnel] = useState<TunnelConfigs | null>(null);
  const [tunnelLoading, setTunnelLoading] = useState(false);
  const [testResult, setTestResult] = useState<LiveTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const open = Boolean(selectedPort || selectedApi);
  const targetUrl = selectedPort?.publicUrl || selectedApi?.publicUrl || '';
  const targetMethod = selectedApi?.method || 'GET';
  const apiKey = selectedApi?.apiKey;

  useEffect(() => {
    setTestResult(null);
    setTunnel(null);
    if (!selectedPort) return;
    let cancelled = false;
    setTunnelLoading(true);
    fetchTunnelConfigs(selectedPort.id)
      .then((cfg) => {
        if (!cancelled) setTunnel(cfg);
      })
      .catch(() => {
        if (!cancelled) setTunnel(null);
      })
      .finally(() => {
        if (!cancelled) setTunnelLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPort, selectedApi]);

  if (!open) return null;

  const snippets = buildSnippets(targetUrl, targetMethod, apiKey);

  async function handleCopy(label: string, text: string) {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(label);
      onNotify('क्लिपबोर्ड पर कॉपी हो गया।');
      setTimeout(() => setCopiedKey(null), 1500);
    }
  }

  async function handleLiveTest() {
    if (!targetUrl) return;
    setTesting(true);
    try {
      const result = await testLiveEndpoint(targetUrl, targetMethod, apiKey);
      setTestResult(result);
      onRefresh();
    } catch (err) {
      setTestResult({
        url: targetUrl,
        method: targetMethod,
        status: 0,
        statusText: 'Network Error',
        latencyMs: 0,
        body: err instanceof Error ? err.message : 'टेस्ट विफल रहा।',
        ok: false,
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/35" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label="पैनल बंद करें"
        className="flex-1 cursor-default"
        onClick={onClose}
      />
      <aside className="flex h-full w-full max-w-2xl flex-col border-l border-[#E2E8F0] bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#E2E8F0] px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-[#0F172A]">
              {selectedPort ? `पोर्ट ${selectedPort.port} — ${selectedPort.label}` : `API एंडपॉइंट निरीक्षण`}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              {selectedPort ? (
                <>
                  <span>{RESPONSE_MODE_LABELS[selectedPort.responseMode]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatNumber(selectedPort.hits)} हिट्स</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedPort.active ? 'सक्रिय' : 'रोका गया'}</span>
                </>
              ) : selectedApi ? (
                <>
                  <span className={`font-mono font-semibold ${methodColorClass(selectedApi.method)}`}>
                    {selectedApi.method}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">पोर्ट {selectedApi.port}</span>
                  <span aria-hidden="true">·</span>
                  <span>{SCHEMA_LABELS[selectedApi.schema]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatNumber(selectedApi.hits)} हिट्स</span>
                </>
              ) : null}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            aria-label="बंद करें"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Permanent Public URL */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#334155]">परमानेंट पब्लिक URL</h3>
              <a
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                <span>ब्राउज़र में खोलें</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <div className="flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap px-1 font-mono text-xs text-[#0F172A]">
                {targetUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('url', targetUrl)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F1F5F9]"
              >
                {copiedKey === 'url' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>कॉपी</span>
              </button>
            </div>
            {selectedPort?.shortUrl && (
              <p className="mt-2 text-xs text-[#64748B]">
                शॉर्ट पोर्ट URL: <span className="font-mono text-[#334155]">{selectedPort.shortUrl}</span>
              </p>
            )}
            {selectedPort?.permanentRedirectUrl && (
              <div className="mt-3 flex flex-col gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[#475569]">फोन के लिए परमानेंट रीडायरेक्ट URL</div>
                  <code className="mt-0.5 block truncate font-mono text-xs text-[#1D4ED8]">
                    {selectedPort.permanentRedirectUrl}
                  </code>
                  {selectedPort.externalTunnelUrl && (
                    <div className="mt-1 truncate text-[11px] text-[#15803D]">
                      जुड़ा टनल: {selectedPort.externalTunnelUrl}
                    </div>
                  )}
                </div>
                <QrCodeBox value={selectedPort.permanentRedirectUrl} size={84} />
              </div>
            )}
            {selectedApi && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#64748B]">API Key (वैकल्पिक हेडर: x-api-key)</div>
                  <code className="block truncate font-mono text-xs text-[#0F172A]">{selectedApi.apiKey}</code>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('apikey', selectedApi.apiKey)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
                >
                  {copiedKey === 'apikey' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>Key</span>
                </button>
              </div>
            )}
          </section>

          {/* Live HTTP Test */}
          <section className="border-t border-[#E2E8F0] pt-5">
            <div className="mb-3 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-xs font-semibold text-[#334155]">लाइव HTTP टेस्ट</h3>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  सीधे इसी पब्लिक एंडपॉइंट पर वास्तविक <span className="font-mono">{targetMethod}</span> अनुरोध भेजें।
                </p>
              </div>
              <button
                type="button"
                onClick={handleLiveTest}
                disabled={testing}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{testing ? 'चल रहा है...' : 'अभी टेस्ट करें'}</span>
              </button>
            </div>

            {testResult && (
              <div className="rounded-md border border-[#E2E8F0] bg-[#0F172A] text-[#E2E8F0]">
                <div className="flex items-center justify-between border-b border-[#1E293B] px-3 py-2 font-mono text-xs tabular-nums">
                  <span className={testResult.ok ? 'text-[#4ADE80]' : 'text-[#F87171]'}>
                    HTTP {testResult.status} {testResult.statusText}
                  </span>
                  <span className="text-[#94A3B8]">{testResult.latencyMs} ms</span>
                </div>
                <pre className="max-h-56 overflow-auto p-3 font-mono text-xs leading-relaxed text-[#E2E8F0]">
                  {testResult.body}
                </pre>
              </div>
            )}
          </section>

          {/* Code Snippets */}
          <section className="border-t border-[#E2E8F0] pt-5">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="text-xs font-semibold text-[#334155]">कॉल करने का कोड</h3>
              <div className="flex items-center gap-1 rounded-md bg-[#F1F5F9] p-0.5">
                {(['curl', 'fetch', 'python'] as SnippetTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSnippetTab(tab)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      snippetTab === tab
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab === 'curl' ? 'cURL' : tab === 'fetch' ? 'JavaScript' : 'Python'}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative rounded-md border border-[#E2E8F0] bg-[#F8FAFC]">
              <pre className="overflow-x-auto p-3.5 pr-16 font-mono text-xs leading-relaxed text-[#0F172A]">
                {snippets[snippetTab]}
              </pre>
              <button
                type="button"
                onClick={() => handleCopy('snippet', snippets[snippetTab])}
                className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-medium text-[#334155] hover:bg-[#F1F5F9]"
              >
                {copiedKey === 'snippet' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                <span>कॉपी</span>
              </button>
            </div>
          </section>

          {/* Local Port Tunnel / Reverse Proxy Bridge */}
          {selectedPort && (
            <section className="border-t border-[#E2E8F0] pt-5">
              <div className="mb-2 flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#475569]" />
                <h3 className="text-xs font-semibold text-[#334155]">
                  अपने कंप्यूटर के पोर्ट {selectedPort.port} से कैसे जोड़ें
                </h3>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-[#64748B]">
                PortSetu आपको तुरंत लाइव होस्टेड पब्लिक URL देता है। यदि आप अपने लोकल PC पर चल रहे पोर्ट{' '}
                <span className="font-mono text-[#334155]">{selectedPort.port}</span> को सुरक्षित रूप से पब्लिक करना चाहते हैं, तो नीचे दिया गया टनल या रिवर्स-प्रॉक्सी कॉन्फ़िग उपयोग करें।
              </p>

              <div className="mb-2 flex flex-wrap items-center gap-1 rounded-md bg-[#F1F5F9] p-0.5">
                {(
                  [
                    ['cloudflared', 'Cloudflare Tunnel'],
                    ['nginx', 'Nginx'],
                    ['viteProxy', 'Vite Proxy'],
                    ['nodeBridge', 'Node.js स्क्रिप्ट'],
                  ] as Array<[TunnelTab, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTunnelTab(key)}
                    className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      tunnelTab === key
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tunnelLoading ? (
                <div className="h-28 animate-pulse rounded-md bg-[#F1F5F9]" />
              ) : tunnel ? (
                <div className="relative rounded-md border border-[#E2E8F0] bg-[#0F172A]">
                  <pre className="overflow-x-auto p-3.5 pr-16 font-mono text-xs leading-relaxed text-[#E2E8F0]">
                    {tunnel[tunnelTab]}
                  </pre>
                  <button
                    type="button"
                    onClick={() => handleCopy('tunnel', tunnel[tunnelTab])}
                    className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border border-[#334155] bg-[#1E293B] px-2 py-1 text-[11px] font-medium text-[#E2E8F0] hover:bg-[#334155]"
                  >
                    {copiedKey === 'tunnel' ? <Check className="h-3 w-3 text-[#4ADE80]" /> : <Copy className="h-3 w-3" />}
                    <span>कॉपी</span>
                  </button>
                </div>
              ) : null}
            </section>
          )}

          {/* Metadata Footer */}
          <section className="border-t border-[#E2E8F0] pt-4 text-xs text-[#64748B]">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>बनाया गया: {formatDateTime(selectedPort?.createdAt || selectedApi?.createdAt || null)}</span>
              <span>अंतिम हिट: {formatDateTime(selectedPort?.lastHitAt || selectedApi?.lastHitAt || null)}</span>
              {selectedApi && <span>इंटरनल पथ: <span className="font-mono text-[#334155]">{selectedApi.path}</span></span>}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
