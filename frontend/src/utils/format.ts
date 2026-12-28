import type { LastSetInfo, SessionExerciseSet, TrackingType, WorkoutSetTemplate } from '../types';

export interface SetColumns {
  reps: boolean;
  weight: boolean;
  duration: boolean;
  rpe: boolean;
}

export function formatNum(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return String(n);
}

/** Повертає 1-based номер робочого підходу для кожного елемента списку (для is_warmup — 0). */
export function computeWorkIndices(sets: Array<{ is_warmup: boolean }>): number[] {
  let workNum = 0;
  return sets.map((s) => {
    if (s.is_warmup) return 0;
    workNum += 1;
    return workNum;
  });
}

export function formatRepsRange(min?: number | null, max?: number | null): string {
  if (min != null && max != null && max > min) {
    return `${min}-${max}`;
  }
  if (min != null) return String(min);
  if (max != null) return String(max);
  return '';
}

export function parseRepsRange(raw: string): { min: number | null; max: number | null } {
  const cleaned = raw.trim().replace(/[–—−]/g, '-').replace(/\s+/g, '');
  if (!cleaned) return { min: null, max: null };

  const parts = cleaned.split('-').filter((p) => p !== '');
  if (parts.length === 0) return { min: null, max: null };

  const a = parseInt(parts[0], 10);
  if (!Number.isFinite(a) || a < 0) return { min: null, max: null };

  if (parts.length === 1) {
    return { min: a, max: null };
  }

  const b = parseInt(parts[1], 10);
  if (!Number.isFinite(b) || b < 0) {
    return { min: a, max: null };
  }

  if (a === b) return { min: a, max: null };
  return a < b ? { min: a, max: b } : { min: b, max: a };
}

export function parseRpe(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(1, Math.min(10, n));
  return Math.round(clamped * 10) / 10;
}

export function countActiveColumns(cols: SetColumns): number {
  return (
    (cols.reps ? 1 : 0) +
    (cols.weight ? 1 : 0) +
    (cols.duration ? 1 : 0) +
    (cols.rpe ? 1 : 0)
  );
}

export function formatDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '0 с';
  const total = Math.round(sec);
  if (total < 60) return `${total} с`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s > 0 ? `${m} хв ${s} с` : `${m} хв`;
}

export function detectTemplateColumns(
  sets: WorkoutSetTemplate[],
  trackingType: TrackingType = 'reps'
): SetColumns {
  const hasReps = sets.some((s) => s.target_reps != null || s.target_reps_max != null);
  const hasWeight = sets.some((s) => s.target_weight != null);
  const hasDuration = sets.some((s) => (s.target_duration_sec ?? 0) > 0);
  const hasRpe = sets.some((s) => s.target_rpe != null);

  if (!hasReps && !hasWeight && !hasDuration && !hasRpe) {
    if (trackingType === 'duration') {
      return { reps: false, weight: false, duration: true, rpe: false };
    }
    return { reps: true, weight: true, duration: false, rpe: false };
  }
  return {
    reps: hasReps,
    weight: hasWeight,
    duration: hasDuration,
    rpe: hasRpe,
  };
}

export function detectSessionColumns(
  sets: SessionExerciseSet[],
  lastSets?: LastSetInfo[],
  trackingType: TrackingType = 'reps'
): SetColumns {
  const hasReps = sets.some(
    (s) => s.planned_reps != null || s.planned_reps_max != null || s.actual_reps != null
  );
  const hasWeight = sets.some((s) => s.planned_weight != null || s.actual_weight != null);
  const hasDuration = sets.some(
    (s) => (s.planned_duration_sec ?? 0) > 0 || (s.actual_duration_sec ?? 0) > 0
  );
  const hasRpe = sets.some((s) => s.planned_rpe != null || s.actual_rpe != null);
  const hasLastWeight = (lastSets || []).some((ls) => ls.weight != null);

  if (!hasReps && !hasWeight && !hasDuration && !hasRpe) {
    if (trackingType === 'duration') {
      return { reps: false, weight: false, duration: true, rpe: false };
    }
    return { reps: true, weight: true, duration: false, rpe: false };
  }
  return {
    reps: hasReps,
    weight: hasWeight || hasRpe || (hasReps && !hasDuration && hasLastWeight),
    duration: hasDuration,
    rpe: hasRpe,
  };
}

export function formatLastSetsSummary(lastSets?: LastSetInfo[]): string | null {
  if (!lastSets || lastSets.length === 0) return null;
  const formatted = lastSets
    .slice(0, 4)
    .map((ls) => {
      let base = '';
      if (ls.duration_sec && !ls.reps) {
        base = ls.weight != null ? `${formatNum(ls.weight)}×${ls.duration_sec}с` : `${ls.duration_sec}с`;
      } else if (ls.weight != null && ls.reps != null) {
        base = `${formatNum(ls.weight)}×${ls.reps}`;
      } else if (ls.reps != null) {
        base = `${ls.reps} повт`;
      } else if (ls.duration_sec) {
        base = `${ls.duration_sec}с`;
      } else if (ls.weight != null) {
        base = `${formatNum(ls.weight)} кг`;
      }
      if (!base && ls.rpe == null) return '';
      if (ls.rpe != null) {
        return base ? `${base} @${formatNum(ls.rpe)}` : `@${formatNum(ls.rpe)}`;
      }
      return base;
    })
    .filter(Boolean);

  return formatted.length > 0 ? formatted.join(', ') : null;
}
