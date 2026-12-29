import React from 'react';
import type { Exercise, LastSetInfo, SessionExerciseSet, WorkoutSetTemplate } from '../../types';
import {
  computeWorkIndices,
  formatDuration,
  formatLastSetsSummary,
  formatNum,
  formatRepsRange,
} from '../../utils/format';
import { analyzeSetPlanVsActual } from '../../utils/planVsActual';

type AnySet = WorkoutSetTemplate | SessionExerciseSet;

interface ReadOnlyExerciseCardProps {
  exercise?: Exercise | null;
  note?: string | null;
  sets: AnySet[];
  mode: 'template' | 'planned' | 'done';
  lastSets?: LastSetInfo[];
  onInfoOpen: (ex: Exercise | null | undefined) => void;
}

function isSessionSet(s: AnySet): s is SessionExerciseSet {
  return 'completed' in s;
}

function formatPlannedParts(s: AnySet): string[] {
  const parts: string[] = [];
  if (isSessionSet(s)) {
    const repsStr = formatRepsRange(s.planned_reps, s.planned_reps_max);
    if (repsStr && s.planned_weight != null) {
      parts.push(`${repsStr} × ${formatNum(s.planned_weight)} кг`);
    } else if (repsStr) {
      parts.push(`${repsStr} повт`);
    } else if (s.planned_weight != null) {
      parts.push(`${formatNum(s.planned_weight)} кг`);
    }
    if (s.planned_duration_sec != null && s.planned_duration_sec > 0) {
      parts.push(formatDuration(s.planned_duration_sec));
    }
    if (s.planned_rpe != null) {
      parts.push(`@ ${formatNum(s.planned_rpe)}`);
    }
  } else {
    const repsStr = formatRepsRange(s.target_reps, s.target_reps_max);
    if (repsStr && s.target_weight != null) {
      parts.push(`${repsStr} × ${formatNum(s.target_weight)} кг`);
    } else if (repsStr) {
      parts.push(`${repsStr} повт`);
    } else if (s.target_weight != null) {
      parts.push(`${formatNum(s.target_weight)} кг`);
    }
    if (s.target_duration_sec != null && s.target_duration_sec > 0) {
      parts.push(formatDuration(s.target_duration_sec));
    }
    if (s.target_rpe != null) {
      parts.push(`@ ${formatNum(s.target_rpe)}`);
    }
  }
  return parts;
}

function formatActualParts(s: SessionExerciseSet): string[] {
  const parts: string[] = [];
  const reps = s.actual_reps ?? s.planned_reps;
  const weight = s.actual_weight ?? s.planned_weight;
  const dur = s.actual_duration_sec ?? s.planned_duration_sec;
  const rpe = s.actual_rpe ?? s.planned_rpe;

  if (reps != null && weight != null) {
    parts.push(`${reps} × ${formatNum(weight)} кг`);
  } else if (reps != null) {
    parts.push(`${reps} повт`);
  } else if (weight != null) {
    parts.push(`${formatNum(weight)} кг`);
  }
  if (dur != null && dur > 0) {
    parts.push(formatDuration(dur));
  }
  if (rpe != null) {
    parts.push(`@ ${formatNum(rpe)}`);
  }
  return parts;
}

export const ReadOnlyExerciseCard: React.FC<ReadOnlyExerciseCardProps> = ({
  exercise,
  note,
  sets,
  mode,
  lastSets,
  onInfoOpen,
}) => {
  const firstImg = (exercise?.media || []).find((m) => m.media_type === 'image');
  const workIndices = computeWorkIndices(sets);
  const lastSetsSummary = mode === 'planned' ? formatLastSetsSummary(lastSets) : null;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => onInfoOpen(exercise)}
        className="w-full flex items-center gap-2.5 p-3 text-left hover:bg-slate-800/40 active:bg-slate-800/60 transition"
      >
        <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-800 flex items-center justify-center flex-shrink-0">
          {firstImg ? (
            <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
          ) : (
            <span className="text-lg">💪</span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-white truncate">{exercise?.name || '—'}</p>
          {exercise?.personal_note && (
            <p className="text-[11px] text-gray-400 truncate mt-0.5">{exercise.personal_note}</p>
          )}
        </div>

        <span className="text-gray-600 text-sm flex-shrink-0 pr-0.5">›</span>
      </button>

      {lastSetsSummary && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-cyan-950/35 border border-cyan-800/30 rounded-xl">
          <p className="text-[11px] text-cyan-300/90 truncate">↺ Минулого разу: {lastSetsSummary}</p>
        </div>
      )}

      {note && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-slate-800/50 border border-slate-700/40 rounded-lg">
          <p className="text-xs text-gray-300 whitespace-pre-wrap">💬 {note}</p>
        </div>
      )}

      {sets.length > 0 && (
        <div className="px-3 pb-3 space-y-1">
          {sets.map((s, i) => {
            const label = s.is_warmup ? 'Р' : String(workIndices[i]);
            const sessSet = isSessionSet(s) ? s : null;
            const isDoneMode = mode === 'done' && sessSet !== null;
            const diff = isDoneMode ? analyzeSetPlanVsActual(sessSet) : null;
            const parts =
              isDoneMode && sessSet.completed ? formatActualParts(sessSet) : formatPlannedParts(s);

            const rowClass = isDoneMode
              ? sessSet.is_extra
                ? 'bg-cyan-950/25 border border-cyan-800/35'
                : sessSet.completed
                ? 'bg-emerald-950/25 border border-emerald-800/25'
                : 'bg-rose-950/20 border border-rose-900/30 opacity-75'
              : s.is_warmup
              ? 'bg-amber-900/10 border border-amber-800/20'
              : 'bg-slate-950/50 border border-slate-800/70';

            return (
              <div key={s.id} className={`rounded-xl px-2.5 py-1.5 space-y-1 ${rowClass}`}>
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold flex-shrink-0 ${
                      s.is_warmup
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                        : 'bg-slate-800 text-gray-300'
                    }`}
                  >
                    {label}
                  </span>
                  <span
                    className={`flex-1 min-w-0 font-medium ${
                      isDoneMode && !sessSet.completed ? 'text-gray-400 line-through' : 'text-gray-200'
                    }`}
                  >
                    {parts.length > 0 ? parts.join(' · ') : '—'}
                  </span>
                  {isDoneMode && (
                    <span
                      className={`text-[11px] font-bold flex-shrink-0 ${
                        sessSet.is_extra
                          ? 'text-cyan-300'
                          : sessSet.completed
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {sessSet.is_extra ? '+ дод.' : sessSet.completed ? '✓' : 'Пропущено'}
                    </span>
                  )}
                </div>

                {isDoneMode && diff && (diff.planSummary || diff.repsDiff || diff.weightDiff || diff.durationDiff || diff.rpeDiff) && (
                  <div className="pl-7 flex flex-wrap items-center gap-1 text-[10px]">
                    {diff.planSummary && (
                      <span className="text-gray-500">План: {diff.planSummary}</span>
                    )}
                    {diff.repsDiff != null && diff.repsDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          diff.repsDiff > 0
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {diff.repsDiff > 0 ? `+${diff.repsDiff}` : diff.repsDiff} повт
                      </span>
                    )}
                    {diff.weightDiff != null && diff.weightDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          diff.weightDiff > 0
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {diff.weightDiff > 0 ? `+${formatNum(diff.weightDiff)}` : formatNum(diff.weightDiff)} кг
                      </span>
                    )}
                    {diff.durationDiff != null && diff.durationDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          diff.durationDiff > 0
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {diff.durationDiff > 0 ? `+${diff.durationDiff}` : diff.durationDiff} с
                      </span>
                    )}
                    {diff.rpeDiff != null && diff.rpeDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          diff.rpeDiff >= 1
                            ? 'bg-rose-500/15 text-rose-300'
                            : diff.rpeDiff <= -1
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-slate-800 text-gray-400'
                        }`}
                      >
                        ΔRPE {diff.rpeDiff > 0 ? `+${formatNum(diff.rpeDiff)}` : formatNum(diff.rpeDiff)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
