import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import type { ExerciseProgressPoint, MuscleLoadMode, MuscleLoadNode } from '../types';
import { formatNum } from '../utils/format';
import { RadialRingsChart } from '../components/stats/RadialRingsChart';

const PERIODS = [
  { label: '7 днів', value: 7 },
  { label: '14 днів', value: 14 },
  { label: '30 днів', value: 30 },
];

const formatVal = (v: number) => formatNum(Math.round(v * 10) / 10) || '0';

const ProgressChart: React.FC<{ points: ExerciseProgressPoint[] }> = ({ points }) => {
  if (points.length === 0) return null;

  const w = 320;
  const h = 130;
  const pad = 16;
  const values = points.map((p) => (p.max_weight > 0 ? p.max_weight : p.best_reps));
  const useReps = points.every((p) => p.max_weight === 0);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = Math.max(1, maxVal - minVal);

  const coords = values.map((v, i) => {
    const x = points.length === 1 ? w / 2 : pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - minVal) / range) * (h - pad * 2);
    return { x, y, v, date: points[i].date };
  });

  const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
      <div className="flex justify-between items-center">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
          {useReps ? 'Макс. повтори' : 'Макс. вага (кг)'}
        </span>
        <span className="text-xs font-bold text-teal-400">
          Пік: {maxVal} {useReps ? 'повт' : 'кг'}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-32 overflow-visible">
        <polyline
          fill="none"
          stroke="#14b8a6"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
        {coords.map((c, idx) => (
          <g key={idx}>
            <circle cx={c.x} cy={c.y} r="4" fill="#14b8a6" stroke="#0f172a" strokeWidth="2" />
            <text
              x={c.x}
              y={c.y - 8}
              textAnchor="middle"
              fill="#cbd5e1"
              fontSize="9"
              fontWeight="bold"
            >
              {c.v}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

interface MuscleDetailPanelProps {
  group: MuscleLoadNode;
  maxL1Load: number;
  mode: MuscleLoadMode;
}

const MuscleDetailPanel: React.FC<MuscleDetailPanelProps> = ({ group, maxL1Load, mode }) => {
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
            {mode === 'weighted' ? 'Ефективний обсяг (MAX на підхід)' : 'Тільки прямі підходи (Primary)'}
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
            <div key={l2.slug} className="rounded-xl border border-slate-800/80 bg-slate-950/40 overflow-hidden">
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
                          <span className={`font-semibold ${l3.total > 0 ? 'text-teal-300' : 'text-gray-600'}`}>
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

export const StatisticsPage: React.FC<{ studentId?: number }> = ({ studentId }) => {
  const [subTab, setSubTab] = useState<'muscles' | 'progress'>('muscles');
  const [days, setDays] = useState(7);
  const [mode, setMode] = useState<MuscleLoadMode>('weighted');
  const [selectedL1Slug, setSelectedL1Slug] = useState<string>('');
  const [selectedExerciseId, setSelectedExerciseId] = useState<number | null>(null);

  useEffect(() => {
    setSelectedExerciseId(null);
  }, [studentId]);

  const { data: overview } = useQuery({
    queryKey: ['stats', 'overview', studentId ?? 'me'],
    queryFn: () => api.getStatsOverview(studentId),
  });

  const { data: muscleData, isLoading: loadingMuscles } = useQuery({
    queryKey: ['stats', 'muscle-load', days, studentId ?? 'me', mode],
    queryFn: () => api.getMuscleLoad(days, studentId, mode),
    enabled: subTab === 'muscles',
  });

  const { data: performedExercises = [], isLoading: loadingExercises } = useQuery({
    queryKey: ['stats', 'performed-exercises', studentId ?? 'me'],
    queryFn: () => api.getPerformedExercises(studentId),
    enabled: subTab === 'progress',
  });

  const effectiveExerciseId = selectedExerciseId ?? performedExercises[0]?.id ?? null;

  const { data: progress = [], isLoading: loadingProgress } = useQuery({
    queryKey: ['stats', 'exercise-progress', effectiveExerciseId, studentId ?? 'me'],
    queryFn: () => api.getExerciseProgress(effectiveExerciseId!, studentId),
    enabled: subTab === 'progress' && !!effectiveExerciseId,
  });

  const l1Groups = muscleData?.groups || [];

  const activeL1Group = useMemo(() => {
    if (l1Groups.length === 0) return null;
    if (selectedL1Slug) {
      const found = l1Groups.find((g) => g.slug === selectedL1Slug);
      if (found) return found;
    }
    const sorted = [...l1Groups].sort((a, b) => b.total - a.total);
    return sorted[0]?.total > 0 ? sorted[0] : l1Groups[0];
  }, [l1Groups, selectedL1Slug]);

  return (
    <div className="p-4 text-white space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-teal-400">📊 Статистика</h1>
      </div>

      {overview && (
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
            <p className="text-xl font-bold text-white">{overview.total_sessions}</p>
            <p className="text-[10px] text-gray-500 uppercase tracking-wide mt-0.5">Тренувань</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
            <p className="text-xl font-bold text-white">{overview.total_sets}</p>
            <p className="text-[10px] text-gray-500 uppercase tracking-wide mt-0.5">Підходів</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
            <p className="text-xl font-bold text-emerald-400">{overview.week_sessions}</p>
            <p className="text-[10px] text-gray-500 uppercase tracking-wide mt-0.5">За тиждень</p>
          </div>
        </div>
      )}

      {/* Вкладки: М'язи / Прогрес вправи */}
      <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
        <button
          onClick={() => setSubTab('muscles')}
          className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
            subTab === 'muscles' ? 'bg-slate-800 text-white' : 'text-gray-500 hover:text-white'
          }`}
        >
          💪 За групами м'язів
        </button>
        <button
          onClick={() => setSubTab('progress')}
          className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
            subTab === 'progress' ? 'bg-slate-800 text-white' : 'text-gray-500 hover:text-white'
          }`}
        >
          📈 Прогрес вправи
        </button>
      </div>

      {subTab === 'muscles' && (
        <>
          <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                onClick={() => setDays(p.value)}
                className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                  days === p.value ? 'bg-teal-700 text-white' : 'text-gray-500 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Перемикач режиму розрахунку */}
          <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
            <button
              onClick={() => setMode('weighted')}
              className={`flex-1 py-1.5 rounded-xl text-[11px] font-semibold transition ${
                mode === 'weighted'
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                  : 'text-gray-400 border border-transparent hover:text-white'
              }`}
            >
              Із коефіцієнтами
            </button>
            <button
              onClick={() => setMode('primary_only')}
              className={`flex-1 py-1.5 rounded-xl text-[11px] font-semibold transition ${
                mode === 'primary_only'
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                  : 'text-gray-400 border border-transparent hover:text-white'
              }`}
            >
              Тільки Primary
            </button>
          </div>

          {muscleData && (
            <div className="flex items-center justify-between px-1 text-xs text-gray-500">
              <span>
                За {days} днів:{' '}
                <span className="text-white font-bold">{muscleData.session_count}</span> тр.
              </span>
              <span>
                Робочих підходів:{' '}
                <span className="text-white font-bold">{muscleData.total_working_sets}</span>
              </span>
            </div>
          )}

          {loadingMuscles ? (
            <div className="flex justify-center py-12">
              <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : l1Groups.length > 0 && activeL1Group ? (
            <>
              <RadialRingsChart
                groups={l1Groups}
                leafLoads={muscleData?.leaf_loads || {}}
                maxL1Load={muscleData?.max_l1_load || 0}
                selectedSlug={activeL1Group.slug}
                onSelectGroup={setSelectedL1Slug}
              />

              <MuscleDetailPanel
                group={activeL1Group}
                maxL1Load={muscleData?.max_l1_load || 0}
                mode={mode}
              />
            </>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-2">
              <p className="text-4xl">🏋️</p>
              <p className="text-sm text-gray-500">Немає даних за цей період</p>
              <p className="text-xs text-gray-600">
                Виконайте тренування та прив'яжіть групи м'язів до вправ
              </p>
            </div>
          )}
        </>
      )}

      {subTab === 'progress' && (
        <div className="space-y-3">
          {loadingExercises ? (
            <div className="flex justify-center py-8">
              <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : performedExercises.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
              <p className="text-sm text-gray-500">Ще немає виконаних тренувань із вправами</p>
            </div>
          ) : (
            <>
              <select
                value={effectiveExerciseId ?? ''}
                onChange={(e) => setSelectedExerciseId(Number(e.target.value))}
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-sm text-white focus:outline-none focus:border-teal-500"
              >
                {performedExercises.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name}
                  </option>
                ))}
              </select>

              {loadingProgress ? (
                <div className="flex justify-center py-8">
                  <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : progress.length === 0 ? (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
                  <p className="text-sm text-gray-500">Ще немає виконаних сесій з цією вправою</p>
                </div>
              ) : (
                <>
                  <ProgressChart points={progress} />
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl divide-y divide-slate-800">
                    {[...progress].reverse().map((p) => (
                      <div key={p.date} className="p-3 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-semibold text-white">
                            {new Date(p.date + 'T00:00:00').toLocaleDateString('uk-UA')}
                          </p>
                          <p className="text-gray-500 truncate max-w-[160px]">{p.session_title}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-teal-400">
                            {p.max_weight > 0 ? `${p.max_weight} кг` : `${p.best_reps} повт`}
                          </p>
                          <p className="text-gray-500">
                            {p.set_count} підх.
                            {p.total_volume > 0 ? ` · ${Math.round(p.total_volume)} кг` : ''}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
