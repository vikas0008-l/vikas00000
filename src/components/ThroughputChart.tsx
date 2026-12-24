import type { BurstRecord } from '../shared/types';
import { formatCompact, formatNumber, formatTime } from '../lib/format';

interface ThroughputChartProps {
  bursts: BurstRecord[];
}

export function ThroughputChart({ bursts }: ThroughputChartProps) {
  const ordered = [...bursts].slice(0, 14).reverse();

  if (ordered.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-sm text-[#64748B]">
        अभी कोई API बैच नहीं चला है — ऊपर से पहला बैच जनरेट करें।
      </div>
    );
  }

  const maxRate = Math.max(...ordered.map((b) => b.ratePerSec), 1);

  return (
    <div className="w-full">
      <div className="mb-3 flex items-baseline justify-between gap-4 text-xs text-[#64748B]">
        <span>हालिया बैच गति (वास्तविक API प्रति सेकंड)</span>
        <span className="font-mono tabular-nums text-[#334155]">
          शीर्ष गति: {formatNumber(maxRate)} API/sec
        </span>
      </div>

      <div className="grid h-44 items-end gap-2 border-b border-[#E2E8F0] pb-2" style={{ gridTemplateColumns: `repeat(${ordered.length}, minmax(0, 1fr))` }}>
        {ordered.map((burst) => {
          const heightPct = Math.max(8, Math.round((burst.ratePerSec / maxRate) * 100));
          return (
            <div key={burst.id} className="group relative flex h-full flex-col justify-end">
              <div
                className="w-full rounded-t-sm bg-[#1D4ED8]/85 transition-opacity duration-150 group-hover:bg-[#1D4ED8]"
                style={{ height: `${heightPct}%` }}
                title={`${formatNumber(burst.count)} API · ${burst.elapsedMs}ms · ${formatNumber(burst.ratePerSec)} API/sec (पोर्ट ${burst.port})`}
              />
              <div className="pointer-events-none absolute -top-9 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded border border-[#E2E8F0] bg-[#0F172A] px-2 py-1 font-mono text-[11px] tabular-nums text-white shadow-sm group-hover:block">
                {formatCompact(burst.ratePerSec)}/s · {formatCompact(burst.count)}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#64748B]">
        <span>{formatTime(ordered[0]?.timestamp ?? null)}</span>
        <span>पोर्ट {ordered[ordered.length - 1]?.port} · अंतिम {ordered[ordered.length - 1]?.elapsedMs}ms</span>
        <span>{formatTime(ordered[ordered.length - 1]?.timestamp ?? null)}</span>
      </div>
    </div>
  );
}
