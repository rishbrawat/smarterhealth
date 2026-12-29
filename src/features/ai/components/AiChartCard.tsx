import { useState } from 'react';
import type { CopilotChart } from '../types';

const PALETTE = [
  '#1f6f54',
  '#2d8a68',
  '#3f7cac',
  '#c97a2b',
  '#8b5cf6',
  '#b45353',
  '#475569',
];

function formatValue(val: number, unit?: string | null): string {
  if (unit?.toUpperCase() === 'USD' || unit === '$') {
    return `$${Math.round(val).toLocaleString('en-US')}`;
  }
  if (unit?.toUpperCase() === 'INR' || unit === '₹') {
    return `₹${Math.round(val).toLocaleString('en-IN')}`;
  }
  if (Math.abs(val) >= 1000) {
    return Math.round(val).toLocaleString('en-US');
  }
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

export function AiChartCard({ chart }: { chart: CopilotChart }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const count = Math.min(chart.labels.length, chart.values.length);
  const labels = chart.labels.slice(0, count);
  const values = chart.values.slice(0, count).map((v) => (Number.isFinite(v) ? v : 0));
  const maxVal = Math.max(...values, 1);
  const total = values.reduce((s, v) => s + Math.max(0, v), 0) || 1;

  if (count === 0) return null;

  return (
    <div className="rounded-md border border-[var(--rule)] bg-[var(--canvas)] p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-[var(--ink)]">{chart.title}</h4>
          {chart.subtitle && (
            <p className="text-[11px] text-[var(--ink-muted)]">{chart.subtitle}</p>
          )}
        </div>
        <span className="px-1.5 py-0.5 rounded-sm bg-[var(--surface-subtle)] text-[10px] font-mono uppercase text-[var(--ink-muted)]">
          {chart.type}
        </span>
      </div>

      {chart.type === 'bar' && (
        <div className="space-y-2 pt-1">
          {labels.map((label, i) => {
            const pct = Math.max(2, (Math.max(0, values[i]) / maxVal) * 100);
            const active = hovered === i;
            return (
              <div
                key={`${label}-${i}`}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
                className="space-y-1"
              >
                <div className="flex items-center justify-between text-[11px] gap-2">
                  <span className="text-[var(--ink-secondary)] truncate">{label}</span>
                  <span className="font-mono tabular-nums font-medium text-[var(--ink)] shrink-0">
                    {formatValue(values[i], chart.unit)}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-sm bg-[var(--surface-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-sm transition-all duration-200"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: PALETTE[i % PALETTE.length],
                      opacity: hovered === null || active ? 1 : 0.45,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {chart.type === 'line' && (
        <div className="pt-1">
          <svg viewBox="0 0 320 120" className="w-full h-32 overflow-visible" role="img" aria-label={chart.title}>
            {[0, 0.5, 1].map((t) => {
              const y = 100 - t * 80;
              return (
                <line
                  key={t}
                  x1="16"
                  x2="304"
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.1}
                  strokeDasharray="3 3"
                />
              );
            })}
            <polyline
              fill="none"
              stroke={PALETTE[0]}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={values
                .map((v, i) => {
                  const x = count === 1 ? 160 : 16 + (i / (count - 1)) * 288;
                  const y = 100 - (Math.max(0, v) / maxVal) * 80;
                  return `${x},${y}`;
                })
                .join(' ')}
            />
            {values.map((v, i) => {
              const x = count === 1 ? 160 : 16 + (i / (count - 1)) * 288;
              const y = 100 - (Math.max(0, v) / maxVal) * 80;
              return (
                <g
                  key={`${labels[i]}-${i}`}
                  onMouseEnter={() => setHovered(i)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <circle cx={x} cy={y} r={hovered === i ? 5 : 3.5} fill={PALETTE[0]} />
                  <text
                    x={x}
                    y={114}
                    textAnchor="middle"
                    className="fill-[var(--ink-muted)] text-[9px]"
                  >
                    {labels[i].slice(0, 8)}
                  </text>
                </g>
              );
            })}
          </svg>
          {hovered !== null && (
            <div className="text-[11px] text-center text-[var(--ink-secondary)] font-mono">
              {labels[hovered]}: {formatValue(values[hovered], chart.unit)}
            </div>
          )}
        </div>
      )}

      {chart.type === 'pie' && (
        <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
          <svg viewBox="0 0 120 120" className="w-28 h-28 shrink-0" role="img" aria-label={chart.title}>
            {(() => {
              let cumulative = 0;
              const r = 44;
              const circ = 2 * Math.PI * r;
              return values.map((v, i) => {
                const frac = Math.max(0, v) / total;
                const dash = frac * circ;
                const offset = -cumulative * circ;
                cumulative += frac;
                return (
                  <circle
                    key={`${labels[i]}-${i}`}
                    cx="60"
                    cy="60"
                    r={r}
                    fill="transparent"
                    stroke={PALETTE[i % PALETTE.length]}
                    strokeWidth={hovered === i ? 20 : 16}
                    strokeDasharray={`${dash} ${circ}`}
                    strokeDashoffset={offset}
                    transform="rotate(-90 60 60)"
                    opacity={hovered === null || hovered === i ? 1 : 0.45}
                    onMouseEnter={() => setHovered(i)}
                    onMouseLeave={() => setHovered(null)}
                    className="transition-all duration-150"
                  />
                );
              });
            })()}
            <text
              x="60"
              y="60"
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-[var(--ink)] text-[11px] font-mono font-semibold"
            >
              {hovered !== null
                ? `${Math.round((Math.max(0, values[hovered]) / total) * 100)}%`
                : formatValue(total, chart.unit)}
            </text>
          </svg>
          <div className="flex-1 w-full space-y-1.5 min-w-0">
            {labels.map((label, i) => (
              <div
                key={`${label}-${i}`}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
                className="flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                  />
                  <span className="truncate text-[var(--ink-secondary)]">{label}</span>
                </span>
                <span className="font-mono tabular-nums text-[var(--ink)] shrink-0">
                  {formatValue(values[i], chart.unit)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
