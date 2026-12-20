import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { ExerciseProgressPoint } from '../types';

const PERIODS = [
  { label: '7 днів', value: 7 },
  { label: '14 днів', value: 14 },
  { label: '30 днів', value: 30 },
];

const MUSCLE_COLORS: Record<string, string> = {
  груди: 'bg-rose-500',
  спина: 'bg-blue-500',
  плечі: 'bg-violet-500',
  руки: 'bg-amber-500',
  біцепс: 'bg-amber-500',
  трицепс: 'bg-orange-500',
  передпліччя: 'bg-yellow-500',
  ноги: 'bg-emerald-500',
  квадрицепс: 'bg-emerald-500',
  ікри: 'bg-teal-500',
  сідниці: 'bg-pink-500',
  'біцепс стегна': 'bg-cyan-500',
  прес: 'bg-indigo-500',
};

const getMuscleColor = (name: string) => MUSCLE_COLORS[name.toLowerCase()] || 'bg-teal-500';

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

export const StatisticsPage: React.FC<{ studentId?: number }> = ({ studentId }) => {
  const [subTab, setSubTab] = useState<'muscles' | 'progress'>('muscles');
  const [days, setDays] = useState(7);
  const [groupByParent, setGroupByParent] = useState(false);
  const [selectedExerciseId, setSelectedExerciseId] = useState<number | null>(null);

  useEffect(() => {
    setSelectedExerciseId(null);
  }, [studentId]);

  const { data: overview } = useQuery({
    queryKey: ['stats', 'overview', studentId ?? 'me'],
    queryFn: () => api.getStatsOverview(studentId),
  });

  const { data: muscleData, isLoading: loadingMuscles } = useQuery({
    queryKey: ['stats', 'muscle-load', days, studentId ?? 'me', groupByParent],
    queryFn: () => api.getMuscleLoad(days, studentId, groupByParent),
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

  const maxLoad = useMemo(() => {
    if (!muscleData?.muscle_loads?.length) return 1;
    return Math.max(...muscleData.muscle_loads.map((m) => m.set_count), 1);
  }, [muscleData]);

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

          <div className="flex items-center justify-between px-1">
            {muscleData ? (
              <p className="text-xs text-gray-500">
                За {days} днів: <span className="text-white font-bold">{muscleData.session_count}</span> тр.
              </p>
            ) : (
              <span />
            )}
            <button
              onClick={() => setGroupByParent((v) => !v)}
              className={`text-xs px-3 py-1 rounded-xl border transition ${
                groupByParent
                  ? 'bg-teal-500/15 border-teal-500/40 text-teal-300 font-semibold'
                  : 'bg-slate-900 border-slate-800 text-gray-400'
              }`}
            >
              {groupByParent ? '✓ По основних групах' : 'По основних групах'}
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
              Робочих підходів на м'язи
            </p>

            {loadingMuscles && (
              <div className="flex justify-center py-8">
                <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
              </div>
            )}

            {!loadingMuscles && !muscleData?.muscle_loads?.length && (
              <div className="text-center py-8 space-y-2">
                <p className="text-4xl">🏋️</p>
                <p className="text-sm text-gray-500">Немає даних за цей період</p>
                <p className="text-xs text-gray-600">
                  Виконайте тренування та прив'яжіть групи м'язів до вправ
                </p>
              </div>
            )}

            {!loadingMuscles && muscleData && muscleData.muscle_loads.length > 0 && (
              <div className="space-y-3.5">
                {muscleData.muscle_loads.map((item) => {
                  const pct = maxLoad > 0 ? (item.set_count / maxLoad) * 100 : 0;
                  const color = getMuscleColor(item.muscle_name);
                  return (
                    <div key={item.muscle_group_id}>
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-sm font-semibold text-white capitalize">
                          {item.muscle_name}
                        </span>
                        <span className="text-xs font-bold text-gray-300">
                          {item.set_count} підх.
                        </span>
                      </div>
                      <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${color} rounded-full transition-all duration-700`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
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
