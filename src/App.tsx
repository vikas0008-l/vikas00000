import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  Copy,
  Database,
  Globe,
  LayoutDashboard,
  Menu,
  Plus,
  X,
  Zap,
} from 'lucide-react';
import type { GeneratedApi, OverviewStats, PortRoute, ResponseMode } from './shared/types';
import {
  createPortRoute,
  deletePortRoute,
  fetchOverview,
  generateApiBatch,
  updatePortRoute,
} from './lib/api';
import { copyText, formatCompact, formatNumber } from './lib/format';
import { ThroughputChart } from './components/ThroughputChart';
import { PortModal } from './components/PortModal';
import { InspectorDrawer } from './components/InspectorDrawer';
import { PortsView } from './components/PortsView';
import { GeneratorView } from './components/GeneratorView';
import { ExplorerView } from './components/ExplorerView';

type ViewKey = 'overview' | 'ports' | 'generator' | 'explorer';

const NAV_ITEMS: Array<{ key: ViewKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'overview', label: 'ओवरव्यू', icon: LayoutDashboard },
  { key: 'ports', label: 'पोर्ट और डोमेन', icon: Globe },
  { key: 'generator', label: 'API जनरेटर', icon: Zap },
  { key: 'explorer', label: 'API एक्सप्लोरर', icon: Database },
];

export default function App() {
  const [view, setView] = useState<ViewKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshToken, setRefreshToken] = useState(0);

  // Quick creator form on Overview
  const [quickPort, setQuickPort] = useState('3001');
  const [quickSlug, setQuickSlug] = useState('');
  const [quickLabel, setQuickLabel] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [quickResult, setQuickResult] = useState<PortRoute | null>(null);
  const [quickError, setQuickError] = useState('');

  // Quick 5K API burst
  const [quickBursting, setQuickBursting] = useState(false);

  // Modal & Inspector
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPort, setEditingPort] = useState<PortRoute | null>(null);
  const [inspectedPort, setInspectedPort] = useState<PortRoute | null>(null);
  const [inspectedApi, setInspectedApi] = useState<GeneratedApi | null>(null);

  // Feedback
  const [toast, setToast] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const loadOverview = useCallback(async () => {
    try {
      const data = await fetchOverview();
      setOverview(data);
      setLoadError('');
      setRefreshToken((n) => n + 1);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'सर्वर से डेटा लोड नहीं हो सका।');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleSavePortModal(input: {
    port: number;
    slug: string;
    label: string;
    responseMode: ResponseMode;
    customPayload: string;
    corsEnabled: boolean;
  }) {
    if (editingPort) {
      const updated = await updatePortRoute(editingPort.id, {
        label: input.label,
        responseMode: input.responseMode,
        customPayload: input.customPayload,
        corsEnabled: input.corsEnabled,
      });
      if (inspectedPort?.id === updated.id) setInspectedPort(updated);
      notify(`पोर्ट ${updated.port} की सेटिंग्स अपडेट की गईं।`);
    } else {
      const created = await createPortRoute(input);
      setQuickResult(created);
      notify(`पोर्ट ${created.port} का परमानेंट पब्लिक URL तैयार है।`);
    }
    await loadOverview();
  }

  async function handleQuickCreate(e: React.FormEvent) {
    e.preventDefault();
    setQuickError('');
    const numPort = Number(quickPort);
    if (!Number.isInteger(numPort) || numPort < 1 || numPort > 65535) {
      setQuickError('कृपया 1 से 65535 के बीच सही पोर्ट नंबर डालें।');
      return;
    }

    setQuickSubmitting(true);
    try {
      const slug = quickSlug.trim() || `app-${numPort}`;
      const label = quickLabel.trim() || `पोर्ट ${numPort} पब्लिक सेवा`;
      const created = await createPortRoute({
        port: numPort,
        slug,
        label,
        responseMode: 'json',
        corsEnabled: true,
        customPayload: JSON.stringify(
          { port: numPort, slug, message: 'PortSetu परमानेंट पब्लिक डोमेन सक्रिय है।' },
          null,
          2,
        ),
      });
      setQuickResult(created);
      setQuickSlug('');
      setQuickLabel('');
      notify(`पोर्ट ${numPort} का पब्लिक URL बन गया।`);
      await loadOverview();
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'URL बनाने में त्रुटि आई।');
    } finally {
      setQuickSubmitting(false);
    }
  }

  async function handleQuickBurst() {
    setQuickBursting(true);
    try {
      const targetPort = overview?.ports[0]?.port ?? 8080;
      const res = await generateApiBatch({
        port: targetPort,
        count: 5000,
        method: 'MIXED',
        prefix: '/api/v1',
        schema: 'telemetry',
      });
      notify(
        `${formatNumber(res.burst.count)} लाइव API सिर्फ ${res.burst.elapsedMs} ms में बनीं (${formatNumber(res.burst.ratePerSec)} API/sec)।`,
      );
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'बल्‍क API बनाने में त्रुटि आई।');
    } finally {
      setQuickBursting(false);
    }
  }

  async function handleTogglePort(route: PortRoute) {
    try {
      const updated = await updatePortRoute(route.id, { active: !route.active });
      if (inspectedPort?.id === updated.id) setInspectedPort(updated);
      notify(updated.active ? `पोर्ट ${updated.port} चालू किया गया।` : `पोर्ट ${updated.port} रोका गया।`);
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'अपडेट विफल रहा।');
    }
  }

  async function handleDeletePort(route: PortRoute) {
    try {
      await deletePortRoute(route.id);
      if (inspectedPort?.id === route.id) setInspectedPort(null);
      notify(`पोर्ट ${route.port} हटाया गया।`);
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'हटाने में समस्या आई।');
    }
  }

  async function handleCopy(id: string, text: string) {
    const ok = await copyText(text);
    if (ok) {
      setCopiedId(id);
      notify('URL कॉपी हो गया।');
      setTimeout(() => setCopiedId(null), 1500);
    }
  }

  const activeNavLabel = NAV_ITEMS.find((n) => n.key === view)?.label ?? 'ओवरव्यू';
  const ports = overview?.ports ?? [];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-14 items-center justify-between border-b border-[#E2E8F0] px-5">
        <button
          type="button"
          onClick={() => {
            setView('overview');
            setMobileMenuOpen(false);
          }}
          className="text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap"
        >
          PortSetu
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded p-1 text-[#64748B] lg:hidden"
          aria-label="मेनू बंद करें"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 p-3" aria-label="मुख्य नेविगेशन">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const active = view === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setView(key);
                setMobileMenuOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[#E2E8F0] p-4">
        <div className="text-[11px] font-medium text-[#64748B]">पब्लिक डोमेन बेस</div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="truncate font-mono text-xs text-[#0F172A]" title={overview?.baseUrl}>
            {overview?.baseUrl ? overview.baseUrl.replace(/^https?:\/\//, '') : '—'}
          </span>
          {overview?.baseUrl && (
            <button
              type="button"
              onClick={() => handleCopy('base', overview.baseUrl)}
              className="shrink-0 rounded p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label="बेस URL कॉपी करें"
            >
              {copiedId === 'base' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
        <div className="mt-2 font-mono text-[11px] tabular-nums text-[#64748B]">
          मेमोरी: {overview?.memoryMb ?? 0} MB · क्षमता {formatCompact(overview?.maxApiCapacity ?? 250000)}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-[#E2E8F0] bg-white lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 border-r border-[#E2E8F0] bg-white shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="मेनू बंद करें"
            className="flex-1 bg-[#0F172A]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: single row, contextual breadcrumb + 1 primary action */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded p-1.5 text-[#475569] hover:bg-[#F1F5F9] lg:hidden"
              aria-label="मेनू खोलें"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-[#64748B] sm:inline whitespace-nowrap">PortSetu</span>
              <span className="hidden text-[#CBD5E1] sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-[#0F172A] whitespace-nowrap">{activeNavLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingPort(null);
              setModalOpen(true);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>नया पोर्ट जोड़ें</span>
          </button>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 lg:px-8 lg:py-8">
          {loadError && (
            <div className="mb-5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
              {loadError}
            </div>
          )}

          {view === 'overview' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
                  पोर्ट से पब्लिक डोमेन URL और तेज़ API इंजन
                </h1>
                <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#64748B]">
                  किसी भी पोर्ट नंबर को स्थायी पब्लिक HTTPS URL दें और एक सेकंड में हज़ारों कॉल करने योग्य API एंडपॉइंट तैयार करें।
                </p>
              </div>

              {/* Clean 4-column KPI strip (flat, single border container with hairlines) */}
              <div className="grid grid-cols-2 divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0] bg-white md:grid-cols-4 md:divide-x md:divide-y-0">
                <div className="p-5">
                  <div className="text-xs font-medium text-[#64748B]">सक्रिय पोर्ट डोमेन</div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F172A]">
                    {loading ? '—' : formatNumber(overview?.activePorts ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-[#64748B] tabular-nums">
                    कुल {formatNumber(overview?.totalPorts ?? 0)} मैपिंग्स
                  </div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-[#64748B]">लाइव API पूल</div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F172A]">
                    {loading ? '—' : formatCompact(overview?.totalApisActive ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-[#64748B] tabular-nums">
                    कुल {formatCompact(overview?.totalApisCreatedLifetime ?? 0)} जनरेट हुईं
                  </div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-[#64748B]">शीर्ष गति (मापी गई)</div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#15803D]">
                    {loading ? '—' : formatCompact(overview?.peakRatePerSec ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-[#64748B]">API प्रति सेकंड</div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-[#64748B]">कुल HTTP हिट्स</div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F172A]">
                    {loading ? '—' : formatNumber(overview?.totalRequestsServed ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-[#64748B]">पोर्ट व लाइव API पर</div>
                </div>
              </div>

              {/* Primary Workspace Split: Quick Port URL Creator + Throughput Chart */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="rounded-lg border border-[#E2E8F0] bg-white p-5 lg:col-span-5">
                  <h2 className="text-sm font-semibold text-[#0F172A]">त्वरित पोर्ट पब्लिक URL बनाएं</h2>
                  <p className="mt-1 text-xs text-[#64748B]">
                    पोर्ट नंबर दर्ज करें और तुरंत परमानेंट पब्लिक URL प्राप्त करें।
                  </p>

                  <form onSubmit={handleQuickCreate} className="mt-4 space-y-3.5">
                    {quickError && (
                      <div className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                        {quickError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="quick-port" className="mb-1 block text-xs font-medium text-[#334155]">
                          पोर्ट नंबर
                        </label>
                        <input
                          id="quick-port"
                          type="number"
                          min={1}
                          max={65535}
                          required
                          value={quickPort}
                          onChange={(e) => setQuickPort(e.target.value)}
                          placeholder="8080"
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#0F172A]"
                        />
                      </div>

                      <div>
                        <label htmlFor="quick-slug" className="mb-1 block text-xs font-medium text-[#334155]">
                          स्लग (वैकल्पिक)
                        </label>
                        <input
                          id="quick-slug"
                          type="text"
                          value={quickSlug}
                          onChange={(e) => setQuickSlug(e.target.value)}
                          placeholder="my-service"
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm text-[#0F172A]"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="quick-label" className="mb-1 block text-xs font-medium text-[#334155]">
                        सेवा विवरण (वैकल्पिक)
                      </label>
                      <input
                        id="quick-label"
                        type="text"
                        value={quickLabel}
                        onChange={(e) => setQuickLabel(e.target.value)}
                        placeholder="उदा. मेन बैकएंड सर्वर"
                        className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={quickSubmitting}
                      className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
                    >
                      <span>{quickSubmitting ? 'बन रहा है...' : 'परमानेंट URL बनाएं'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>

                  {quickResult && (
                    <div className="mt-4 border-t border-[#E2E8F0] pt-4">
                      <div className="text-xs font-medium text-[#15803D]">
                        पोर्ट :{quickResult.port} का पब्लिक URL तैयार है
                      </div>
                      <div className="mt-2 flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                        <code className="min-w-0 flex-1 truncate font-mono text-xs text-[#0F172A]">
                          {quickResult.publicUrl}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy('quick', quickResult.publicUrl || '')}
                          className="shrink-0 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
                        >
                          {copiedId === 'quick' ? 'कॉपी हुआ' : 'कॉपी'}
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                <section className="flex flex-col justify-between rounded-lg border border-[#E2E8F0] bg-white p-5 lg:col-span-7">
                  <div>
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-semibold text-[#0F172A]">प्रति सेकंड API जनरेशन</h2>
                        <p className="mt-0.5 text-xs text-[#64748B]">
                          तुरंत 5,000 लाइव API बनाएं या विस्तृत कंट्रोल के लिए जनरेटर खोलें।
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleQuickBurst}
                          disabled={quickBursting}
                          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60"
                        >
                          <Zap className="h-3.5 w-3.5 text-[#1D4ED8]" />
                          <span>{quickBursting ? 'बन रहा है...' : '+5,000 API'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setView('generator')}
                          className="whitespace-nowrap shrink-0 text-xs font-medium text-[#1D4ED8] hover:underline"
                        >
                          पूरा जनरेटर
                        </button>
                      </div>
                    </div>

                    <ThroughputChart bursts={overview?.recentBursts ?? []} />
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-3 text-xs text-[#64748B]">
                    <span className="inline-flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5" />
                      <span>अंतिम बैच: {formatNumber(overview?.lastBurstRatePerSec ?? 0)} API/sec</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setView('explorer')}
                      className="font-medium text-[#1D4ED8] hover:underline"
                    >
                      API एक्सप्लोरर में देखें
                    </button>
                  </div>
                </section>
              </div>

              {/* Recent Mapped Ports */}
              <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-[#0F172A]">सक्रिय पोर्ट मैपिंग्स</h2>
                  <button
                    type="button"
                    onClick={() => setView('ports')}
                    className="text-xs font-medium text-[#1D4ED8] hover:underline"
                  >
                    सभी देखें ({ports.length})
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                        <th className="px-5 py-2.5">पोर्ट</th>
                        <th className="px-5 py-2.5">सेवा</th>
                        <th className="px-5 py-2.5">परमानेंट पब्लिक URL</th>
                        <th className="px-5 py-2.5 text-right">हिट्स</th>
                        <th className="px-5 py-2.5 text-right">एक्शन</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {ports.slice(0, 6).map((route) => (
                        <tr key={route.id} className="transition-colors hover:bg-[#F8FAFC]">
                          <td className="px-5 py-3 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                            :{route.port}
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-medium text-[#0F172A]">{route.label}</div>
                            <div className="text-xs text-[#64748B]">
                              {route.active ? 'सक्रिय' : 'रोका गया'} · <span className="font-mono">{route.slug}</span>
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex max-w-sm items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedApi(null);
                                  setInspectedPort(route);
                                }}
                                className="truncate font-mono text-xs text-[#1D4ED8] hover:underline"
                                title={route.publicUrl}
                              >
                                {route.publicUrl}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(route.id, route.publicUrl || '')}
                                className="shrink-0 rounded p-1 text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                                aria-label="URL कॉपी करें"
                              >
                                {copiedId === route.id ? (
                                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#334155]">
                            {formatNumber(route.hits)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedApi(null);
                                setInspectedPort(route);
                              }}
                              className="whitespace-nowrap rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
                            >
                              टेस्ट व टनल
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {view === 'ports' && (
            <PortsView
              ports={ports}
              loading={loading}
              onAddNew={() => {
                setEditingPort(null);
                setModalOpen(true);
              }}
              onEdit={(route) => {
                setEditingPort(route);
                setModalOpen(true);
              }}
              onInspect={(route) => {
                setInspectedApi(null);
                setInspectedPort(route);
              }}
              onToggleActive={handleTogglePort}
              onDelete={handleDeletePort}
              onNotify={notify}
            />
          )}

          {view === 'generator' && (
            <GeneratorView
              overview={overview}
              ports={ports}
              onRefresh={loadOverview}
              onInspectApi={(api) => {
                setInspectedPort(null);
                setInspectedApi(api);
              }}
              onNotify={notify}
            />
          )}

          {view === 'explorer' && (
            <ExplorerView
              ports={ports}
              refreshToken={refreshToken}
              onInspectApi={(api) => {
                setInspectedPort(null);
                setInspectedApi(api);
              }}
              onAfterMutate={loadOverview}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <PortModal
        open={modalOpen}
        editing={editingPort}
        onClose={() => {
          setModalOpen(false);
          setEditingPort(null);
        }}
        onSave={handleSavePortModal}
      />

      <InspectorDrawer
        selectedPort={inspectedPort}
        selectedApi={inspectedApi}
        onClose={() => {
          setInspectedPort(null);
          setInspectedApi(null);
        }}
        onNotify={notify}
        onRefresh={() => {
          void loadOverview();
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 rounded-md border border-[#1E293B] bg-[#0F172A] px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
