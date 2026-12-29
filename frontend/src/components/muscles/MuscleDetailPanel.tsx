import React, { useEffect, useState } from 'react';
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
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
      {/* Заголовок L1 */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold text-white">{group.name}</h3>
          <p className="text-[11px] text-gray-500">
            {subtitle ||
              (mode === 'weighted'
                ? 'Ефективний обсяг (MAX на підхід)'
                : 'Тільки прямі підходи (Primary)')}
          </p>
        </div>
        <span className="text-lg font-extrabold text-teal-400">{formatVal(group.total)}</span>
      </div>

      {/* KPI L1 */}
      <div className="grid grid-cols-4 gap-1.5">
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2 text-center">
          <p className="text-sm font-bold text-white">{formatVal(group.total)}</p>
          <p className="text-[9px] text-gray-500 uppercase tracking-wide">Всього</p>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2 text-center">
          <p className="text-sm font-bold text-teal-400">{formatVal(group.primary)}</p>
          <p className="text-[9px] text-gray-500 uppercase tracking-wide">Primary</p>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2 text-center">
          <p className="text-sm font-bold text-teal-300/75">{formatVal(group.secondary)}</p>
          <p className="text-[9px] text-gray-500 uppercase tracking-wide">Secondary</p>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2 text-center">
          <p className="text-sm font-bold text-slate-300">{formatVal(group.stabilizer)}</p>
          <p className="text-[9px] text-gray-500 uppercase tracking-wide">Stabilizer</p>
        </div>
      </div>

      {/* Stacked progress bar */}
      <div className="space-y-1.5">
        <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden flex">
          {group.total > 0 && (
            <>
              {group.primary > 0 && (
                <div
                  className="h-full bg-teal-400 transition-all duration-500"
                  style={{ width: `${pPct}%` }}
                />
              )}
              {group.secondary > 0 && (
                <div
                  className="h-full bg-teal-600/80 transition-all duration-500"
                  style={{ width: `${sPct}%` }}
                />
              )}
              {group.stabilizer > 0 && (
                <div
                  className="h-full bg-slate-500 transition-all duration-500"
                  style={{ width: `${stPct}%` }}
                />
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-3 text-[10px] text-gray-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-teal-400" /> Primary
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-teal-600/80" /> Secondary
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-slate-500" /> Stabilizer
          </span>
        </div>
      </div>

      {/* Список L2 з акордеоном для L3 */}
      <div className="space-y-2 pt-1 border-t border-slate-800">
        {group.children.map((l2) => {
          const hasL3 = l2.children && l2.children.length > 0;
          const isOpen = expandedL2.has(l2.slug);
          const rowPct = l2.total > 0 ? Math.min(100, (l2.total / barRef) * 100) : 0;

          if (!hasL3) {
            return (
              <div key={l2.slug} className="space-y-1 py-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-200 font-medium">{l2.name}</span>
                  <span className={`font-bold ${l2.total > 0 ? 'text-teal-400' : 'text-gray-600'}`}>
                    {formatVal(l2.total)}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-500/90 rounded-full transition-all duration-500"
                    style={{ width: `${rowPct}%` }}
                  />
                </div>
              </div>
            );
          }

          return (
            <div
              key={l2.slug}
              className="rounded-xl border border-slate-800/80 bg-slate-950/40 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleL2(l2.slug)}
                className="w-full px-3 py-2.5 text-left space-y-1.5 hover:bg-slate-800/40 transition"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white font-semibold flex items-center gap-1.5">
                    <span
                      className={`text-gray-500 text-[10px] transition-transform inline-block ${
                        isOpen ? 'rotate-90' : ''
                      }`}
                    >
                      ▸
                    </span>
                    {l2.name}
                  </span>
                  <span className={`font-bold ${l2.total > 0 ? 'text-teal-400' : 'text-gray-600'}`}>
                    {formatVal(l2.total)}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-500/90 rounded-full transition-all duration-500"
                    style={{ width: `${rowPct}%` }}
                  />
                </div>
              </button>

              {isOpen && (
                <div className="px-3 pb-2.5 pt-1 pl-6 space-y-2 border-t border-slate-800/60">
                  {l2.children.map((l3) => {
                    const l3Pct = l3.total > 0 ? Math.min(100, (l3.total / barRef) * 100) : 0;
                    return (
                      <div key={l3.slug} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-gray-300">{l3.name}</span>
                          <span
                            className={`font-semibold ${
                              l3.total > 0 ? 'text-teal-300' : 'text-gray-600'
                            }`}
                          >
                            {formatVal(l3.total)}
                          </span>
                        </div>
                        <div className="h-1 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-teal-400/75 rounded-full transition-all duration-500"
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
