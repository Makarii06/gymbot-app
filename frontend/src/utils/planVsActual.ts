import type { SessionExerciseSet, TrainingSession } from '../types';
import { formatDuration, formatNum, formatRepsRange } from './format';

export type SetDiffStatus = 'extra' | 'missed' | 'on_target' | 'below' | 'above' | 'no_plan';

export interface SetPlanVsActual {
  status: SetDiffStatus;
  planSummary: string | null;
  repsDiff: number | null;
  weightDiff: number | null;
  durationDiff: number | null;
  rpeDiff: number | null;
  hasAnyDeviation: boolean;
}

export interface SessionComparisonSummary {
  plannedCount: number;
  completedPlannedCount: number;
  missedCount: number;
  extraCount: number;
  completionPct: number;
  avgRpeDelta: number | null;
  onTargetCount: number;
  belowTargetCount: number;
  aboveTargetCount: number;
}

export function formatPlanSummary(set: SessionExerciseSet): string | null {
  const parts: string[] = [];
  const repsStr = formatRepsRange(set.planned_reps, set.planned_reps_max);
  const weightStr = formatNum(set.planned_weight);
  const durStr = set.planned_duration_sec ? formatDuration(set.planned_duration_sec) : '';
  const rpeStr = formatNum(set.planned_rpe);

  if (repsStr && weightStr) {
    parts.push(`${repsStr} × ${weightStr} кг`);
  } else if (repsStr) {
    parts.push(`${repsStr} повт`);
  } else if (weightStr) {
    parts.push(`${weightStr} кг`);
  }
  if (durStr) parts.push(durStr);
  if (rpeStr) parts.push(`@${rpeStr}`);

  return parts.length > 0 ? parts.join(' · ') : null;
}

export function analyzeSetPlanVsActual(set: SessionExerciseSet): SetPlanVsActual {
  if (set.is_extra) {
    return {
      status: 'extra',
      planSummary: null,
      repsDiff: null,
      weightDiff: null,
      durationDiff: null,
      rpeDiff: null,
      hasAnyDeviation: true,
    };
  }

  const planSummary = formatPlanSummary(set);

  if (!set.completed) {
    return {
      status: 'missed',
      planSummary,
      repsDiff: null,
      weightDiff: null,
      durationDiff: null,
      rpeDiff: null,
      hasAnyDeviation: true,
    };
  }

  if (!planSummary) {
    return {
      status: 'no_plan',
      planSummary: null,
      repsDiff: null,
      weightDiff: null,
      durationDiff: null,
      rpeDiff: null,
      hasAnyDeviation: false,
    };
  }

  let repsDiff: number | null = null;
  if (set.actual_reps != null && set.planned_reps != null) {
    if (set.planned_reps_max != null && set.planned_reps_max > set.planned_reps) {
      if (set.actual_reps < set.planned_reps) {
        repsDiff = set.actual_reps - set.planned_reps;
      } else if (set.actual_reps > set.planned_reps_max) {
        repsDiff = set.actual_reps - set.planned_reps_max;
      } else {
        repsDiff = 0;
      }
    } else {
      repsDiff = set.actual_reps - set.planned_reps;
    }
  }

  let weightDiff: number | null = null;
  if (set.actual_weight != null && set.planned_weight != null) {
    weightDiff = Math.round((Number(set.actual_weight) - Number(set.planned_weight)) * 100) / 100;
  }

  let durationDiff: number | null = null;
  if (set.actual_duration_sec != null && set.planned_duration_sec != null) {
    durationDiff = set.actual_duration_sec - set.planned_duration_sec;
  }

  let rpeDiff: number | null = null;
  if (set.actual_rpe != null && set.planned_rpe != null) {
    rpeDiff = Math.round((Number(set.actual_rpe) - Number(set.planned_rpe)) * 10) / 10;
  }

  const below =
    (repsDiff != null && repsDiff < 0) ||
    (weightDiff != null && weightDiff < 0) ||
    (durationDiff != null && durationDiff < 0);
  const above =
    (repsDiff != null && repsDiff > 0) ||
    (weightDiff != null && weightDiff > 0) ||
    (durationDiff != null && durationDiff > 0);
  const rpeHarder = rpeDiff != null && rpeDiff >= 1.0;
  const rpeEasier = rpeDiff != null && rpeDiff <= -1.0;

  let status: SetDiffStatus = 'on_target';
  if (below) status = 'below';
  else if (above) status = 'above';

  const hasAnyDeviation = below || above || rpeHarder || rpeEasier;

  return {
    status,
    planSummary,
    repsDiff,
    weightDiff,
    durationDiff,
    rpeDiff,
    hasAnyDeviation,
  };
}

export function computeSessionComparison(session: TrainingSession): SessionComparisonSummary {
  let plannedCount = 0;
  let completedPlannedCount = 0;
  let missedCount = 0;
  let extraCount = 0;
  let onTargetCount = 0;
  let belowTargetCount = 0;
  let aboveTargetCount = 0;
  const rpeDeltas: number[] = [];

  for (const se of session.exercises || []) {
    for (const s of se.sets || []) {
      const diff = analyzeSetPlanVsActual(s);
      if (s.is_extra) {
        if (s.completed) extraCount += 1;
        continue;
      }
      plannedCount += 1;
      if (s.completed) {
        completedPlannedCount += 1;
        if (diff.status === 'below') belowTargetCount += 1;
        else if (diff.status === 'above') aboveTargetCount += 1;
        else onTargetCount += 1;
        if (diff.rpeDiff != null) rpeDeltas.push(diff.rpeDiff);
      } else {
        missedCount += 1;
      }
    }
  }

  const completionPct =
    plannedCount > 0 ? Math.round((completedPlannedCount / plannedCount) * 100) : 0;
  const avgRpeDelta =
    rpeDeltas.length > 0
      ? Math.round((rpeDeltas.reduce((acc, v) => acc + v, 0) / rpeDeltas.length) * 10) / 10
      : null;

  return {
    plannedCount,
    completedPlannedCount,
    missedCount,
    extraCount,
    completionPct,
    avgRpeDelta,
    onTargetCount,
    belowTargetCount,
    aboveTargetCount,
  };
}
