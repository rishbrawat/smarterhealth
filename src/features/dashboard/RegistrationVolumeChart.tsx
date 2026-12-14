import { memo } from 'react';
import type { DailyTrendPoint } from '../../shared/types/healthcare';
import { formatWeekdayShort } from '../../shared/utils/formatters';

export const RegistrationVolumeChart = memo(function RegistrationVolumeChart({
  trend,
}: {
  trend: DailyTrendPoint[];
}) {
  const peak = Math.max(1, ...trend.map((pt) => pt.totalCount));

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
            <span className="w-2.5 h-2.5 bg-[var(--accent-cta)] inline-block" />
            AI Registration
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 bg-[var(--chart-manual)] inline-block" />
            Manual Entry
          </span>
        </div>
      </div>

      <div className="mt-7 grid grid-cols-7 gap-3 sm:gap-5 items-end h-44">
        {trend.map((point) => {
          const aiHeight = (point.aiCount / peak) * 100;
          const manualHeight = (point.manualCount / peak) * 100;
          return (
            <div key={point.date} className="flex flex-col items-center h-full justify-end">
              <div className="text-xs font-mono tabular-nums text-[var(--ink-secondary)] mb-2">
                {point.totalCount}
              </div>
              <div className="w-full max-w-[46px] h-28 bg-[var(--canvas)] border border-[var(--rule)] flex flex-col justify-end overflow-hidden">
                {point.aiCount > 0 && (
                  <div
                    style={{ height: `${Math.max(10, aiHeight)}%` }}
                    className="w-full bg-[var(--accent-cta)] transition-all"
                    title={`AI Registration: ${point.aiCount}`}
                  />
                )}
                {point.manualCount > 0 && (
                  <div
                    style={{ height: `${Math.max(10, manualHeight)}%` }}
                    className="w-full bg-[var(--chart-manual)] transition-all"
                    title={`Manual Entry: ${point.manualCount}`}
                  />
                )}
              </div>
              <div className="mt-2.5 text-[11px] font-mono tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                {formatWeekdayShort(point.date)}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});
