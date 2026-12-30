import React, { useMemo, useState } from 'react';
import { Dumbbell } from 'lucide-react';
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
      <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center space-y-3">
        <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center mx-auto">
          <Dumbbell className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
        </div>
        <div className="space-y-1">
          <p className="text-sm text-on-surface font-medium">Вправ ще немає</p>
          <p className="text-xs text-on-surface-subtle">
            Додайте вправи з прив&apos;язаними м&apos;язами, щоб побачити мапу навантаження
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Перемикач режиму розрахунку */}
      <div className="flex bg-surface-card border border-outline p-1 rounded-xl gap-1">
        <button
          type="button"
          onClick={() => setMode('weighted')}
          className={`flex-1 py-1.5 rounded-lg text-label-sm transition ${
            mode === 'weighted'
              ? 'bg-primary text-on-primary font-semibold'
              : 'text-on-surface-subtle hover:text-on-surface'
          }`}
        >
          Із коефіцієнтами
        </button>
        <button
          type="button"
          onClick={() => setMode('primary_only')}
          className={`flex-1 py-1.5 rounded-lg text-label-sm transition ${
            mode === 'primary_only'
              ? 'bg-primary text-on-primary font-semibold'
              : 'text-on-surface-subtle hover:text-on-surface'
          }`}
        >
          Тільки Primary
        </button>
      </div>

      {/* Мапа тіла з яскравістю від навантаження */}
      <div className="bg-surface-card border border-outline rounded-2xl p-3 space-y-2">
        <div className="flex items-center justify-between text-[11px] px-1">
          <span className="text-on-surface-muted font-medium">
            {subtitle || (setsScope === 'actual' ? 'Навантаження за фактом' : 'Планове навантаження')}
          </span>
          <span className="text-on-surface-subtle">
            Робочих:{' '}
            <span className="text-on-surface font-mono font-semibold tabular-nums">
              {load.totalWorkingSets}
            </span>{' '}
            підх.
          </span>
        </div>

        <BodyMapSvg
          highlights={load.highlights}
          accentColor="#FAFAFA"
          views="both"
          showLabels
          className="w-full max-w-[320px] mx-auto h-auto"
        />

        <div className="flex items-center justify-center gap-2 text-[11px] text-on-surface-subtle">
          <span>Малий</span>
          <div className="flex items-center gap-1">
            <span className="w-4 h-2 rounded-full bg-data-10" />
            <span className="w-4 h-2 rounded-full bg-data-25" />
            <span className="w-4 h-2 rounded-full bg-data-75" />
            <span className="w-4 h-2 rounded-full bg-data-100" />
          </div>
          <span>Макс. обсяг</span>
        </div>
      </div>

      {sortedActiveGroups.length === 0 ? (
        <div className="bg-surface-card border border-outline rounded-2xl p-6 text-center space-y-1">
          <p className="text-sm text-on-surface-muted font-medium">
            {setsScope === 'actual' && load.totalWorkingSets === 0
              ? 'Ще немає виконаних робочих підходів'
              : 'До вправ не привʼязані групи мʼязів'}
          </p>
          <p className="text-xs text-on-surface-subtle">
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-primary border-primary text-on-primary font-semibold'
                      : 'bg-surface-card border-outline text-on-surface-muted hover:border-outline-strong hover:text-on-surface'
                  }`}
                >
                  <span>{g.name}</span>
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      isSelected ? 'text-on-primary/75' : 'text-on-surface-subtle'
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
