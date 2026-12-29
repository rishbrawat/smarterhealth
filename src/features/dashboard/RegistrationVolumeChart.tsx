import { memo } from 'react';
import type { DailyTrendPoint } from '../../shared/types/healthcare';
import { formatEditorialDate, formatWeekdayShort } from '../../shared/utils/formatters';

export const RegistrationVolumeChart = memo(function RegistrationVolumeChart({
  trend,
}: {
  trend: DailyTrendPoint[];
}) {
  const peak = Math.max(1, ...trend.map((pt) => pt.totalCount));
  const midValue = peak / 2;
  const midLabel = Number.isInteger(midValue) ? String(midValue) : midValue.toFixed(1);

  return (
    <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 sm:p-7">
      <div className="pb-5 border-b border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium text-[var(--ink)]">Seven-Day Registration Volume</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Daily patient registrations by AI Registration vs. Manual Entry.
          </p>
        </div>
        <div className="flex items-center gap-5 text-xs text-[var(--ink-secondary)]">
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 bg-[var(--accent-cta)] inline-block rounded-[1px]" />
            AI Registration
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 bg-[var(--chart-manual)] inline-block rounded-[1px]" />
            Manual Entry
          </span>
        </div>
      </div>

      <div className="mt-8 flex items-stretch gap-3 sm:gap-4">
        {/* Y-axis label column */}
        <div
          aria-hidden="true"
          className="flex flex-col justify-between items-end pr-1 h-40 shrink-0 text-[11px] font-mono tabular-nums text-[var(--ink-muted)] leading-none select-none"
        >
          <span>{peak}</span>
          <span>{midLabel}</span>
          <span>0</span>
        </div>

        {/* Plot area + X-axis labels */}
        <div className="flex-1 min-w-0">
          <div className="relative h-40">
            {/* Horizontal subtle gridlines */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col justify-between"
            >
              <div className="w-full border-t border-dashed border-[var(--rule)]" />
              <div className="w-full border-t border-dashed border-[var(--rule)]" />
              <div className="w-full border-t border-[var(--rule)]" />
            </div>

            {/* Bars */}
            <div className="relative grid grid-cols-7 gap-2 sm:gap-4 h-full items-end px-1 sm:px-2">
              {trend.map((point) => {
                const aiHeight = (point.aiCount / peak) * 100;
                const manualHeight = (point.manualCount / peak) * 100;
                return (
                  <div
                    key={point.date}
                    tabIndex={0}
                    aria-label={`${formatEditorialDate(point.date)}: ${point.aiCount} AI, ${point.manualCount} Manual, ${point.totalCount} Total`}
                    className="group relative flex flex-col items-center justify-end h-full outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded-sm"
                  >
                    {/* Instant pure-Tailwind hover tooltip */}
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 z-20 w-40 rounded-md border border-[var(--rule)] bg-[var(--ink)] text-[var(--surface)] px-3 py-2 shadow-md opacity-0 translate-y-1 transition-all duration-75 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0"
                    >
                      <div className="text-[11px] font-medium border-b border-white/15 pb-1 mb-1.5 whitespace-nowrap">
                        {formatEditorialDate(point.date)}
                      </div>
                      <dl className="space-y-1 text-[11px] font-mono tabular-nums">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="inline-flex items-center gap-1.5 opacity-80">
                            <span className="w-1.5 h-1.5 rounded-[1px] bg-[var(--accent-cta)]" />
                            AI
                          </dt>
                          <dd>{point.aiCount}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="inline-flex items-center gap-1.5 opacity-80">
                            <span className="w-1.5 h-1.5 rounded-[1px] bg-[var(--chart-manual)]" />
                            Manual
                          </dt>
                          <dd>{point.manualCount}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-white/15 pt-1 mt-1 font-medium">
                          <dt>Total</dt>
                          <dd>{point.totalCount}</dd>
                        </div>
                      </dl>
                    </div>

                    {/* Bar stack strictly proportional to peak */}
                    <div className="w-full max-w-[46px] h-full flex flex-col justify-end rounded-t-[2px] overflow-hidden transition-opacity duration-75 group-hover:opacity-90">
                      {point.aiCount > 0 && (
                        <div
                          style={{
                            height: `${aiHeight}%`,
                            minHeight: '2px',
                          }}
                          className="w-full bg-[var(--accent-cta)] transition-[height] duration-200"
                        />
                      )}
                      {point.manualCount > 0 && (
                        <div
                          style={{
                            height: `${manualHeight}%`,
                            minHeight: '2px',
                          }}
                          className="w-full bg-[var(--chart-manual)] transition-[height] duration-200"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* X-axis labels */}
          <div className="grid grid-cols-7 gap-2 sm:gap-4 px-1 sm:px-2 mt-2.5">
            {trend.map((point) => (
              <div
                key={point.date}
                className="text-center text-[11px] font-mono tabular-nums text-[var(--ink-muted)] whitespace-nowrap"
              >
                {formatWeekdayShort(point.date)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
});
