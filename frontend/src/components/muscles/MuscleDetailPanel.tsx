import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { MuscleLoadMode, MuscleLoadNode } from '../../types';
import { formatNum } from '../../utils/format';

const formatVal = (v: number) => formatNum(Math.round(v * 10) / 10) || '0';

export interface MuscleDetailPanelProps {
  group: MuscleLoadNode;
  maxL1Load: number;
  mode: MuscleLoadMode;
  subtitle?: string;
}

export const MuscleDetailPanel: React.FC<MuscleDetailPanelProps> = ({
  group,
  maxL1Load,
  mode,
  subtitle,
}) => {
  const [expandedL2, setExpandedL2] = useState<Set<string>>(new Set());

  useEffect(() => {
    setExpandedL2(new Set());
  }, [group.slug]);

  const toggleL2 = (slug: string) => {
    setExpandedL2((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const totalForBar = Math.max(group.total, 0.0001);
  const pPct = (group.primary / totalForBar) * 100;
  const sPct = (group.secondary / totalForBar) * 100;
  const stPct = (group.stabilizer / totalForBar) * 100;
  const barRef = Math.max(group.total, maxL1Load, 1);

  return (
    <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-4">
      {/* Заголовок L1 */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-on-surface">{group.name}</h3>
          <p className="text-[11px] text-on-surface-subtle">
            {subtitle ||
              (mode === 'weighted'
                ? 'Ефективний обсяг (MAX на підхід)'
                : 'Тільки прямі підходи (Primary)')}
          </p>
        </div>
        <span className="font-mono text-lg font-semibold text-primary tabular-nums flex-shrink-0">
          {formatVal(group.total)}
        </span>
      </div>

      {/* KPI L1 */}
      <div className="grid grid-cols-4 gap-1.5">
        <div className="bg-surface border border-outline rounded-xl p-2 text-center">
          <p className="font-mono text-sm font-semibold text-on-surface tabular-nums">
            {formatVal(group.total)}
          </p>
          <p className="text-[10px] text-on-surface-subtle">Всього</p>
        </div>
        <div className="bg-surface border border-outline rounded-xl p-2 text-center">
          <p className="font-mono text-sm font-semibold text-data-100 tabular-nums">
            {formatVal(group.primary)}
          </p>
          <p className="text-[10px] text-on-surface-subtle">Primary</p>
        </div>
        <div className="bg-surface border border-outline rounded-xl p-2 text-center">
          <p className="font-mono text-sm font-semibold text-data-50 tabular-nums">
            {formatVal(group.secondary)}
          </p>
          <p className="text-[10px] text-on-surface-subtle">Secondary</p>
        </div>
        <div className="bg-surface border border-outline rounded-xl p-2 text-center">
          <p className="font-mono text-sm font-semibold text-data-25 tabular-nums">
            {formatVal(group.stabilizer)}
          </p>
          <p className="text-[10px] text-on-surface-subtle">Stabilizer</p>
        </div>
      </div>

      {/* Stacked progress bar */}
      <div className="space-y-1.5">
        <div className="h-2 bg-ring-track rounded-full overflow-hidden flex">
          {group.total > 0 && (
            <>
              {group.primary > 0 && (
                <div
                  className="h-full bg-data-100 transition-[width] duration-300"
                  style={{ width: `${pPct}%` }}
                />
              )}
              {group.secondary > 0 && (
                <div
                  className="h-full bg-data-50 transition-[width] duration-300"
                  style={{ width: `${sPct}%` }}
                />
              )}
              {group.stabilizer > 0 && (
                <div
                  className="h-full bg-data-10 transition-[width] duration-300"
                  style={{ width: `${stPct}%` }}
                />
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-on-surface-subtle">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-data-100" /> Primary
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-data-50" /> Secondary
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-data-10" /> Stabilizer
          </span>
        </div>
      </div>

      {/* Список L2 з акордеоном для L3 */}
      <div className="space-y-2 pt-2 border-t border-outline">
        {group.children.map((l2) => {
          const hasL3 = l2.children && l2.children.length > 0;
          const isOpen = expandedL2.has(l2.slug);
          const rowPct = l2.total > 0 ? Math.min(100, (l2.total / barRef) * 100) : 0;

          if (!hasL3) {
            return (
              <div key={l2.slug} className="space-y-1.5 py-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-on-surface font-medium">{l2.name}</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      l2.total > 0 ? 'text-primary' : 'text-on-surface-dim'
                    }`}
                  >
                    {formatVal(l2.total)}
                  </span>
                </div>
                <div className="h-1.5 bg-ring-track rounded-full overflow-hidden">
                  <div
                    className="h-full bg-data-100 rounded-full transition-[width] duration-300"
                    style={{ width: `${rowPct}%` }}
                  />
                </div>
              </div>
            );
          }

          return (
            <div
              key={l2.slug}
              className="rounded-xl border border-outline bg-surface/60 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleL2(l2.slug)}
                className="w-full px-3 py-2.5 text-left space-y-1.5 hover:bg-surface-elevated/60 transition"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="text-on-surface font-semibold flex items-center gap-1.5">
                    <ChevronRight
                      className={`h-3.5 w-3.5 text-on-surface-subtle transition-transform ${
                        isOpen ? 'rotate-90' : ''
                      }`}
                      strokeWidth={1.75}
                    />
                    {l2.name}
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      l2.total > 0 ? 'text-primary' : 'text-on-surface-dim'
                    }`}
                  >
                    {formatVal(l2.total)}
                  </span>
                </div>
                <div className="h-1.5 bg-ring-track rounded-full overflow-hidden">
                  <div
                    className="h-full bg-data-100 rounded-full transition-[width] duration-300"
                    style={{ width: `${rowPct}%` }}
                  />
                </div>
              </button>

              {isOpen && (
                <div className="px-3 pb-2.5 pt-2 pl-7 space-y-2 border-t border-outline">
                  {l2.children.map((l3) => {
                    const l3Pct = l3.total > 0 ? Math.min(100, (l3.total / barRef) * 100) : 0;
                    return (
                      <div key={l3.slug} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-on-surface-muted">{l3.name}</span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              l3.total > 0 ? 'text-data-75' : 'text-on-surface-dim'
                            }`}
                          >
                            {formatVal(l3.total)}
                          </span>
                        </div>
                        <div className="h-1 bg-ring-track rounded-full overflow-hidden">
                          <div
                            className="h-full bg-data-75 rounded-full transition-[width] duration-300"
                            style={{ width: `${l3Pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
