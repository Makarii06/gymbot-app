import React from 'react';
import { Check, ChevronRight, Dumbbell, MessageSquare, RotateCcw } from 'lucide-react';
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
    <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => onInfoOpen(exercise)}
        className="w-full flex items-center gap-3 p-3 text-left hover:bg-surface-elevated/50 active:bg-surface-elevated/70 transition"
      >
        <div className="w-10 h-10 rounded-lg overflow-hidden border border-outline bg-surface-elevated flex items-center justify-center flex-shrink-0">
          {firstImg ? (
            <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
          ) : (
            <Dumbbell className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-on-surface truncate">{exercise?.name || '—'}</p>
          {exercise?.personal_note && (
            <p className="text-[11px] text-on-surface-muted truncate mt-0.5">{exercise.personal_note}</p>
          )}
        </div>

        <ChevronRight className="h-4 w-4 text-on-surface-dim flex-shrink-0" strokeWidth={1.5} />
      </button>

      {lastSetsSummary && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-surface-elevated border border-outline rounded-xl flex items-center gap-1.5">
          <RotateCcw className="h-3 w-3 text-on-surface-subtle flex-shrink-0" strokeWidth={1.75} />
          <p className="text-[11px] text-on-surface-muted font-mono tabular-nums truncate">
            Минулого разу: {lastSetsSummary}
          </p>
        </div>
      )}

      {note && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-surface-elevated/70 border border-outline rounded-xl flex items-start gap-1.5">
          <MessageSquare className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="text-xs text-on-surface-muted whitespace-pre-wrap">{note}</p>
        </div>
      )}

      {sets.length > 0 && (
        <div className="px-3 pb-3 space-y-1.5">
          {sets.map((s, i) => {
            const label = s.is_warmup ? 'Р' : String(workIndices[i]);
            const sessSet = isSessionSet(s) ? s : null;
            const isDoneMode = mode === 'done' && sessSet !== null;
            const diff = isDoneMode ? analyzeSetPlanVsActual(sessSet) : null;
            const parts =
              isDoneMode && sessSet.completed ? formatActualParts(sessSet) : formatPlannedParts(s);

            const rowClass = isDoneMode
              ? sessSet.is_extra
                ? 'bg-surface-elevated border border-outline-strong'
                : sessSet.completed
                ? 'bg-surface-elevated/60 border border-outline'
                : 'bg-danger/8 border border-danger/25 opacity-85'
              : 'bg-surface/70 border border-outline';

            return (
              <div key={s.id} className={`rounded-xl px-2.5 py-1.5 space-y-1 ${rowClass}`}>
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`w-6 h-6 rounded-md flex items-center justify-center font-mono text-[11px] font-semibold tabular-nums flex-shrink-0 ${
                      s.is_warmup
                        ? 'border border-outline-strong bg-surface-elevated text-on-surface-muted'
                        : 'bg-surface-elevated text-on-surface-muted'
                    }`}
                  >
                    {label}
                  </span>
                  <span
                    className={`flex-1 min-w-0 font-mono tabular-nums font-medium ${
                      isDoneMode && !sessSet.completed
                        ? 'text-on-surface-subtle line-through'
                        : 'text-on-surface'
                    }`}
                  >
                    {parts.length > 0 ? parts.join(' · ') : '—'}
                  </span>
                  {isDoneMode && (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold flex-shrink-0 ${
                        sessSet.is_extra
                          ? 'text-on-surface'
                          : sessSet.completed
                          ? 'text-success'
                          : 'text-danger'
                      }`}
                    >
                      {sessSet.is_extra ? (
                        '+ дод.'
                      ) : sessSet.completed ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
                      ) : (
                        'Пропущено'
                      )}
                    </span>
                  )}
                </div>

                {isDoneMode && diff && (diff.planSummary || diff.repsDiff || diff.weightDiff || diff.durationDiff || diff.rpeDiff) && (
                  <div className="pl-8 flex flex-wrap items-center gap-1 text-[10px] font-mono tabular-nums">
                    {diff.planSummary && (
                      <span className="text-on-surface-subtle font-sans">План: {diff.planSummary}</span>
                    )}
                    {diff.repsDiff != null && diff.repsDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-medium ${
                          diff.repsDiff > 0
                            ? 'bg-success/10 text-success'
                            : 'bg-warning/10 text-warning'
                        }`}
                      >
                        {diff.repsDiff > 0 ? `+${diff.repsDiff}` : diff.repsDiff} повт
                      </span>
                    )}
                    {diff.weightDiff != null && diff.weightDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-medium ${
                          diff.weightDiff > 0
                            ? 'bg-success/10 text-success'
                            : 'bg-warning/10 text-warning'
                        }`}
                      >
                        {diff.weightDiff > 0 ? `+${formatNum(diff.weightDiff)}` : formatNum(diff.weightDiff)} кг
                      </span>
                    )}
                    {diff.durationDiff != null && diff.durationDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-medium ${
                          diff.durationDiff > 0
                            ? 'bg-success/10 text-success'
                            : 'bg-warning/10 text-warning'
                        }`}
                      >
                        {diff.durationDiff > 0 ? `+${diff.durationDiff}` : diff.durationDiff} с
                      </span>
                    )}
                    {diff.rpeDiff != null && diff.rpeDiff !== 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-medium ${
                          diff.rpeDiff >= 1
                            ? 'bg-danger/10 text-danger'
                            : diff.rpeDiff <= -1
                            ? 'bg-surface-elevated text-on-surface-muted'
                            : 'bg-surface-elevated text-on-surface-subtle'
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
