import { useEffect, useRef, useState } from 'react';
import { Download, Gauge, Play, Square, Zap } from 'lucide-react';
import type {
  BenchmarkResult,
  BurstRecord,
  GeneratedApi,
  MethodChoice,
  OverviewStats,
  PortRoute,
  SchemaTemplate,
} from '../shared/types';
import { generateApiBatch, runLookupBenchmark } from '../lib/api';
import { formatCompact, formatNumber, formatTime, methodColorClass, SCHEMA_LABELS } from '../lib/format';
import { ThroughputChart } from './ThroughputChart';

interface GeneratorViewProps {
  overview: OverviewStats | null;
  ports: PortRoute[];
  onRefresh: () => Promise<void>;
  onInspectApi: (api: GeneratedApi) => void;
  onNotify: (msg: string) => void;
}

const PRESET_COUNTS = [1000, 2500, 5000, 10000, 25000];

export function GeneratorView({
  overview,
  ports,
  onRefresh,
  onInspectApi,
  onNotify,
}: GeneratorViewProps) {
  const [selectedPort, setSelectedPort] = useState('8080');
  const [countPerSec, setCountPerSec] = useState(5000);
  const [durationSec, setDurationSec] = useState(1);
  const [method, setMethod] = useState<MethodChoice>('MIXED');
  const [prefix, setPrefix] = useState('/api/v1');
  const [schema, setSchema] = useState<SchemaTemplate>('telemetry');

  const [generating, setGenerating] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamTicks, setStreamTicks] = useState(0);
  const [streamTotalCreated, setStreamTotalCreated] = useState(0);
  const [lastSample, setLastSample] = useState<GeneratedApi[]>([]);
  const [lastBurst, setLastBurst] = useState<BurstRecord | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const [benchmarking, setBenchmarking] = useState(false);
  const [error, setError] = useState('');

  const streamTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    return () => {
      if (streamTimerRef.current) clearInterval(streamTimerRef.current);
    };
  }, []);

  async function executeSingleBatch(): Promise<boolean> {
    if (inFlightRef.current) return false;
    const portNum = Number(selectedPort) || 8080;
    inFlightRef.current = true;
    try {
      const result = await generateApiBatch({
        port: portNum,
        count: Math.min(50_000, Math.max(1, countPerSec)),
        method,
        prefix: prefix.trim() || '/api/v1',
        schema,
      });
      setLastBurst(result.burst);
      setLastSample(result.sample);
      setStreamTotalCreated((prev) => prev + result.burst.count);
      await onRefresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'API बैच बनाने में त्रुटि आई।');
      return false;
    } finally {
      inFlightRef.current = false;
    }
  }

  async function handleRunBurst() {
    if (streaming) return;
    setError('');
    setGenerating(true);
    setStreamTotalCreated(0);
    setStreamTicks(0);

    try {
      let created = 0;
      for (let sec = 0; sec < durationSec; sec += 1) {
        const start = performance.now();
        const ok = await executeSingleBatch();
        if (!ok) break;
        created += countPerSec;
        setStreamTicks(sec + 1);
        if (sec < durationSec - 1) {
          const wait = Math.max(0, 1000 - (performance.now() - start));
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        }
      }
      if (created > 0) {
        onNotify(`${formatNumber(created)} नई लाइव API सफलतापूर्वक जनरेट हो गईं।`);
      }
    } finally {
      setGenerating(false);
    }
  }

  function handleToggleStream() {
    setError('');
    if (streaming) {
      if (streamTimerRef.current) {
        clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
      }
      setStreaming(false);
      onNotify('लाइव प्रति-सेकंड जनरेशन रोका गया।');
      return;
    }

    setStreaming(true);
    setStreamTotalCreated(0);
    setStreamTicks(0);
    void executeSingleBatch().then((ok) => {
      if (ok) setStreamTicks(1);
    });

    streamTimerRef.current = setInterval(() => {
      void executeSingleBatch().then((ok) => {
        if (ok) setStreamTicks((prev) => prev + 1);
        else {
          if (streamTimerRef.current) clearInterval(streamTimerRef.current);
          streamTimerRef.current = null;
          setStreaming(false);
        }
      });
    }, 1000);
  }

  async function handleBenchmark() {
    setError('');
    setBenchmarking(true);
    try {
      const res = await runLookupBenchmark(50_000);
      setBenchmark(res);
      onNotify(`O(1) रूटिंग बेंचमार्क पूरा: ${formatCompact(res.routesPerSec)} रूट्स/सेकंड।`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'बेंचमार्क चलाने में समस्या आई।');
    } finally {
      setBenchmarking(false);
    }
  }

  const recentBursts = overview?.recentBursts ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">प्रति सेकंड बल्क API जनरेटर</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            चंद मिलीसेकंड में हज़ारों कॉल करने योग्य लाइव API एंडपॉइंट और यूनिक API Keys बनाएं — O(1) मेमोरी राउटर द्वारा संचालित।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/export/openapi"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>OpenAPI 3.0</span>
          </a>
          <a
            href="/api/export/csv"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </a>
          <a
            href="/api/export/json"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>JSON</span>
          </a>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Control Workbench + Live Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-[#0F172A]">जनरेशन कॉन्फ़िगरेशन</h2>

          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="gen-port" className="mb-1.5 block text-xs font-medium text-[#334155]">
                  लक्ष्य पोर्ट
                </label>
                <input
                  id="gen-port"
                  list="port-suggestions"
                  type="number"
                  min={1}
                  max={65535}
                  value={selectedPort}
                  onChange={(e) => setSelectedPort(e.target.value)}
                  className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#0F172A]"
                />
                <datalist id="port-suggestions">
                  {ports.map((p) => (
                    <option key={p.id} value={p.port}>
                      {p.label}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="gen-prefix" className="mb-1.5 block text-xs font-medium text-[#334155]">
                  रूट प्रीफ़िक्स
                </label>
                <input
                  id="gen-prefix"
                  type="text"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="/api/v1"
                  className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm text-[#0F172A]"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="gen-count" className="text-xs font-medium text-[#334155]">
                  API प्रति सेकंड
                </label>
                <span className="font-mono text-xs font-semibold tabular-nums text-[#1D4ED8]">
                  {formatNumber(countPerSec)} API/sec
                </span>
              </div>
              <input
                id="gen-count"
                type="range"
                min={100}
                max={25000}
                step={100}
                value={countPerSec}
                onChange={(e) => setCountPerSec(Number(e.target.value))}
                className="w-full accent-[#1D4ED8]"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESET_COUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCountPerSec(preset)}
                    className={`rounded border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                      countPerSec === preset
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] font-medium text-[#1D4ED8]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1]'
                    }`}
                  >
                    {formatCompact(preset)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="gen-duration" className="mb-1.5 block text-xs font-medium text-[#334155]">
                  अवधि (बर्स्ट)
                </label>
                <select
                  id="gen-duration"
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs text-[#0F172A]"
                >
                  <option value={1}>1 सेकंड</option>
                  <option value={3}>3 सेकंड</option>
                  <option value={5}>5 सेकंड</option>
                  <option value={10}>10 सेकंड</option>
                </select>
              </div>

              <div>
                <label htmlFor="gen-method" className="mb-1.5 block text-xs font-medium text-[#334155]">
                  HTTP मेथड
                </label>
                <select
                  id="gen-method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as MethodChoice)}
                  className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-2 font-mono text-xs text-[#0F172A]"
                >
                  <option value="MIXED">MIXED</option>
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="DELETE">DELETE</option>
                </select>
              </div>

              <div>
                <label htmlFor="gen-schema" className="mb-1.5 block text-xs font-medium text-[#334155]">
                  डेटा स्कीमा
                </label>
                <select
                  id="gen-schema"
                  value={schema}
                  onChange={(e) => setSchema(e.target.value as SchemaTemplate)}
                  className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs text-[#0F172A]"
                >
                  {(Object.keys(SCHEMA_LABELS) as SchemaTemplate[]).map((key) => (
                    <option key={key} value={key}>
                      {SCHEMA_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2 sm:flex-row">
              <button
                type="button"
                onClick={handleRunBurst}
                disabled={generating || streaming}
                className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
              >
                <Zap className="h-4 w-4" />
                <span>
                  {generating
                    ? `जनरेट हो रहा है (${streamTicks}/${durationSec}s)...`
                    : `${formatNumber(countPerSec * durationSec)} API बनाएं`}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleStream}
                disabled={generating}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-60 ${
                  streaming
                    ? 'border-[#DC2626] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                    : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                {streaming ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                <span>{streaming ? 'स्ट्रीम रोकें' : 'लाइव स्ट्रीम'}</span>
              </button>
            </div>

            {(streaming || streamTotalCreated > 0) && (
              <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-3 text-xs text-[#475569]">
                <span>{streaming ? `लाइव चल रहा है · सेकंड ${streamTicks}` : `पिछला रन पूर्ण (${streamTicks}s)`}</span>
                <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                  +{formatNumber(streamTotalCreated)} API जोड़ी गईं
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Chart & Benchmark */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">वास्तविक जनरेशन थ्रूपुट</h2>
              {lastBurst && (
                <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-[#475569]">
                  <span>{formatNumber(lastBurst.count)} API</span>
                  <span aria-hidden="true">·</span>
                  <span>{lastBurst.elapsedMs} ms</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#15803D]">
                    {formatNumber(lastBurst.ratePerSec)} /sec
                  </span>
                </div>
              )}
            </div>
            <ThroughputChart bursts={recentBursts} />
          </div>

          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">O(1) राउटर स्पीड बेंचमार्क</h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  सर्वर पर 50,000 वास्तविक इन-मेमोरी रूट लुकअप चलाकर राउटिंग गति जांचें।
                </p>
              </div>
              <button
                type="button"
                onClick={handleBenchmark}
                disabled={benchmarking}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60"
              >
                <Gauge className="h-3.5 w-3.5" />
                <span>{benchmarking ? 'जाँच हो रही है...' : 'बेंचमार्क चलाएं'}</span>
              </button>
            </div>

            {benchmark && (
              <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#E2E8F0] pt-4 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-[#64748B]">रूट्स प्रति सेकंड</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F172A]">
                    {formatCompact(benchmark.routesPerSec)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">औसत लुकअप</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F172A]">
                    {benchmark.avgMicros} µs
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">कुल समय</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F172A]">
                    {benchmark.elapsedMs} ms
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">सक्रिय API पूल</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F172A]">
                    {formatNumber(benchmark.activePool)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Latest Batch Sample + Burst History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">ताज़ा जनरेट हुई API (नमूना)</h3>
            <span className="text-xs text-[#64748B]">क्लिक करके लाइव टेस्ट करें</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                  <th className="px-4 py-2.5 font-medium">मेथड</th>
                  <th className="px-4 py-2.5 font-medium">एंडपॉइंट पथ</th>
                  <th className="px-4 py-2.5 font-medium">API Key</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {lastSample.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-8 text-center text-[#64748B]">
                      नया बैच जनरेट करने के बाद यहाँ ताज़ा लाइव एंडपॉइंट दिखेंगे।
                    </td>
                  </tr>
                ) : (
                  lastSample.slice(0, 10).map((api) => (
                    <tr
                      key={api.id}
                      onClick={() => onInspectApi(api)}
                      className="cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                    >
                      <td className={`px-4 py-2.5 font-mono font-semibold ${methodColorClass(api.method)}`}>
                        {api.method}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#1D4ED8]">{api.path}</td>
                      <td className="px-4 py-2.5 font-mono text-[#64748B]">{api.apiKey}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white lg:col-span-5">
          <div className="border-b border-[#E2E8F0] px-4 py-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">हालिया जनरेशन लॉग</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                  <th className="px-4 py-2.5 font-medium">समय</th>
                  <th className="px-4 py-2.5 font-medium">पोर्ट</th>
                  <th className="px-4 py-2.5 text-right font-medium">संख्या</th>
                  <th className="px-4 py-2.5 text-right font-medium">गति</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] font-mono tabular-nums">
                {recentBursts.slice(0, 10).map((b) => (
                  <tr key={b.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-2.5 text-[#64748B]">{formatTime(b.timestamp)}</td>
                    <td className="px-4 py-2.5 text-[#0F172A]">:{b.port}</td>
                    <td className="px-4 py-2.5 text-right text-[#0F172A]">{formatNumber(b.count)}</td>
                    <td className="px-4 py-2.5 text-right text-[#15803D]">{formatCompact(b.ratePerSec)}/s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
