import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Share2, Terminal } from 'lucide-react';
import type { PortRoute } from '../shared/types';
import { createPortRoute, updatePortRoute } from '../lib/api';
import { copyText } from '../lib/format';
import { QrCodeBox } from './QrCodeBox';

interface LaptopPortCardProps {
  ports: PortRoute[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const PRESET_PORTS = [3000, 5173, 8000, 8080, 5000];
type CmdTab = 'cloudflared' | 'localtunnel' | 'ssh';

export function LaptopPortCard({ ports, onRefresh, onNotify }: LaptopPortCardProps) {
  const [portInput, setPortInput] = useState('3000');
  const [activeRoute, setActiveRoute] = useState<PortRoute | null>(null);
  const [tunnelInput, setTunnelInput] = useState('');
  const [cmdTab, setCmdTab] = useState<CmdTab>('cloudflared');
  const [working, setWorking] = useState(false);
  const [savingTunnel, setSavingTunnel] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!activeRoute && ports.length > 0) {
      const initial = ports.find((p) => p.port === 3000) || ports[0];
      setActiveRoute(initial);
      setPortInput(String(initial.port));
      setTunnelInput(initial.externalTunnelUrl || '');
    } else if (activeRoute) {
      const refreshed = ports.find((p) => p.id === activeRoute.id);
      if (refreshed) {
        setActiveRoute(refreshed);
        if (!savingTunnel) {
          setTunnelInput(refreshed.externalTunnelUrl || '');
        }
      }
    }
  }, [ports, activeRoute, savingTunnel]);

  async function resolvePort(targetPort: number) {
    setError('');
    if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
      setError('कृपया 1 से 65535 के बीच सही पोर्ट नंबर डालें।');
      return;
    }
    setPortInput(String(targetPort));
    const existing = ports.find((p) => p.port === targetPort);
    if (existing) {
      setActiveRoute(existing);
      setTunnelInput(existing.externalTunnelUrl || '');
      onNotify(`पोर्ट ${targetPort} का परमानेंट URL लोड हो गया।`);
      return;
    }

    setWorking(true);
    try {
      const created = await createPortRoute({
        port: targetPort,
        slug: `port-${targetPort}`,
        label: `लैपटॉप पोर्ट ${targetPort}`,
        responseMode: 'json',
        corsEnabled: true,
        customPayload: JSON.stringify(
          { port: targetPort, status: 'live', source: 'PortSetu phone-ready link' },
          null,
          2,
        ),
      });
      setActiveRoute(created);
      setTunnelInput(created.externalTunnelUrl || '');
      onNotify(`पोर्ट ${targetPort} का परमानेंट पब्लिक URL तैयार है।`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'URL बनाने में समस्या आई।');
    } finally {
      setWorking(false);
    }
  }

  async function handleSubmitPort(e: React.FormEvent) {
    e.preventDefault();
    await resolvePort(Number(portInput));
  }

  async function handleSaveTunnel(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoute) return;
    setError('');
    setSavingTunnel(true);
    try {
      const updated = await updatePortRoute(activeRoute.id, {
        externalTunnelUrl: tunnelInput.trim() || null,
      });
      setActiveRoute(updated);
      setTunnelInput(updated.externalTunnelUrl || '');
      onNotify(
        updated.externalTunnelUrl
          ? `पोर्ट ${updated.port} अब आपके लैपटॉप टनल से जुड़ गया।`
          : `पोर्ट ${updated.port} का लाइव टनल लिंक हटा दिया गया।`,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'टनल URL सेव करने में समस्या आई।');
    } finally {
      setSavingTunnel(false);
    }
  }

  async function handleCopy(key: string, text: string, msg: string) {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      onNotify(msg);
      setTimeout(() => setCopiedKey(null), 1500);
    }
  }

  async function handleShare(url: string, port: number) {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `PortSetu — पोर्ट ${port}`,
          text: `पोर्ट ${port} का पब्लिक URL`,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard copy if user dismisses or share isn't allowed
      }
    }
    await handleCopy('share', url, 'शेयर करने के लिए URL कॉपी हो गया।');
  }

  const displayPort = activeRoute?.port ?? (Number(portInput) || 3000);
  const permanentUrl = activeRoute?.permanentRedirectUrl || activeRoute?.publicUrl || '';
  const commands: Record<CmdTab, string> = {
    cloudflared: `cloudflared tunnel --url http://localhost:${displayPort}`,
    localtunnel: `npx --yes localtunnel --port ${displayPort}`,
    ssh: `ssh -R 80:localhost:${displayPort} nokey@localhost.run`,
  };

  return (
    <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 lg:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-[#0F172A]">लैपटॉप पोर्ट → फोन पब्लिक URL और QR</h2>
        <p className="text-xs leading-relaxed text-[#64748B]">
          कोई GitHub नहीं, कोई बैकएंड अपलोड नहीं — बस पोर्ट नंबर डालें, तुरंत परमानेंट पब्लिक URL व QR पाएं और लैपटॉप पर 1 कमांड चलाएं।
        </p>
      </div>

      {/* Port Picker Form */}
      <form onSubmit={handleSubmitPort} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-[200px]">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-[#64748B]">
            :
          </span>
          <input
            type="number"
            min={1}
            max={65535}
            value={portInput}
            onChange={(e) => setPortInput(e.target.value)}
            aria-label="लैपटॉप पोर्ट नंबर"
            placeholder="3000"
            className="w-full rounded-md border border-[#CBD5E1] bg-white py-2.5 pl-6 pr-3 font-mono text-base font-semibold tabular-nums text-[#0F172A]"
          />
        </div>

        <button
          type="submit"
          disabled={working}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
        >
          <Link2 className="h-4 w-4" />
          <span>{working ? 'बन रहा है...' : 'पब्लिक URL निकालें'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_PORTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => void resolvePort(p)}
              className={`min-h-[36px] rounded border px-2.5 font-mono text-xs tabular-nums transition-colors ${
                displayPort === p
                  ? 'border-[#1D4ED8] bg-[#EFF6FF] font-semibold text-[#1D4ED8]'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1]'
              }`}
            >
              :{p}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="mt-3 rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Result Split: Permanent URL + Actions + Real QR Code */}
      {activeRoute && permanentUrl && (
        <div className="mt-5 grid grid-cols-1 gap-5 border-t border-[#E2E8F0] pt-5 md:grid-cols-[1fr_auto]">
          <div className="min-w-0 space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                <span className="font-medium text-[#0F172A]">पोर्ट :{activeRoute.port} का परमानेंट पब्लिक URL</span>
                <span aria-hidden="true">·</span>
                <span className={activeRoute.externalTunnelUrl ? 'font-medium text-[#15803D]' : 'text-[#64748B]'}>
                  {activeRoute.externalTunnelUrl ? 'लैपटॉप टनल जुड़ा है' : 'होस्टेड मोड (टनल जोड़ें)'}
                </span>
              </div>

              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5">
                  <code className="block truncate font-mono text-xs text-[#0F172A]" title={permanentUrl}>
                    {permanentUrl}
                  </code>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('perm', permanentUrl, 'परमानेंट URL कॉपी हो गया।')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    {copiedKey === 'perm' ? (
                      <Check className="h-3.5 w-3.5 text-[#15803D]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>कॉपी</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShare(permanentUrl, activeRoute.port)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>शेयर</span>
                  </button>
                  <a
                    href={permanentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-md bg-[#0F172A] px-3 py-2 text-xs font-medium text-white hover:bg-[#1E293B]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>खोलें</span>
                  </a>
                </div>
              </div>
            </div>

            {/* 1-Line Laptop Command */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#334155]">
                  <Terminal className="h-3.5 w-3.5 text-[#64748B]" />
                  <span>लैपटॉप पर सिर्फ यह 1 कमांड चलाएं (बिना GitHub)</span>
                </div>
                <div className="flex items-center gap-1 rounded-md bg-[#F1F5F9] p-0.5">
                  {(
                    [
                      ['cloudflared', 'Cloudflare'],
                      ['localtunnel', 'LocalTunnel'],
                      ['ssh', 'SSH'],
                    ] as Array<[CmdTab, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCmdTab(key)}
                      className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        cmdTab === key ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#0F172A] px-3 py-2.5">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-[#E2E8F0]">
                  {commands[cmdTab]}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy('cmd', commands[cmdTab], 'लैपटॉप कमांड कॉपी हो गई।')}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-[#334155] bg-[#1E293B] px-2.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:bg-[#334155]"
                >
                  {copiedKey === 'cmd' ? (
                    <Check className="h-3 w-3 text-[#4ADE80]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>कॉपी</span>
                </button>
              </div>
            </div>

            {/* Optional Paste Tunnel URL to keep permanent /go/:port link updated */}
            <form onSubmit={handleSaveTunnel} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="url"
                value={tunnelInput}
                onChange={(e) => setTunnelInput(e.target.value)}
                placeholder="कमांड से मिला टनल URL यहाँ पेस्ट करें (जैसे https://xxx.trycloudflare.com)"
                aria-label="लैपटॉप टनल URL"
                className="min-w-0 flex-1 rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] placeholder:font-sans placeholder:text-[#94A3B8]"
              />
              <button
                type="submit"
                disabled={savingTunnel}
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-60"
              >
                {savingTunnel ? 'सेव हो रहा...' : 'लिंक जोड़ें'}
              </button>
            </form>
          </div>

          {/* QR Code for instant phone camera open */}
          <div className="flex justify-center md:justify-end">
            <QrCodeBox value={permanentUrl} size={136} label="फोन से स्कैन करें" />
          </div>
        </div>
      )}
    </section>
  );
}
