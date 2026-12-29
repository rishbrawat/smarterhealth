import { useId, useMemo, useState } from 'react';
import { BarChart3, LineChart, PieChart } from 'lucide-react';
import type { CopilotChart } from '../types';

const PALETTE = [
  '#2F9E72',
  '#4A8FE7',
  '#D99036',
  '#8B6CE8',
  '#D46A6A',
  '#3DA5A8',
  '#7A8B99',
];

function formatValue(val: number, unit?: string | null): string {
  const safe = Number.isFinite(val) ? val : 0;
  if (unit?.toUpperCase() === 'USD' || unit === '$') {
    return `$${Math.round(safe).toLocaleString('en-US')}`;
  }
  if (unit?.toUpperCase() === 'INR' || unit === '₹') {
    return `₹${Math.round(safe).toLocaleString('en-IN')}`;
  }
  if (Math.abs(safe) >= 1000) {
    return Math.round(safe).toLocaleString('en-US');
  }
  return Number.isInteger(safe) ? String(safe) : safe.toFixed(1);
}

function formatCompact(val: number, unit?: string | null): string {
  const prefix = unit?.toUpperCase() === 'USD' || unit === '$' ? '$' : unit?.toUpperCase() === 'INR' || unit === '₹' ? '₹' : '';
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${prefix}${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1_000) return `${prefix}${(val / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${prefix}${Number.isInteger(val) ? val : val.toFixed(1)}`;
}

function getNiceMax(maxVal: number): number {
  if (maxVal <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const normalized = maxVal / magnitude;
  if (normalized <= 1) return magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 2.5) return 2.5 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

function truncateLabel(label: string, maxLen = 14): string {
  return label.length > maxLen ? `${label.slice(0, maxLen - 1)}…` : label;
}

export function AiChartCard({ chart }: { chart: CopilotChart }) {
  const gradId = useId().replace(/:/g, '');
  const [hovered, setHovered] = useState<number | null>(null);
  const [chartType, setChartType] = useState<'bar' | 'line' | 'pie'>(chart.type);

  const count = Math.min(chart.labels.length, chart.values.length);
  const labels = useMemo(() => chart.labels.slice(0, count), [chart.labels, count]);
  const values = useMemo(
    () => chart.values.slice(0, count).map((v) => (Number.isFinite(v) ? v : 0)),
    [chart.values, count]
  );

  const rawMax = Math.max(...values, 0);
  const niceMax = useMemo(() => getNiceMax(rawMax), [rawMax]);
  const total = useMemo(() => values.reduce((s, v) => s + Math.max(0, v), 0), [values]);

  if (count === 0) return null;

  // Single data point -> clean KPI stat card instead of an awkward 1-bar stripe
  if (count === 1) {
    return (
      <div className="rounded-lg border border-[var(--rule)] bg-[var(--surface)] px-4 py-3.5 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-[var(--ink-muted)] truncate">
            {chart.title}
          </div>
          <div className="text-xs text-[var(--ink-secondary)] mt-0.5 truncate">
            {labels[0]}
            {chart.subtitle ? ` · ${chart.subtitle}` : ''}
          </div>
        </div>
        <div className="font-[var(--font-display)] text-2xl font-medium tabular-nums text-[var(--ink)] shrink-0">
          {formatValue(values[0], chart.unit)}
        </div>
      </div>
    );
  }

  const canSwitch = count >= 2 && count <= 8;
  const activeType = chartType;
  const useHorizontalBars = activeType === 'bar' && count > 7;

  return (
    <div className="rounded-lg border border-[var(--rule)] bg-[var(--surface)] p-4 space-y-3.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-[var(--ink)] truncate">{chart.title}</h4>
          {chart.subtitle && (
            <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 truncate">{chart.subtitle}</p>
          )}
        </div>

        {canSwitch && (
          <div className="inline-flex items-center p-0.5 rounded-md border border-[var(--rule)] bg-[var(--canvas)] shrink-0">
            {(
              [
                { id: 'bar', icon: BarChart3, label: 'Bar chart' },
                { id: 'line', icon: LineChart, label: 'Line chart' },
                { id: 'pie', icon: PieChart, label: 'Donut chart' },
              ] as const
            ).map(({ id, icon: Icon, label }) => {
              const selected = activeType === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setHovered(null);
                    setChartType(id);
                  }}
                  title={label}
                  aria-label={label}
                  className={`p-1 rounded-[4px] transition-colors ${
                    selected
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-secondary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Vertical Column Bar Chart (2-7 items) */}
      {activeType === 'bar' && !useHorizontalBars && (
        <div className="pt-2">
          <div className="flex items-stretch gap-2.5">
            {/* Y-axis ticks */}
            <div
              aria-hidden="true"
              className="flex flex-col justify-between items-end h-44 shrink-0 text-[10px] font-mono tabular-nums text-[var(--ink-muted)] leading-none select-none pb-0.5"
            >
              <span>{formatCompact(niceMax, chart.unit)}</span>
              <span>{formatCompact(niceMax / 2, chart.unit)}</span>
              <span>0</span>
            </div>

            {/* Plot area */}
            <div className="flex-1 min-w-0">
              <div className="relative h-44">
                {/* Gridlines */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex flex-col justify-between"
                >
                  <div className="w-full border-t border-dashed border-[var(--rule)]" />
                  <div className="w-full border-t border-dashed border-[var(--rule)]" />
                  <div className="w-full border-t border-[var(--rule-strong)]" />
                </div>

                {/* Columns */}
                <div
                  className="relative h-full grid items-end gap-2 sm:gap-4 px-2 sm:px-4"
                  style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
                >
                  {labels.map((label, i) => {
                    const pct = Math.max(3, (Math.max(0, values[i]) / niceMax) * 100);
                    const color = PALETTE[i % PALETTE.length];
                    const isHovered = hovered === i;
                    return (
                      <div
                        key={`${label}-${i}`}
                        onMouseEnter={() => setHovered(i)}
                        onMouseLeave={() => setHovered(null)}
                        className="relative h-full flex flex-col items-center justify-end group"
                      >
                        {/* Value label above bar */}
                        <span
                          className={`mb-1.5 text-[10px] font-mono tabular-nums transition-opacity ${
                            isHovered
                              ? 'text-[var(--ink)] font-semibold opacity-100'
                              : 'text-[var(--ink-muted)] opacity-85'
                          }`}
                        >
                          {formatCompact(values[i], chart.unit)}
                        </span>

                        {/* Tooltip */}
                        {isHovered && (
                          <div className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-md bg-[var(--ink)] text-[var(--surface)] text-[10px] font-mono whitespace-nowrap shadow-md">
                            {label}: {formatValue(values[i], chart.unit)}
                          </div>
                        )}

                        <div
                          className="w-full max-w-[48px] rounded-t-[4px] transition-all duration-200"
                          style={{
                            height: `${pct}%`,
                            background: `linear-gradient(180deg, ${color} 0%, ${color}CC 100%)`,
                            opacity: hovered === null || isHovered ? 1 : 0.4,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* X-axis labels */}
              <div
                className="grid gap-2 sm:gap-4 px-2 sm:px-4 mt-2"
                style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
              >
                {labels.map((label, i) => (
                  <div
                    key={`${label}-lbl-${i}`}
                    title={label}
                    className={`text-center text-[10.5px] truncate transition-colors ${
                      hovered === i ? 'text-[var(--ink)] font-medium' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {truncateLabel(label, count > 5 ? 10 : 14)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Horizontal Ranked Bars (8+ items) */}
      {activeType === 'bar' && useHorizontalBars && (
        <div className="space-y-2.5 pt-1">
          {labels.map((label, i) => {
            const pct = Math.max(2, (Math.max(0, values[i]) / niceMax) * 100);
            const active = hovered === i;
            return (
              <div
                key={`${label}-${i}`}
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
                className="grid grid-cols-[minmax(80px,130px)_1fr_auto] items-center gap-3 text-[11px]"
              >
                <span className="text-[var(--ink-secondary)] truncate" title={label}>
                  {label}
                </span>
                <div className="h-2 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: PALETTE[i % PALETTE.length],
                      opacity: hovered === null || active ? 1 : 0.4,
                    }}
                  />
                </div>
                <span className="font-mono tabular-nums text-[var(--ink)] font-medium min-w-[48px] text-right">
                  {formatValue(values[i], chart.unit)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Smooth Area / Line Chart */}
      {activeType === 'line' && (
        <div className="pt-1">
          {(() => {
            const width = 420;
            const height = 165;
            const padL = 44;
            const padR = 18;
            const padT = 18;
            const padB = 28;
            const plotW = width - padL - padR;
            const plotH = height - padT - padB;

            const pts = values.map((v, i) => ({
              x: count === 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW,
              y: padT + plotH - (Math.max(0, v) / niceMax) * plotH,
            }));

            const linePath = buildSmoothPath(pts);
            const areaPath =
              pts.length > 0
                ? `${linePath} L ${pts[pts.length - 1].x} ${padT + plotH} L ${pts[0].x} ${padT + plotH} Z`
                : '';

            const color = PALETTE[0];

            return (
              <div className="relative">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="w-full h-44 overflow-visible"
                  role="img"
                  aria-label={chart.title}
                >
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity="0.28" />
                      <stop offset="100%" stopColor={color} stopOpacity="0.02" />
                    </linearGradient>
                  </defs>

                  {[0, 0.5, 1].map((t) => {
                    const y = padT + plotH - t * plotH;
                    return (
                      <g key={t}>
                        <line
                          x1={padL}
                          x2={width - padR}
                          y1={y}
                          y2={y}
                          stroke="currentColor"
                          strokeOpacity={t === 0 ? 0.18 : 0.08}
                          strokeDasharray={t === 0 ? undefined : '3 4'}
                        />
                        <text
                          x={padL - 8}
                          y={y}
                          textAnchor="end"
                          dominantBaseline="central"
                          className="fill-[var(--ink-muted)] text-[10px] font-mono"
                        >
                          {formatCompact(niceMax * t, chart.unit)}
                        </text>
                      </g>
                    );
                  })}

                  <path d={areaPath} fill={`url(#${gradId})`} />
                  <path
                    d={linePath}
                    fill="none"
                    stroke={color}
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {pts.map((pt, i) => {
                    const isHovered = hovered === i;
                    return (
                      <g
                        key={`${labels[i]}-${i}`}
                        onMouseEnter={() => setHovered(i)}
                        onMouseLeave={() => setHovered(null)}
                        className="cursor-pointer"
                      >
                        {isHovered && (
                          <line
                            x1={pt.x}
                            x2={pt.x}
                            y1={padT}
                            y2={padT + plotH}
                            stroke={color}
                            strokeOpacity={0.35}
                            strokeDasharray="2 3"
                          />
                        )}
                        <circle cx={pt.x} cy={pt.y} r="10" fill="transparent" />
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isHovered ? 5 : 3.5}
                          fill="var(--surface)"
                          stroke={color}
                          strokeWidth={isHovered ? 2.5 : 2}
                        />
                        <text
                          x={pt.x}
                          y={height - 8}
                          textAnchor="middle"
                          className="fill-[var(--ink-muted)] text-[10px]"
                        >
                          {truncateLabel(labels[i], 11)}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {hovered !== null && (
                  <div className="mt-1 flex items-center justify-between text-[11px] px-2 py-1 rounded-sm bg-[var(--canvas)] border border-[var(--rule)]">
                    <span className="text-[var(--ink-secondary)]">{labels[hovered]}</span>
                    <span className="font-mono font-semibold text-[var(--ink)]">
                      {formatValue(values[hovered], chart.unit)}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Donut Chart */}
      {activeType === 'pie' && (
        <div className="flex flex-col sm:flex-row items-center gap-5 pt-1">
          <div className="relative w-32 h-32 shrink-0">
            <svg viewBox="0 0 120 120" className="w-full h-full" role="img" aria-label={chart.title}>
              {(() => {
                const safeTotal = total || 1;
                const r = 46;
                const circ = 2 * Math.PI * r;
                const gap = count > 1 ? 2.2 : 0;
                let cumulative = 0;

                return values.map((v, i) => {
                  const frac = Math.max(0, v) / safeTotal;
                  const dash = Math.max(0, frac * circ - gap);
                  const offset = -cumulative * circ;
                  cumulative += frac;
                  const isHovered = hovered === i;
                  return (
                    <circle
                      key={`${labels[i]}-${i}`}
                      cx="60"
                      cy="60"
                      r={r}
                      fill="transparent"
                      stroke={PALETTE[i % PALETTE.length]}
                      strokeWidth={isHovered ? 16 : 13}
                      strokeDasharray={`${dash} ${circ}`}
                      strokeDashoffset={offset}
                      transform="rotate(-90 60 60)"
                      opacity={hovered === null || isHovered ? 1 : 0.35}
                      onMouseEnter={() => setHovered(i)}
                      onMouseLeave={() => setHovered(null)}
                      className="transition-all duration-150 cursor-pointer"
                    />
                  );
                });
              })()}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
              <span className="font-mono text-sm font-semibold tabular-nums text-[var(--ink)] leading-tight">
                {hovered !== null
                  ? `${Math.round((Math.max(0, values[hovered]) / (total || 1)) * 100)}%`
                  : formatCompact(total, chart.unit)}
              </span>
              <span className="text-[9.5px] text-[var(--ink-muted)] truncate max-w-full mt-0.5">
                {hovered !== null ? truncateLabel(labels[hovered], 10) : 'Total'}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-2 min-w-0">
            {labels.map((label, i) => {
              const share = Math.round((Math.max(0, values[i]) / (total || 1)) * 100);
              const isHovered = hovered === i;
              return (
                <div
                  key={`${label}-${i}`}
                  onMouseEnter={() => setHovered(i)}
                  onMouseLeave={() => setHovered(null)}
                  className={`flex items-center justify-between gap-3 px-2 py-1 rounded-sm text-[11.5px] transition-colors cursor-default ${
                    isHovered ? 'bg-[var(--surface-hover)]' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                      style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                    />
                    <span className="truncate text-[var(--ink-secondary)]" title={label}>
                      {label}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2 font-mono tabular-nums shrink-0">
                    <span className="text-[var(--ink-muted)] text-[10px]">{share}%</span>
                    <span className="text-[var(--ink)] font-medium">
                      {formatValue(values[i], chart.unit)}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
