import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Eye, Search, Trash2, RefreshCw } from 'lucide-react';
import type { ApisPageResponse, GeneratedApi, PortRoute } from '../shared/types';
import { clearGeneratedApis, deleteGeneratedApi, fetchApis } from '../lib/api';
import { copyText, formatNumber, methodColorClass, SCHEMA_LABELS } from '../lib/format';

interface ExplorerViewProps {
  ports: PortRoute[];
  refreshToken: number;
  onInspectApi: (api: GeneratedApi) => void;
  onAfterMutate: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const METHODS = ['ALL', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

export function ExplorerView({
  ports,
  refreshToken,
  onInspectApi,
  onAfterMutate,
  onNotify,
}: ExplorerViewProps) {
  const [data, setData] = useState<ApisPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState<string>('ALL');
  const [portFilter, setPortFilter] = useState('');
  const [page, setPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchApis({
        page,
        limit: 40,
        q: search,
        method,
        port: portFilter,
      });
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [page, search, method, portFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 150);
    return () => clearTimeout(timer);
  }, [load, refreshToken]);

  async function handleCopy(api: GeneratedApi) {
    if (!api.publicUrl) return;
    const ok = await copyText(api.publicUrl);
    if (ok) {
      setCopiedId(api.id);
      onNotify('लाइव API URL कॉपी हो गया।');
      setTimeout(() => setCopiedId(null), 1500);
    }
  }

  async function handleDeleteOne(id: string) {
    try {
      await deleteGeneratedApi(id);
      onNotify('API एंडपॉइंट हटाया गया।');
      await Promise.all([load(), onAfterMutate()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'हटाने में समस्या आई।');
    }
  }

  async function handleClearFiltered() {
    setClearing(true);
    try {
      const numericPort = portFilter ? Number(portFilter) : undefined;
      await clearGeneratedApis(numericPort);
      setPage(1);
      onNotify(numericPort ? `पोर्ट ${numericPort} की सभी जनरेटेड API साफ की गईं।` : 'सभी जनरेटेड API साफ की गईं।');
      await Promise.all([load(), onAfterMutate()]);
    } finally {
      setClearing(false);
    }
  }

  const items = data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">API एक्सप्लोरर</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            सक्रिय पूल में मौजूद{' '}
            <span className="font-mono font-medium tabular-nums text-[#0F172A]">
              {formatNumber(data?.total ?? 0)}
            </span>{' '}
            लाइव एंडपॉइंट खोजें, कॉपी करें और सीधे ब्राउज़र से टेस्ट करें।
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>रिफ्रेश</span>
          </button>
          <button
            type="button"
            disabled={clearing || (data?.total ?? 0) === 0}
            onClick={handleClearFiltered}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#FECACA] bg-white px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{portFilter ? `पोर्ट ${portFilter} साफ करें` : 'सभी साफ करें'}</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 border-y border-[#E2E8F0] py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="पथ, ID या API Key खोजें..."
              className="w-full rounded-md border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8]"
            />
          </div>

          <select
            value={portFilter}
            onChange={(e) => {
              setPage(1);
              setPortFilter(e.target.value);
            }}
            aria-label="पोर्ट फ़िल्टर"
            className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-xs text-[#0F172A]"
          >
            <option value="">सभी पोर्ट</option>
            {ports.map((p) => (
              <option key={p.id} value={String(p.port)}>
                पोर्ट :{p.port}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-md bg-[#F1F5F9] p-1">
          {METHODS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setPage(1);
                setMethod(m);
              }}
              className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1.5 font-mono text-xs font-medium transition-colors ${
                method === m
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {m === 'ALL' ? 'सभी' : m}
            </button>
          ))}
        </div>
      </div>

      {/* High-density table */}
      <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                <th className="px-4 py-3 font-medium">मेथड</th>
                <th className="px-4 py-3 font-medium">पोर्ट</th>
                <th className="px-4 py-3 font-medium">एंडपॉइंट पथ व स्कीमा</th>
                <th className="px-4 py-3 font-medium">API Key</th>
                <th className="px-4 py-3 text-right font-medium">हिट्स</th>
                <th className="px-4 py-3 text-right font-medium">कार्रवाई</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="px-4 py-3.5">
                      <div className="h-3.5 w-full animate-pulse rounded bg-[#F1F5F9]" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-[#64748B]">
                    इस फ़िल्टर से मेल खाती कोई API नहीं मिली।
                  </td>
                </tr>
              ) : (
                items.map((api) => (
                  <tr key={api.id} className="transition-colors hover:bg-[#F8FAFC]">
                    <td className={`px-4 py-2.5 font-mono font-semibold ${methodColorClass(api.method)}`}>
                      {api.method}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-[#334155]">:{api.port}</td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onInspectApi(api)}
                        className="font-mono text-[#1D4ED8] hover:underline"
                      >
                        {api.path}
                      </button>
                      <span className="ml-2 text-[#94A3B8]">· {SCHEMA_LABELS[api.schema]}</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#64748B]">{api.apiKey}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#334155]">
                      {formatNumber(api.hits)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(api)}
                          className="rounded p-1.5 text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                          aria-label="URL कॉपी करें"
                        >
                          {copiedId === api.id ? (
                            <Check className="h-3.5 w-3.5 text-[#15803D]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectApi(api)}
                          className="rounded p-1.5 text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                          aria-label="निरीक्षण करें"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOne(api.id)}
                          className="rounded p-1.5 text-[#64748B] hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                          aria-label="हटाएं"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs text-[#64748B]">
            <span className="font-mono tabular-nums">
              पृष्ठ {formatNumber(data.page)} / {formatNumber(data.totalPages)}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>पिछला</span>
              </button>
              <button
                type="button"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40"
              >
                <span>अगला</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
