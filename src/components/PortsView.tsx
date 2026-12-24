import { useState } from 'react';
import { Copy, Check, Plus, Search, Trash2, Pause, Play, SlidersHorizontal, Eye } from 'lucide-react';
import type { PortRoute } from '../shared/types';
import { copyText, formatNumber, RESPONSE_MODE_LABELS } from '../lib/format';

interface PortsViewProps {
  ports: PortRoute[];
  loading: boolean;
  onAddNew: () => void;
  onEdit: (route: PortRoute) => void;
  onInspect: (route: PortRoute) => void;
  onToggleActive: (route: PortRoute) => Promise<void>;
  onDelete: (route: PortRoute) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function PortsView({
  ports,
  loading,
  onAddNew,
  onEdit,
  onInspect,
  onToggleActive,
  onDelete,
  onNotify,
}: PortsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const q = search.trim().toLowerCase();
  const filtered = ports.filter((route) => {
    if (statusFilter === 'active' && !route.active) return false;
    if (statusFilter === 'paused' && route.active) return false;
    if (
      q &&
      !String(route.port).includes(q) &&
      !route.slug.toLowerCase().includes(q) &&
      !route.label.toLowerCase().includes(q) &&
      !(route.publicUrl || '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  async function handleCopyUrl(route: PortRoute) {
    const url = route.publicUrl || '';
    if (!url) return;
    const ok = await copyText(url);
    if (ok) {
      setCopiedId(route.id);
      onNotify(`पोर्ट ${route.port} का पब्लिक URL कॉपी हो गया।`);
      setTimeout(() => setCopiedId(null), 1500);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">पोर्ट और परमानेंट पब्लिक डोमेन</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            हर पोर्ट के लिए स्थायी HTTPS पब्लिक URL बनाएं, लाइव रिस्पॉन्स टेस्ट करें या टनल कॉन्फ़िग प्राप्त करें।
          </p>
        </div>
        <button
          type="button"
          onClick={onAddNew}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF]"
        >
          <Plus className="h-4 w-4" />
          <span>नया पोर्ट जोड़ें</span>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 border-y border-[#E2E8F0] py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="पोर्ट नंबर, स्लग या नाम खोजें..."
            className="w-full rounded-md border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8]"
          />
        </div>

        <div className="flex items-center gap-1 rounded-md bg-[#F1F5F9] p-1">
          {(
            [
              ['all', 'सभी पोर्ट'],
              ['active', 'सक्रिय'],
              ['paused', 'रोके गए'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`whitespace-nowrap shrink-0 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === key
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                <th className="px-4 py-3">पोर्ट</th>
                <th className="px-4 py-3">सेवा व मोड</th>
                <th className="px-4 py-3">परमानेंट पब्लिक URL</th>
                <th className="px-4 py-3">स्थिति</th>
                <th className="px-4 py-3 text-right">हिट्स</th>
                <th className="px-4 py-3 text-right">कार्रवाई</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="px-4 py-4">
                      <div className="h-4 w-full animate-pulse rounded bg-[#F1F5F9]" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <p className="text-sm text-[#64748B]">कोई पोर्ट मैपिंग नहीं मिली।</p>
                    <button
                      type="button"
                      onClick={onAddNew}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>पहला पोर्ट जोड़ें</span>
                    </button>
                  </td>
                </tr>
              ) : (
                filtered.map((route) => (
                  <tr key={route.id} className="transition-colors hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3 align-middle font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      :{route.port}
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="font-medium text-[#0F172A]">{route.label}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#64748B]">
                        <span className="font-mono">{route.slug}</span>
                        <span aria-hidden="true">·</span>
                        <span>{RESPONSE_MODE_LABELS[route.responseMode]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{route.corsEnabled ? 'CORS चालू' : 'CORS बंद'}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="flex max-w-xs items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspect(route)}
                          className="truncate font-mono text-xs text-[#1D4ED8] hover:underline"
                          title={route.publicUrl}
                        >
                          {route.publicUrl}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyUrl(route)}
                          className="shrink-0 rounded p-1 text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                          aria-label={`पोर्ट ${route.port} URL कॉपी करें`}
                        >
                          {copiedId === route.id ? (
                            <Check className="h-3.5 w-3.5 text-[#15803D]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle text-xs font-medium">
                      <span className={route.active ? 'text-[#15803D]' : 'text-[#B45309]'}>
                        {route.active ? 'सक्रिय' : 'रोका गया'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right align-middle font-mono text-xs tabular-nums text-[#334155]">
                      {formatNumber(route.hits)}
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onInspect(route)}
                          className="rounded p-1.5 text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                          title="निरीक्षण, टेस्ट व टनल कॉन्फ़िग"
                          aria-label="निरीक्षण करें"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(route)}
                          className="rounded p-1.5 text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                          title="संपादित करें"
                          aria-label="संपादित करें"
                        >
                          <SlidersHorizontal className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleActive(route)}
                          className="rounded p-1.5 text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                          title={route.active ? 'रूट रोकें' : 'रूट चालू करें'}
                          aria-label={route.active ? 'रोकें' : 'चालू करें'}
                        >
                          {route.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(route)}
                          className="rounded p-1.5 text-[#64748B] hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                          title="हटाएं"
                          aria-label="हटाएं"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
