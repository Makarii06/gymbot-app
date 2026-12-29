import React, { useMemo, useState } from 'react';
import type { MuscleGroup, MuscleLoadMode } from '../../types';
import { formatNum } from '../../utils/format';
import { computeWorkoutMuscleLoad, ExerciseLike } from '../../utils/workoutLoad';
import { BodyMapSvg } from '../muscles/BodyMapSvg';
import { MuscleDetailPanel } from '../muscles/MuscleDetailPanel';

interface WorkoutMuscleTabProps {
  exercises: ExerciseLike[];
  muscleGroups: MuscleGroup[];
  setsScope: 'planned' | 'actual';
  subtitle?: string;
}

const formatVal = (v: number) => formatNum(Math.round(v * 10) / 10) || '0';

export const WorkoutMuscleTab: React.FC<WorkoutMuscleTabProps> = ({
  exercises,
  muscleGroups,
  setsScope,
  subtitle,
}) => {
  const [mode, setMode] = useState<MuscleLoadMode>('weighted');
  const [selectedL1Slug, setSelectedL1Slug] = useState<string>('');

  const load = useMemo(
    () => computeWorkoutMuscleLoad(exercises, muscleGroups, { mode, setsScope }),
    [exercises, muscleGroups, mode, setsScope]
  );

  const sortedActiveGroups = useMemo(
    () => [...load.activeGroups].sort((a, b) => b.total - a.total),
    [load.activeGroups]
  );

  const selectedGroup = useMemo(() => {
    if (sortedActiveGroups.length === 0) return null;
    if (selectedL1Slug) {
      const found = sortedActiveGroups.find((g) => g.slug === selectedL1Slug);
      if (found) return found;
    }
    return sortedActiveGroups[0];
  }, [sortedActiveGroups, selectedL1Slug]);

  if (exercises.length === 0) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-1.5">
        <p className="text-3xl">💪</p>
        <p className="text-sm text-gray-400 font-medium">Вправ ще немає</p>
        <p className="text-xs text-gray-600">
          Додайте вправи з прив&apos;язаними м&apos;язами, щоб побачити мапу навантаження
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Перемикач режиму розрахунку */}
      <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
        <button
          type="button"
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
          type="button"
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

      {/* Мапа тіла з яскравістю від навантаження */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
        <div className="flex items-center justify-between text-[11px] px-1">
          <span className="text-gray-400 font-medium">
            {subtitle || (setsScope === 'actual' ? 'Навантаження за фактом' : 'Планове навантаження')}
          </span>
          <span className="text-gray-500">
            Робочих: <span className="text-white font-bold">{load.totalWorkingSets}</span> підх.
          </span>
        </div>

        <BodyMapSvg
          highlights={load.highlights}
          accentColor="#14b8a6"
          views="both"
          showLabels
          className="w-full max-w-[320px] mx-auto h-auto"
        />

        <div className="flex items-center justify-center gap-2 text-[10px] text-gray-500">
          <span>Малий</span>
          <div className="flex items-center gap-1">
            {[0.22, 0.45, 0.72, 1].map((op) => (
              <span
                key={op}
                className="w-4 h-2 rounded-full"
                style={{ backgroundColor: '#14b8a6', opacity: op }}
              />
            ))}
          </div>
          <span>Макс. обсяг</span>
        </div>
      </div>

      {sortedActiveGroups.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-1">
          <p className="text-sm text-gray-400 font-medium">
            {setsScope === 'actual' && load.totalWorkingSets === 0
              ? 'Ще немає виконаних робочих підходів'
              : 'До вправ не привʼязані групи мʼязів'}
          </p>
          <p className="text-xs text-gray-600">
            {mode === 'primary_only'
              ? 'Спробуйте режим «Із коефіцієнтами»'
              : 'Привʼяжіть мʼязи в картці вправи, щоб побачити деталізацію'}
          </p>
        </div>
      ) : (
        <>
          {/* Чіпси активних L1-груп */}
          <div className="flex flex-wrap gap-1.5">
            {sortedActiveGroups.map((g) => {
              const isSelected = selectedGroup?.slug === g.slug;
              return (
                <button
                  key={g.slug}
                  type="button"
                  onClick={() => setSelectedL1Slug(g.slug)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-teal-500/20 border-teal-500/50 text-teal-200'
                      : 'bg-slate-900 border-slate-800 text-gray-300 hover:border-slate-700'
                  }`}
                >
                  <span>{g.name}</span>
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      isSelected ? 'text-teal-300' : 'text-gray-500'
                    }`}
                  >
                    {formatVal(g.total)}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedGroup && (
            <MuscleDetailPanel
              group={selectedGroup}
              maxL1Load={load.maxL1Load}
              mode={mode}
            />
          )}
        </>
      )}
    </div>
  );
};
