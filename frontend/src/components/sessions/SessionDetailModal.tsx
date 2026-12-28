import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { useSessionRealtime } from '../../hooks/useSessionRealtime';
import { haptic } from '../../hooks/useTelegram';
import { Exercise, LastSetInfo, SessionExercise, SessionExerciseSet, WorkoutDay } from '../../types';
import {
  computeWorkIndices,
  countActiveColumns,
  detectSessionColumns,
  formatLastSetsSummary,
  formatNum,
  formatRepsRange,
  parseRepsRange,
  parseRpe,
  SetColumns,
} from '../../utils/format';
import { CalendarPickerModal } from '../modals/CalendarPickerModal';
import { ExerciseInfoModal } from '../modals/ExerciseInfoModal';
import { ExerciseSelectorModal } from '../modals/ExerciseSelectorModal';
import { FullscreenModal } from '../modals/FullscreenModal';
import { PopupModal } from '../modals/PopupModal';
import { TemplateSelectorModal } from '../modals/TemplateSelectorModal';
import { analyzeSetPlanVsActual, computeSessionComparison } from '../../utils/planVsActual';
import { AddSetDragBar } from '../sets/AddSetDragBar';
import { ColumnConfigButton } from '../sets/ColumnConfigButton';
import { SetIndexBadge } from '../sets/SetIndexBadge';
import { StepByStepModal } from './StepByStepModal';

const fmt2 = (n: number) => String(n).padStart(2, '0');

const formatElapsed = (startedAt: string | null | undefined): string => {
  if (!startedAt) return '00:00:00';
  const startMs = new Date(startedAt.endsWith('Z') ? startedAt : startedAt + 'Z').getTime();
  const ms = Math.max(0, Date.now() - startMs);
  const s = Math.floor(ms / 1000);
  return `${fmt2(Math.floor(s / 3600))}:${fmt2(Math.floor((s % 3600) / 60))}:${fmt2(s % 60)}`;
};

const formatDuration = (startedAt?: string | null, finishedAt?: string | null): string => {
  if (!startedAt) return '—';
  const endMs = finishedAt
    ? new Date(finishedAt.endsWith('Z') ? finishedAt : finishedAt + 'Z').getTime()
    : Date.now();
  const ms = endMs - new Date(startedAt.endsWith('Z') ? startedAt : startedAt + 'Z').getTime();
  const s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} год ${fmt2(m)} хв`;
  return `${m} хв`;
};

const getTodayStr = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const fmtVal = formatNum;

interface SessionSetDraft {
  reps: string;
  weight: string;
  dur: string;
  rpe: string;
}

function getInitialRepsInput(set: SessionExerciseSet, isPlanned: boolean): string {
  if (isPlanned) return formatRepsRange(set.planned_reps, set.planned_reps_max);
  if (set.actual_reps != null) return fmtVal(set.actual_reps);
  // Якщо задано діапазон (наприклад 8-12), лишаємо поле порожнім і показуємо діапазон як placeholder
  if (set.planned_reps_max != null) return '';
  return fmtVal(set.planned_reps);
}

// ─── SessionSetRow ─────────────────────────────────────────

interface SessionSetRowProps {
  canEditPlan: boolean;
  cols: SetColumns;
  lastSetRef?: LastSetInfo;
  set: SessionExerciseSet;
  workIndex: number;
  sessionId: number;
  seId: number;
  sessionStatus: string;
  onDraftChange: (setId: number, draft: SessionSetDraft) => void;
  onUpdated: (updatedSet: SessionExerciseSet) => void;
  onDuplicate: (set: SessionExerciseSet) => void;
  onDelete: (setId: number) => void;
}

const SessionSetRow: React.FC<SessionSetRowProps> = ({
  canEditPlan,
  cols,
  lastSetRef,
  set,
  workIndex,
  sessionId,
  seId,
  sessionStatus,
  onDraftChange,
  onUpdated,
  onDuplicate,
  onDelete,
}) => {
  const isPlanned = sessionStatus === 'PLANNED';
  const isActive = sessionStatus === 'IN_PROGRESS';
  const isDone = sessionStatus === 'DONE';

  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-12 flex-shrink-0' : 'flex-1 min-w-0';

  const initReps = getInitialRepsInput(set, isPlanned);
  const initWeight = isPlanned
    ? fmtVal(set.planned_weight)
    : fmtVal(set.actual_weight ?? set.planned_weight);
  const initDur = isPlanned
    ? fmtVal(set.planned_duration_sec)
    : fmtVal(set.actual_duration_sec ?? set.planned_duration_sec);
  const initRpe = isPlanned ? fmtVal(set.planned_rpe) : fmtVal(set.actual_rpe);

  const [reps, setReps] = useState(initReps);
  const [weight, setWeight] = useState(initWeight);
  const [dur, setDur] = useState(initDur);
  const [rpe, setRpe] = useState(initRpe);
  const [saving, setSaving] = useState(false);
  const [warmupSaving, setWarmupSaving] = useState(false);

  useEffect(() => {
    const nextReps = getInitialRepsInput(set, isPlanned);
    const nextWeight = isPlanned ? fmtVal(set.planned_weight) : fmtVal(set.actual_weight ?? set.planned_weight);
    const nextDur = isPlanned ? fmtVal(set.planned_duration_sec) : fmtVal(set.actual_duration_sec ?? set.planned_duration_sec);
    const nextRpe = isPlanned ? fmtVal(set.planned_rpe) : fmtVal(set.actual_rpe);
    setReps(nextReps);
    setWeight(nextWeight);
    setDur(nextDur);
    setRpe(nextRpe);
    onDraftChange(set.id, { reps: nextReps, weight: nextWeight, dur: nextDur, rpe: nextRpe });
  }, [
    set.id,
    set.planned_reps,
    set.planned_reps_max,
    set.planned_weight,
    set.planned_duration_sec,
    set.planned_rpe,
    set.actual_reps,
    set.actual_weight,
    set.actual_duration_sec,
    set.actual_rpe,
    isPlanned,
    onDraftChange,
  ]);

  const buildPayload = (opts?: { forComplete?: boolean; overrideReps?: string; overrideRpe?: string }) => {
    const rVal = opts?.overrideReps ?? reps;
    const rpeVal = opts?.overrideRpe ?? rpe;
    if (isPlanned) {
      const parsedReps = parseRepsRange(rVal);
      const parsedWeight = weight !== '' ? parseFloat(weight) : null;
      const parsedDur = dur !== '' ? parseInt(dur, 10) : null;
      const parsedRpe = parseRpe(rpeVal);
      return {
        planned_reps: parsedReps.min,
        planned_reps_max: parsedReps.max,
        planned_weight: parsedWeight != null && Number.isFinite(parsedWeight) ? parsedWeight : null,
        planned_duration_sec: parsedDur != null && Number.isFinite(parsedDur) ? parsedDur : null,
        planned_rpe: parsedRpe,
      };
    }

    const parsedReps = rVal !== '' ? parseInt(rVal, 10) : null;
    const parsedWeight = weight !== '' ? parseFloat(weight) : null;
    const parsedDur = dur !== '' ? parseInt(dur, 10) : null;
    const parsedRpe = parseRpe(rpeVal);

    return {
      actual_reps:
        parsedReps != null && Number.isFinite(parsedReps)
          ? parsedReps
          : opts?.forComplete
          ? set.planned_reps ?? null
          : null,
      actual_weight:
        parsedWeight != null && Number.isFinite(parsedWeight)
          ? parsedWeight
          : opts?.forComplete
          ? set.planned_weight != null
            ? parseFloat(String(set.planned_weight))
            : null
          : null,
      actual_duration_sec:
        parsedDur != null && Number.isFinite(parsedDur)
          ? parsedDur
          : opts?.forComplete
          ? set.planned_duration_sec ?? null
          : null,
      actual_rpe:
        parsedRpe != null
          ? parsedRpe
          : opts?.forComplete && set.planned_rpe != null
          ? parseFloat(String(set.planned_rpe))
          : null,
    };
  };

  const handleComplete = async () => {
    if (isPlanned) return;
    setSaving(true);
    try {
      const updated = await api.updateSessionSet(sessionId, seId, set.id, {
        ...buildPayload({ forComplete: true }),
        completed: !set.completed,
      });
      haptic.success();
      onUpdated(updated);
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  const handleBlurSave = async (overrideReps?: string, overrideRpe?: string) => {
    if (isPlanned && !canEditPlan) return;
    if (set.completed && isActive) return;
    try {
      const updated = await api.updateSessionSet(
        sessionId,
        seId,
        set.id,
        buildPayload({ overrideReps, overrideRpe })
      );
      onUpdated(updated);
    } catch (e) {
      console.error(e);
    }
  };

  const handleRepsBlur = () => {
    if (isPlanned) {
      const parsed = parseRepsRange(reps);
      const normalized = formatRepsRange(parsed.min, parsed.max);
      setReps(normalized);
      onDraftChange(set.id, { reps: normalized, weight, dur, rpe });
      handleBlurSave(normalized);
    } else {
      handleBlurSave();
    }
  };

  const handleRpeBlur = () => {
    const parsed = parseRpe(rpe);
    const normalized = formatNum(parsed);
    setRpe(normalized);
    onDraftChange(set.id, { reps, weight, dur, rpe: normalized });
    handleBlurSave(undefined, normalized);
  };

  const handleSetWarmup = async (nextWarmup: boolean) => {
    if (!canEditPlan && !set.is_extra) return;
    setWarmupSaving(true);
    try {
      const updated = await api.updateSessionSet(sessionId, seId, set.id, {
        is_warmup: nextWarmup,
      });
      onUpdated(updated);
    } catch (e) {
      console.error(e);
    } finally {
      setWarmupSaving(false);
    }
  };

  const canDeleteRow = canEditPlan || !!set.is_extra;

  const handleDeleteClick = () => {
    if (!canDeleteRow) return;
    onDelete(set.id);
  };

  const isWarmup = set.is_warmup;
  const isCompleted = set.completed;
  const showComplete = isActive || isDone;
  const inputDisabled = (isCompleted && isActive) || (isPlanned && !canEditPlan);
  const diff = isDone ? analyzeSetPlanVsActual(set) : null;

  const hasRangeTarget = !isPlanned && set.planned_reps_max != null;
  const repsPlaceholder = hasRangeTarget
    ? formatRepsRange(set.planned_reps, set.planned_reps_max)
    : lastSetRef?.reps != null
    ? formatNum(lastSetRef.reps)
    : 'повт';
  const repsPlaceholderClass = hasRangeTarget
    ? 'placeholder-blue-300/60'
    : lastSetRef?.reps != null
    ? 'placeholder-gray-400/65'
    : 'placeholder-gray-500';

  const weightPlaceholder = lastSetRef?.weight != null ? formatNum(lastSetRef.weight) : 'кг';
  const weightPlaceholderClass = lastSetRef?.weight != null ? 'placeholder-gray-400/65' : 'placeholder-gray-500';

  const durPlaceholder = lastSetRef?.duration_sec != null ? formatNum(lastSetRef.duration_sec) : 'с';
  const durPlaceholderClass = lastSetRef?.duration_sec != null ? 'placeholder-gray-400/65' : 'placeholder-gray-500';

  const rpePlaceholder = !isPlanned && set.planned_rpe != null ? formatNum(set.planned_rpe) : 'RPE';
  const rpePlaceholderClass = !isPlanned && set.planned_rpe != null ? 'placeholder-violet-300/60' : 'placeholder-gray-500';

  const canToggleBadge = canEditPlan || !!set.is_extra;

  return (
    <div
      className={`px-2 py-2 rounded-xl transition-all space-y-1 ${
        set.is_extra
          ? 'bg-cyan-950/25 border border-cyan-800/35'
          : isCompleted
          ? 'bg-emerald-900/20 border border-emerald-800/30'
          : isDone && !isCompleted
          ? 'bg-rose-950/20 border border-rose-900/35 opacity-80'
          : isWarmup
          ? 'bg-amber-900/10 border border-amber-800/20'
          : 'bg-slate-800/60 border border-slate-700/50'
      }`}
    >
      <div className="flex items-center gap-1.5">
        <SetIndexBadge
          isWarmup={isWarmup}
          workIndex={workIndex}
          disabled={!canToggleBadge}
          saving={warmupSaving}
          onSetWarmup={handleSetWarmup}
          onDuplicate={canEditPlan ? () => onDuplicate(set) : undefined}
        />

      {cols.reps && (
        <input
          type={isPlanned ? 'text' : 'number'}
          inputMode={isPlanned ? 'text' : 'numeric'}
          min={isPlanned ? undefined : '0'}
          placeholder={repsPlaceholder}
          value={reps}
          onChange={(e) => {
            const v = e.target.value;
            setReps(v);
            onDraftChange(set.id, { reps: v, weight, dur, rpe });
          }}
          onBlur={handleRepsBlur}
          disabled={inputDisabled}
          className={`flex-1 min-w-0 text-center text-sm py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-white ${repsPlaceholderClass} focus:outline-none focus:border-blue-500 disabled:opacity-40 transition`}
        />
      )}

      {cols.reps && cols.weight && (
        <span className="text-gray-500 text-xs flex-shrink-0 select-none w-3 text-center">×</span>
      )}

      {cols.weight && (
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="0.5"
          placeholder={weightPlaceholder}
          value={weight}
          onChange={(e) => {
            const v = e.target.value;
            setWeight(v);
            onDraftChange(set.id, { reps, weight: v, dur, rpe });
          }}
          onBlur={() => handleBlurSave()}
          disabled={inputDisabled}
          className={`flex-1 min-w-0 text-center text-sm py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-white ${weightPlaceholderClass} focus:outline-none focus:border-blue-500 disabled:opacity-40 transition`}
        />
      )}

      {cols.duration && (
        <input
          type="number"
          inputMode="numeric"
          min="0"
          placeholder={durPlaceholder}
          value={dur}
          onChange={(e) => {
            const v = e.target.value;
            setDur(v);
            onDraftChange(set.id, { reps, weight, dur: v, rpe });
          }}
          onBlur={() => handleBlurSave()}
          disabled={inputDisabled}
          className={`${compactExtraClass} text-center text-sm py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-cyan-300 ${durPlaceholderClass} focus:outline-none focus:border-cyan-500 disabled:opacity-40 transition`}
        />
      )}

      {cols.rpe && (
        <input
          type="number"
          inputMode="decimal"
          min="1"
          max="10"
          step="0.5"
          placeholder={rpePlaceholder}
          value={rpe}
          onChange={(e) => {
            const v = e.target.value;
            setRpe(v);
            onDraftChange(set.id, { reps, weight, dur, rpe: v });
          }}
          onBlur={handleRpeBlur}
          disabled={inputDisabled}
          className={`${compactExtraClass} text-center text-sm py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-violet-300 ${rpePlaceholderClass} focus:outline-none focus:border-violet-500 disabled:opacity-40 transition`}
        />
      )}

      {showComplete && (
        <button
          onClick={handleComplete}
          disabled={saving}
          className={`w-8 h-8 flex-shrink-0 rounded-lg flex items-center justify-center text-sm transition ${
            isCompleted
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-700 text-gray-400 hover:bg-emerald-700/50 hover:text-emerald-400'
          }`}
        >
          {saving ? (
            <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
          ) : (
            '✓'
          )}
        </button>
      )}

      {canDeleteRow && (
        <button
          type="button"
          onClick={handleDeleteClick}
          title={set.is_extra ? 'Видалити додатковий підхід' : 'Видалити підхід'}
          className="w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center text-xs text-gray-600 hover:text-red-400 hover:bg-red-900/20 transition"
        >
          ✕
        </button>
      )}
      {!canDeleteRow && canEditPlan && <span className="w-7 flex-shrink-0" />}
      </div>

      {/* Компактна мітка "+ дод." під час тренування */}
      {!isDone && set.is_extra && (
        <div className="pl-8 flex items-center gap-1.5 text-[10px]">
          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/25 font-semibold">
            + дод. підхід
          </span>
        </div>
      )}

      {/* Рядковий розбір План vs Факт у DONE-сесіях */}
      {isDone && diff && (diff.status === 'extra' || diff.status === 'missed' || diff.planSummary) && (
        <div className="pl-8 flex flex-wrap items-center gap-1 text-[10px]">
          {diff.status === 'extra' && (
            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/25 font-semibold">
              + дод.
            </span>
          )}
          {diff.status === 'missed' && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/25 font-semibold">
              Пропущено
            </span>
          )}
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
};

// ─── SessionExerciseBlock ──────────────────────────────────

interface SessionExerciseBlockProps {
  canEditPlan: boolean;
  canAddExtraSet: boolean;
  se: SessionExercise;
  sessionId: number;
  sessionStatus: string;
  onSetUpdated: (updatedSet: SessionExerciseSet) => void;
  onSetDeleted: (setId: number) => void;
  onAddSets: (
    count: number,
    source?: { reps?: number; repsMax?: number; weight?: number; dur?: number; rpe?: number; isWarmup?: boolean }
  ) => Promise<void>;
  onRemove: () => void;
  onInfoOpen: (ex: Exercise | null | undefined) => void;
  isDragging: boolean;
  isDragOver: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

const SessionExerciseBlock: React.FC<SessionExerciseBlockProps> = ({
  canEditPlan,
  canAddExtraSet,
  se,
  sessionId,
  sessionStatus,
  onSetUpdated,
  onSetDeleted,
  onAddSets,
  onRemove,
  onInfoOpen,
  isDragging,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}) => {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const removeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [addingSets, setAddingSets] = useState(false);
  const [applyingLastSets, setApplyingLastSets] = useState(false);
  const draftsRef = useRef<Record<number, SessionSetDraft>>({});
  const [, setDraftVersion] = useState(0);
  const handleDraftChange = useCallback((setId: number, draft: SessionSetDraft) => {
    draftsRef.current[setId] = draft;
    setDraftVersion((v) => v + 1);
  }, []);
  const ex = se.exercise;
  const firstImg = (ex?.media || []).find((m) => m.media_type === 'image');
  const isActive = sessionStatus === 'IN_PROGRESS';
  const workIndices = computeWorkIndices(se.sets);
  const nextWorkIndex = se.sets.filter((s) => !s.is_warmup).length + 1;
  const lastSet = se.sets[se.sets.length - 1];
  const lastDraft = lastSet ? draftsRef.current[lastSet.id] : undefined;
  const isPlanned = sessionStatus === 'PLANNED';
  const previewReps = lastDraft
    ? lastDraft.reps
    : lastSet
    ? getInitialRepsInput(lastSet, isPlanned)
    : '';
  const previewWeight = lastDraft
    ? lastDraft.weight
    : isPlanned
    ? fmtVal(lastSet?.planned_weight)
    : fmtVal(lastSet?.actual_weight ?? lastSet?.planned_weight);
  const previewDur = lastDraft
    ? lastDraft.dur
    : isPlanned
    ? fmtVal(lastSet?.planned_duration_sec)
    : fmtVal(lastSet?.actual_duration_sec ?? lastSet?.planned_duration_sec);
  const previewRpe = lastDraft
    ? lastDraft.rpe
    : isPlanned
    ? fmtVal(lastSet?.planned_rpe)
    : fmtVal(lastSet?.actual_rpe);

  const handleBarAddSets = async (count: number) => {
    if (addingSets) return;
    setAddingSets(true);
    try {
      const parsedReps = isPlanned
        ? parseRepsRange(previewReps)
        : { min: previewReps !== '' ? parseInt(previewReps, 10) : null, max: lastSet?.planned_reps_max ?? null };
      const parsedWeight = previewWeight !== '' ? parseFloat(previewWeight) : undefined;
      const parsedDur = previewDur !== '' ? parseInt(previewDur, 10) : undefined;
      const parsedRpe = parseRpe(previewRpe);
      const src = {
        reps: parsedReps.min ?? undefined,
        repsMax: parsedReps.max ?? undefined,
        weight: parsedWeight != null && Number.isFinite(parsedWeight) ? parsedWeight : undefined,
        dur: parsedDur != null && Number.isFinite(parsedDur) ? parsedDur : undefined,
        rpe: parsedRpe ?? undefined,
        isWarmup: false,
      };
      await onAddSets(count, src);
    } finally {
      setAddingSets(false);
    }
  };

  const handleDuplicateSet = async (target: SessionExerciseSet) => {
    if (addingSets) return;
    setAddingSets(true);
    try {
      const d = draftsRef.current[target.id];
      const rStr = d ? d.reps : getInitialRepsInput(target, isPlanned);
      const wStr = d ? d.weight : isPlanned ? fmtVal(target.planned_weight) : fmtVal(target.actual_weight ?? target.planned_weight);
      const durStr = d ? d.dur : isPlanned ? fmtVal(target.planned_duration_sec) : fmtVal(target.actual_duration_sec ?? target.planned_duration_sec);
      const rpeStr = d ? d.rpe : isPlanned ? fmtVal(target.planned_rpe) : fmtVal(target.actual_rpe);
      const parsedReps = isPlanned
        ? parseRepsRange(rStr)
        : { min: rStr !== '' ? parseInt(rStr, 10) : target.planned_reps ?? null, max: target.planned_reps_max ?? null };
      const parsedWeight = wStr !== '' ? parseFloat(wStr) : undefined;
      const parsedDur = durStr !== '' ? parseInt(durStr, 10) : undefined;
      const parsedRpe = parseRpe(rpeStr);
      await onAddSets(1, {
        reps: parsedReps.min ?? undefined,
        repsMax: parsedReps.max ?? undefined,
        weight: parsedWeight != null && Number.isFinite(parsedWeight) ? parsedWeight : undefined,
        dur: parsedDur != null && Number.isFinite(parsedDur) ? parsedDur : undefined,
        rpe: parsedRpe ?? (target.planned_rpe != null ? parseFloat(String(target.planned_rpe)) : undefined),
        isWarmup: target.is_warmup,
      });
    } finally {
      setAddingSets(false);
    }
  };

  const [cols, setCols] = useState<SetColumns>(() =>
    detectSessionColumns(se.sets, se.last_sets, se.exercise?.tracking_type)
  );

  // Лише вмикаємо колонки, якщо в підходах з'явились відповідні дані
  useEffect(() => {
    const hasReps = se.sets.some(
      (s) => s.planned_reps != null || s.planned_reps_max != null || s.actual_reps != null
    );
    const hasWeight = se.sets.some((s) => s.planned_weight != null || s.actual_weight != null);
    const hasDuration = se.sets.some(
      (s) => (s.planned_duration_sec ?? 0) > 0 || (s.actual_duration_sec ?? 0) > 0
    );
    const hasRpe = se.sets.some((s) => s.planned_rpe != null || s.actual_rpe != null);
    setCols((prev) => {
      const next = {
        reps: prev.reps || hasReps,
        weight: prev.weight || hasWeight || hasRpe,
        duration: prev.duration || hasDuration,
        rpe: prev.rpe || hasRpe,
      };
      if (
        next.reps === prev.reps &&
        next.weight === prev.weight &&
        next.duration === prev.duration &&
        next.rpe === prev.rpe
      ) {
        return prev;
      }
      return next;
    });
  }, [se.sets]);

  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-12 flex-shrink-0' : 'flex-1 min-w-0';

  const handleRemoveClick = () => {
    if (!canEditPlan) return;
    if (!confirmRemove) {
      setConfirmRemove(true);
      removeTimer.current = setTimeout(() => setConfirmRemove(false), 3000);
    } else {
      if (removeTimer.current) clearTimeout(removeTimer.current);
      onRemove();
    }
  };

  const [editingNote, setEditingNote] = useState(false);
  const [noteValue, setNoteValue] = useState(se.note || '');
  const noteInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setNoteValue(se.note || '');
  }, [se.note]);

  const handleNoteBlur = async () => {
    setEditingNote(false);
    if (!canEditPlan) return;
    if (noteValue !== (se.note || '')) {
      try {
        await api.updateSessionExercise(sessionId, se.id, { note: noteValue || null });
      } catch (e) {
        console.error(e);
      }
    }
  };

  const openNoteEdit = () => {
    if (!canEditPlan) return;
    setEditingNote(true);
    setTimeout(() => noteInputRef.current?.focus(), 50);
  };

  const lastSetsSummary = formatLastSetsSummary(se.last_sets);

  const fillableSets = (() => {
    if (!se.last_sets || se.last_sets.length === 0) return [];
    const targetSets = isPlanned
      ? se.sets.filter((s) => !s.is_warmup)
      : se.sets.filter((s) => !s.completed && !s.is_warmup);
    return targetSets
      .map((s, i) => {
        const ref = se.last_sets![Math.min(i, se.last_sets!.length - 1)];
        const patch: Record<string, number> = {};
        if (isPlanned) {
          if (!canEditPlan) return null;
          if (s.planned_weight == null && ref.weight != null) patch.planned_weight = ref.weight;
          if (s.planned_reps == null && s.planned_reps_max == null && ref.reps != null)
            patch.planned_reps = ref.reps;
          if (s.planned_duration_sec == null && ref.duration_sec != null)
            patch.planned_duration_sec = ref.duration_sec;
        } else {
          if (s.actual_weight == null && s.planned_weight == null && ref.weight != null)
            patch.actual_weight = ref.weight;
          if (
            s.actual_reps == null &&
            (s.planned_reps == null || s.planned_reps_max != null) &&
            ref.reps != null
          )
            patch.actual_reps = ref.reps;
          if (
            s.actual_duration_sec == null &&
            s.planned_duration_sec == null &&
            ref.duration_sec != null
          )
            patch.actual_duration_sec = ref.duration_sec;
        }
        return Object.keys(patch).length > 0 ? { set: s, patch } : null;
      })
      .filter((x): x is { set: SessionExerciseSet; patch: Record<string, number> } => x !== null);
  })();

  const handleApplyLastSets = async () => {
    if (applyingLastSets || fillableSets.length === 0) return;
    setApplyingLastSets(true);
    try {
      let enabledWeight = false;
      let enabledReps = false;
      let enabledDur = false;
      for (const { set: targetSet, patch } of fillableSets) {
        if ('actual_weight' in patch || 'planned_weight' in patch) enabledWeight = true;
        if ('actual_reps' in patch || 'planned_reps' in patch) enabledReps = true;
        if ('actual_duration_sec' in patch || 'planned_duration_sec' in patch) enabledDur = true;
        const updated = await api.updateSessionSet(sessionId, se.id, targetSet.id, patch);
        onSetUpdated(updated);
      }
      setCols((prev) => ({
        ...prev,
        weight: prev.weight || enabledWeight,
        reps: prev.reps || enabledReps,
        duration: prev.duration || enabledDur,
      }));
      haptic.selection();
    } catch (e) {
      console.error(e);
    } finally {
      setApplyingLastSets(false);
    }
  };

  return (
    <div
      draggable={canEditPlan}
      onDragStart={canEditPlan ? onDragStart : undefined}
      onDragOver={canEditPlan ? onDragOver : undefined}
      onDrop={canEditPlan ? onDrop : undefined}
      onDragEnd={canEditPlan ? onDragEnd : undefined}
      className={`bg-slate-900 border rounded-2xl overflow-hidden transition-all ${
        isDragOver
          ? 'border-blue-500 bg-slate-800/80 scale-[1.01]'
          : isDragging
          ? 'border-slate-700 opacity-40'
          : 'border-slate-800'
      }`}
    >
      <div className="flex items-center gap-2.5 p-3">
        {canEditPlan && (
          <div className="text-gray-600 text-base cursor-grab active:cursor-grabbing select-none flex-shrink-0">
            ⠿
          </div>
        )}

        <div
          className="w-10 h-10 rounded-xl overflow-hidden bg-slate-800 flex items-center justify-center flex-shrink-0 cursor-pointer"
          onClick={() => onInfoOpen(ex)}
        >
          {firstImg ? (
            <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
          ) : (
            <span className="text-lg">💪</span>
          )}
        </div>

        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onInfoOpen(ex)}>
          <p className="text-sm font-bold text-white truncate">{ex?.name || '—'}</p>
          {ex?.personal_note && (
            <p className="text-[11px] text-gray-400 truncate mt-0.5">
              {ex.personal_note}
            </p>
          )}
        </div>

        <ColumnConfigButton cols={cols} onChange={setCols} />

        {canEditPlan && (
          <button
            onClick={openNoteEdit}
            className="text-gray-500 hover:text-blue-400 text-sm px-1 flex-shrink-0 transition"
            title="Нотатка тренування"
          >
            ✏️
          </button>
        )}

        {canEditPlan && (
          <button
            onClick={handleRemoveClick}
            className={`text-xs px-2 py-1 rounded-lg transition flex-shrink-0 border ${
              confirmRemove
                ? 'bg-red-600/20 text-red-400 border-red-800'
                : 'text-gray-600 border-slate-700 hover:text-red-400 hover:border-red-900'
            }`}
          >
            {confirmRemove ? 'Видалити?' : '✕'}
          </button>
        )}
      </div>

      {lastSetsSummary && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-cyan-950/35 border border-cyan-800/30 rounded-xl flex items-center justify-between gap-2">
          <p className="text-[11px] text-cyan-300/90 truncate">↺ Минулого разу: {lastSetsSummary}</p>
          {fillableSets.length > 0 && (
            <button
              type="button"
              disabled={applyingLastSets}
              onClick={handleApplyLastSets}
              className="flex-shrink-0 px-2 py-0.5 rounded-lg bg-cyan-700/30 hover:bg-cyan-700/50 border border-cyan-600/40 text-[10px] font-semibold text-cyan-200 transition disabled:opacity-50"
            >
              {applyingLastSets ? '...' : '↺ Підставити'}
            </button>
          )}
        </div>
      )}

      {/* Коментар сесії */}
      {editingNote && canEditPlan ? (
        <div className="px-3 pb-2 flex items-start gap-2">
          <textarea
            ref={noteInputRef}
            value={noteValue}
            onChange={(e) => setNoteValue(e.target.value)}
            onBlur={handleNoteBlur}
            placeholder="Коментар на це тренування..."
            rows={2}
            className="flex-1 text-xs bg-slate-800 border border-blue-700/60 rounded-xl px-3 py-2 text-gray-300 placeholder-gray-600 focus:outline-none resize-none"
          />
          <button
            onMouseDown={(e) => {
              e.preventDefault();
              handleNoteBlur();
            }}
            className="w-9 h-9 flex items-center justify-center bg-blue-600 hover:bg-blue-500 rounded-xl text-white transition flex-shrink-0"
          >
            ✓
          </button>
        </div>
      ) : noteValue ? (
        <div
          className={`mx-3 mb-2 px-2.5 py-1.5 bg-slate-800/60 border border-slate-700/50 rounded-lg ${
            canEditPlan ? 'cursor-pointer hover:border-slate-600' : ''
          } transition`}
          onClick={openNoteEdit}
        >
          <p className="text-xs text-gray-400">💬 {noteValue}</p>
        </div>
      ) : null}

      <div className="flex items-center gap-1.5 px-4 pb-1 text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
        <div className="w-7 text-center flex-shrink-0">#</div>
        {cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
        {cols.reps && cols.weight && <div className="w-3 flex-shrink-0" />}
        {cols.weight && <div className="flex-1 min-w-0 text-center">Вага (кг)</div>}
        {cols.duration && <div className={`${compactExtraClass} text-center text-cyan-400/80`}>Сек</div>}
        {cols.rpe && <div className={`${compactExtraClass} text-center text-violet-400/80`}>RPE</div>}
        {(isActive || sessionStatus === 'DONE') && <div className="w-8 flex-shrink-0" />}
        {canEditPlan && <div className="w-7 flex-shrink-0" />}
      </div>

      <div className="px-2 pb-2.5 space-y-1">
        {se.sets.map((set, i) => {
          const lastSetRef =
            !set.is_warmup && se.last_sets && se.last_sets.length > 0 && workIndices[i] > 0
              ? se.last_sets[Math.min(workIndices[i] - 1, se.last_sets.length - 1)]
              : undefined;
          return (
            <SessionSetRow
              key={set.id}
              canEditPlan={canEditPlan}
              cols={cols}
              lastSetRef={lastSetRef}
              set={set}
              workIndex={workIndices[i]}
              sessionId={sessionId}
              seId={se.id}
              sessionStatus={sessionStatus}
              onDraftChange={handleDraftChange}
              onUpdated={onSetUpdated}
              onDuplicate={handleDuplicateSet}
              onDelete={onSetDeleted}
            />
          );
        })}

        {canEditPlan && (
          <AddSetDragBar
            onAddSets={handleBarAddSets}
            previewReps={previewReps}
            previewWeight={previewWeight}
            previewDur={previewDur}
            previewRpe={previewRpe}
            cols={cols}
            nextWorkIndex={nextWorkIndex}
            hasExistingSets={se.sets.length > 0}
            adding={addingSets}
          />
        )}

        {!canEditPlan && canAddExtraSet && (
          <button
            type="button"
            disabled={addingSets}
            onClick={async () => {
              if (addingSets) return;
              setAddingSets(true);
              try {
                await onAddSets(1);
              } finally {
                setAddingSets(false);
              }
            }}
            className="w-full py-2 rounded-xl border border-dashed border-cyan-700/60 bg-cyan-950/20 hover:bg-cyan-950/40 text-xs font-semibold text-cyan-300 transition disabled:opacity-50"
          >
            {addingSets ? 'Додавання...' : '+ Додатковий підхід'}
          </button>
        )}
      </div>
    </div>
  );
};

// ─── SessionDetailModal ────────────────────────────────────

interface SessionDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId: number | null;
  onUpdate: () => void;
  onSwitchSession?: (nextSessionId: number) => void;
  isNewlyCreated?: boolean;
  initialDefaultTitle?: string;
  zIndex?: number;
}

export const SessionDetailModal: React.FC<SessionDetailModalProps> = ({
  isOpen,
  onClose,
  sessionId,
  onUpdate,
  onSwitchSession,
  isNewlyCreated = false,
  initialDefaultTitle = '',
  zIndex = 150,
}) => {
  const queryClient = useQueryClient();
  const { data: user } = useQuery({ queryKey: ['me'], queryFn: api.getMe, enabled: isOpen });
  const {
    data: session,
    isLoading: loading,
    refetch,
  } = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => api.getSession(sessionId!),
    enabled: isOpen && !!sessionId,
  });

  const isViewingAsTrainerPreview = !!(session && user && session.owner_id !== user.id);
  const shouldConnectRealtime =
    isOpen &&
    !!session &&
    (session.status === 'IN_PROGRESS' || session.trainer_id != null || isViewingAsTrainerPreview);

  const { isConnected } = useSessionRealtime(sessionId, shouldConnectRealtime);

  const { data: liveSessions = [] } = useQuery({
    queryKey: ['coaching', 'live-sessions'],
    queryFn: api.getLiveSessions,
    enabled: isOpen && !!user?.is_trainer && isViewingAsTrainerPreview,
    refetchInterval: isOpen && !!user?.is_trainer && isViewingAsTrainerPreview ? 15000 : false,
  });

  const [timer, setTimer] = useState('00:00:00');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [titleInput, setTitleInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [restInput, setRestInput] = useState(90);
  const [showRestPicker, setShowRestPicker] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isTemplateSelectorOpen, setIsTemplateSelectorOpen] = useState(false);
  const [notifyingStudent, setNotifyingStudent] = useState(false);
  const [studentNotified, setStudentNotified] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  // Фідбек учня при завершенні сесії
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState<number | null>(null);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [finishingWithFeedback, setFinishingWithFeedback] = useState(false);

  // Дублювання / копіювання сесії на іншу дату
  const [isDuplicateOpen, setIsDuplicateOpen] = useState(false);
  const [dupDate, setDupDate] = useState<Date>(() => new Date());
  const [dupMode, setDupMode] = useState<'plan' | 'actual'>('plan');
  const [isDupDatePickerOpen, setIsDupDatePickerOpen] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateSaved, setTemplateSaved] = useState(false);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isExerciseSelectorOpen, setIsExerciseSelectorOpen] = useState(false);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [isStepByStepOpen, setIsStepByStepOpen] = useState(false);
  const [showStepHint, setShowStepHint] = useState(false);
  const progressBarRef = useRef<HTMLButtonElement>(null);

  const [dragSrcId, setDragSrcId] = useState<number | null>(null);
  const [dragOverId, setDragOverId] = useState<number | null>(null);

  useEffect(() => {
    if (session) {
      setTitleInput(session.title || '');
      setDescInput(session.description || '');
      setDateInput(session.planned_date || '');
      setRestInput(session.rest_duration_seconds ?? 90);
    }
  }, [session?.id, session?.title, session?.description, session?.planned_date, session?.rest_duration_seconds]);

  useEffect(() => {
    if (!isOpen) {
      setConfirmFinish(false);
      setConfirmDelete(false);
      setTemplateSaved(false);
      setShowRestPicker(false);
      setIsDatePickerOpen(false);
      setStudentNotified(false);
      setDragSrcId(null);
      setDragOverId(null);
    }
  }, [isOpen, sessionId]);

  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (session?.status === 'IN_PROGRESS' && session.started_at) {
      setTimer(formatElapsed(session.started_at));
      timerRef.current = setInterval(() => setTimer(formatElapsed(session.started_at)), 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [session?.status, session?.started_at]);

  const todayStr = getTodayStr();
  const isPlanned = session?.status === 'PLANNED';
  const isActive = session?.status === 'IN_PROGRESS';
  const isDone = session?.status === 'DONE';

  const isOwner = !!(session && user && session.owner_id === user.id);
  const isViewingAsTrainer = !!(session && user && session.owner_id !== user.id);
  const canEditPlan = session ? (isOwner ? session.trainer_id == null : true) : true;
  const canAddExtraSet = !canEditPlan && (isActive || isDone);

  const canStart = isPlanned && (session?.planned_date || '') <= todayStr;
  const canResume = isDone;

  const exercises = session?.exercises || [];
  const completedSets = exercises.flatMap((se) => se.sets).filter((s) => s.completed).length;
  const totalSets = exercises.flatMap((se) => se.sets).length;
  const comparison = session && isDone ? computeSessionComparison(session) : null;

  const statusLabel = isActive ? `⏱ ${timer}` : isDone ? '✓ Виконано' : '📅 Заплановано';

  const patchLocalSession = (updater: (prev: any) => any) => {
    queryClient.setQueryData(['session', sessionId], (old: any) => (old ? updater(old) : old));
  };

  const handleSaveSessionMeta = async (overrides?: {
    title?: string;
    description?: string | null;
    planned_date?: string;
    rest_duration_seconds?: number;
  }) => {
    if (!session || !canEditPlan) return;
    const nextTitle = (overrides?.title ?? titleInput).trim();
    if (!nextTitle) {
      setTitleInput(session.title);
      return;
    }
    const nextDesc =
      overrides?.description !== undefined
        ? overrides.description
        : descInput.trim() || null;
    const nextDate = overrides?.planned_date ?? dateInput;
    const nextRest = overrides?.rest_duration_seconds ?? restInput;

    if (
      nextTitle === session.title &&
      nextDesc === (session.description || null) &&
      nextDate === session.planned_date &&
      nextRest === (session.rest_duration_seconds ?? 90)
    ) {
      return;
    }
    try {
      const updated = await api.updateSession(session.id, {
        title: nextTitle,
        description: nextDesc,
        planned_date: nextDate || undefined,
        rest_duration_seconds: nextRest,
      });
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleCopyFromTemplate = async (day: WorkoutDay) => {
    if (!session || !canEditPlan) return;
    setIsTemplateSelectorOpen(false);
    try {
      const updated = await api.copySessionFromDay(session.id, day.id);
      queryClient.setQueryData(['session', session.id], updated);
      setTitleInput(updated.title || '');
      setDescInput(updated.description || '');
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleNotifyStudent = async () => {
    if (!session || notifyingStudent) return;
    setNotifyingStudent(true);
    try {
      await handleSaveSessionMeta();
      await api.notifyStudentSession(session.id);
      haptic.success();
      setStudentNotified(true);
      setTimeout(() => setStudentNotified(false), 3000);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setNotifyingStudent(false);
    }
  };

  const handleClose = async () => {
    if (session && isNewlyCreated && canEditPlan) {
      const unchangedTitle = titleInput.trim() === (initialDefaultTitle || session.title).trim();
      const emptyDesc = !descInput.trim();
      if (
        exercises.length === 0 &&
        unchangedTitle &&
        emptyDesc &&
        session.status !== 'IN_PROGRESS' &&
        !studentNotified
      ) {
        try {
          await api.deleteSession(session.id);
          onUpdate();
        } catch {
          /* ignore */
        }
        onClose();
        return;
      }
    }
    await handleSaveSessionMeta();
    onClose();
  };

  const handleStart = async () => {
    if (!session) return;
    try {
      const updated = await api.startSession(session.id);
      haptic.medium();
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      onUpdate();
      setShowStepHint(true);
      setTimeout(() => {
        progressBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
      setTimeout(() => setShowStepHint(false), 5000);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleResume = async () => {
    if (!session) return;
    try {
      const updated = await api.resumeSession(session.id);
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleFinish = async () => {
    if (!session) return;
    if (isOwner) {
      setFeedbackRating(session.student_feedback_rating ?? null);
      setFeedbackComment(session.student_feedback_comment ?? '');
      setIsFeedbackModalOpen(true);
      return;
    }
    if (!confirmFinish) {
      setConfirmFinish(true);
      finishTimerRef.current = setTimeout(() => setConfirmFinish(false), 4000);
      return;
    }
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    try {
      await api.finishSession(session.id);
      haptic.success();
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      onUpdate();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleConfirmFinishWithFeedback = async () => {
    if (!session || finishingWithFeedback) return;
    setFinishingWithFeedback(true);
    try {
      await api.finishSession(session.id, {
        feedback_rating: feedbackRating,
        feedback_comment: feedbackComment.trim() || null,
      });
      haptic.success();
      setIsFeedbackModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      onUpdate();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setFinishingWithFeedback(false);
    }
  };

  const handleMarkReviewed = async () => {
    if (!session || reviewing) return;
    setReviewing(true);
    try {
      const updated = await api.reviewSession(session.id);
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      haptic.success();
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setReviewing(false);
    }
  };

  const openDuplicateModal = () => {
    const tomorrow = new Date();
    tomorrow.setHours(0, 0, 0, 0);
    tomorrow.setDate(tomorrow.getDate() + 1);
    setDupDate(tomorrow);
    setDupMode(isDone ? 'actual' : 'plan');
    setIsDuplicateOpen(true);
  };

  const handleDuplicateConfirm = async () => {
    if (!session || duplicating) return;
    setDuplicating(true);
    try {
      const iso = `${dupDate.getFullYear()}-${String(dupDate.getMonth() + 1).padStart(2, '0')}-${String(
        dupDate.getDate()
      ).padStart(2, '0')}`;
      const created = await api.duplicateSession(session.id, {
        planned_date: iso,
        source_mode: dupMode,
        notify_student: false,
      });
      queryClient.setQueryData(['session', created.id], created);
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      setIsDuplicateOpen(false);
      haptic.success();
      onUpdate();
      if (onSwitchSession) {
        onSwitchSession(created.id);
      } else {
        onClose();
      }
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setDuplicating(false);
    }
  };

  const handleCompleteAll = async () => {
    if (!session) return;
    try {
      const updated = await api.completeAllSessionSets(session.id);
      haptic.success();
      queryClient.setQueryData(['session', session.id], updated);
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!session || savingTemplate) return;
    setSavingTemplate(true);
    try {
      await api.saveSessionAsTemplate(session.id);
      haptic.success();
      setTemplateSaved(true);
      queryClient.invalidateQueries({ queryKey: ['workout-days'] });
      setTimeout(() => setTemplateSaved(false), 3000);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDelete = async () => {
    if (!session || !canEditPlan) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      deleteTimerRef.current = setTimeout(() => setConfirmDelete(false), 3500);
      return;
    }
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    try {
      await api.deleteSession(session.id);
      onUpdate();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleAddExercises = async (exerciseIds: number[]) => {
    if (!session || !canEditPlan) return;
    for (const id of exerciseIds) {
      await api.addExerciseToSession(session.id, { exercise_id: id, with_initial_set: true });
    }
    await refetch();
    onUpdate();
  };

  const handleRemoveExercise = async (seId: number) => {
    if (!session || !canEditPlan) return;
    await api.removeExerciseFromSession(session.id, seId);
    await refetch();
    onUpdate();
  };

  const handleSetUpdated = (seId: number, updatedSet: SessionExerciseSet) => {
    patchLocalSession((prev) => ({
      ...prev,
      exercises: (prev.exercises || []).map((se: SessionExercise) =>
        se.id === seId
          ? { ...se, sets: se.sets.map((s) => (s.id === updatedSet.id ? updatedSet : s)) }
          : se
      ),
    }));
  };

  const handleSetDeleted = async (seId: number, setId: number) => {
    if (!session) return;
    try {
      await api.deleteSessionSet(session.id, seId, setId);
      patchLocalSession((prev) => ({
        ...prev,
        exercises: (prev.exercises || []).map((se: SessionExercise) =>
          se.id === seId ? { ...se, sets: se.sets.filter((s) => s.id !== setId) } : se
        ),
      }));
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleAddSets = async (
    se: SessionExercise,
    count: number,
    source?: { reps?: number; repsMax?: number; weight?: number; dur?: number; rpe?: number; isWarmup?: boolean }
  ) => {
    if (!session || (!canEditPlan && !canAddExtraSet) || count <= 0) return;
    const lastSet = se.sets[se.sets.length - 1];
    const reps = source?.reps ?? lastSet?.planned_reps ?? undefined;
    const repsMax = source?.repsMax ?? lastSet?.planned_reps_max ?? undefined;
    const weight =
      source?.weight !== undefined
        ? source.weight
        : lastSet?.planned_weight != null
        ? parseFloat(String(lastSet.planned_weight))
        : undefined;
    const dur = source?.dur ?? lastSet?.planned_duration_sec ?? undefined;
    const rpe =
      source?.rpe !== undefined
        ? source.rpe
        : lastSet?.planned_rpe != null
        ? parseFloat(String(lastSet.planned_rpe))
        : undefined;
    const isWarmup = source?.isWarmup ?? false;

    try {
      const created: SessionExerciseSet[] = [];
      for (let i = 0; i < count; i++) {
        let newSet = canEditPlan
          ? await api.addSetToSessionExercise(session.id, se.id, {
              planned_reps: reps,
              planned_reps_max: repsMax,
              planned_weight: weight,
              planned_duration_sec: dur,
              planned_rpe: rpe,
              is_warmup: isWarmup,
            })
          : await api.addSetToSessionExercise(session.id, se.id, {
              actual_reps: lastSet?.actual_reps ?? lastSet?.planned_reps ?? undefined,
              actual_weight:
                lastSet?.actual_weight != null
                  ? parseFloat(String(lastSet.actual_weight))
                  : lastSet?.planned_weight != null
                  ? parseFloat(String(lastSet.planned_weight))
                  : undefined,
              is_warmup: false,
              completed: isDone,
            });

        if (canEditPlan && isDone) {
          newSet = await api.updateSessionSet(session.id, se.id, newSet.id, {
            actual_reps: newSet.planned_reps,
            actual_weight: newSet.planned_weight,
            actual_duration_sec: newSet.planned_duration_sec,
            actual_rpe: newSet.planned_rpe,
            completed: true,
          });
        }
        created.push(newSet);
      }

      patchLocalSession((prev) => ({
        ...prev,
        exercises: (prev.exercises || []).map((s: SessionExercise) =>
          s.id === se.id ? { ...s, sets: [...s.sets, ...created] } : s
        ),
      }));
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleDragStart = (seId: number) => setDragSrcId(seId);
  const handleDragOver = (e: React.DragEvent, seId: number) => {
    e.preventDefault();
    if (seId !== dragSrcId) setDragOverId(seId);
  };
  const handleDrop = async (targetId: number) => {
    if (!session || !canEditPlan || dragSrcId === null || dragSrcId === targetId) {
      setDragSrcId(null);
      setDragOverId(null);
      return;
    }
    const list = [...exercises];
    const srcIdx = list.findIndex((se) => se.id === dragSrcId);
    const tgtIdx = list.findIndex((se) => se.id === targetId);
    if (srcIdx === -1 || tgtIdx === -1) return;
    const [moved] = list.splice(srcIdx, 1);
    list.splice(tgtIdx, 0, moved);
    const reordered = list.map((se, i) => ({ ...se, position: i + 1 }));
    patchLocalSession((prev) => ({ ...prev, exercises: reordered }));
    setDragSrcId(null);
    setDragOverId(null);
    try {
      await api.reorderSessionExercises(
        session.id,
        reordered.map((se) => ({ se_id: se.id, position: se.position }))
      );
      onUpdate();
    } catch (e) {
      console.error(e);
      refetch();
    }
  };
  const handleDragEnd = () => {
    setDragSrcId(null);
    setDragOverId(null);
  };

  return (
    <>
      <FullscreenModal
        isOpen={isOpen}
        onClose={handleClose}
        title={canEditPlan ? undefined : session?.title || '…'}
        titleNode={
          canEditPlan && session ? (
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              onBlur={() => handleSaveSessionMeta()}
              placeholder="Назва тренування..."
              className="w-full bg-transparent text-base font-bold text-white placeholder-gray-500 focus:outline-none border-b border-transparent focus:border-amber-500 pb-0.5 transition"
            />
          ) : undefined
        }
        zIndex={zIndex}
        headerCenter={
          session ? (
            <div className="flex items-center gap-1.5">
              {isConnected && (
                <span
                  className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"
                  title="Live-синхронізація активна"
                />
              )}
              <span
                className={`text-xs font-mono px-2 py-1 rounded-full border ${
                  isActive
                    ? 'bg-amber-900/30 border-amber-700 text-amber-400'
                    : isDone
                    ? 'bg-emerald-900/20 border-emerald-800 text-emerald-400'
                    : 'bg-slate-800 border-slate-700 text-gray-400'
                }`}
              >
                {statusLabel}
              </span>
            </div>
          ) : undefined
        }
      >
        {loading && (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && session && (
          <div className="p-4 space-y-3">
            {/* Стрічка швидкого перемикання між активними учнями (LIVE) */}
            {isViewingAsTrainer && onSwitchSession && liveSessions.length >= 2 && (
              <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-1">
                {liveSessions.map((ls) => {
                  const isCurrent = ls.session_id === session.id;
                  return (
                    <button
                      key={ls.session_id}
                      type="button"
                      onClick={() => !isCurrent && onSwitchSession(ls.session_id)}
                      className={`flex-shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition ${
                        isCurrent
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                          : 'bg-slate-900 border-slate-800 text-gray-300 hover:border-slate-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isCurrent ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'
                        }`}
                      />
                      <span className="max-w-[90px] truncate">{ls.student_name.split(' ')[0]}</span>
                      <span className="text-[10px] text-gray-400 font-mono">
                        {ls.completed_sets}/{ls.total_sets}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {!canEditPlan && (
              <div className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-gray-400 flex items-center gap-2">
                <span>📋</span>
                <span>План веде тренер. Записуйте фактичні результати; за потреби можна додати додатковий підхід.</span>
              </div>
            )}

            {canEditPlan ? (
              <div className="space-y-2">
                {/* Компактний рядок налаштувань: Дата / Відпочинок / З шаблону */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsDatePickerOpen(true)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-gray-200 transition"
                  >
                    <span>📅</span>
                    <span>
                      {dateInput
                        ? new Date(dateInput + 'T00:00:00').toLocaleDateString('uk-UA', {
                            day: 'numeric',
                            month: 'short',
                          })
                        : 'Дата'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowRestPicker((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition ${
                      showRestPicker
                        ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                        : 'bg-slate-900 border-slate-800 text-gray-300 hover:border-slate-700'
                    }`}
                  >
                    ⏱ {Math.floor(restInput / 60)}:{fmt2(restInput % 60)}
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsTemplateSelectorOpen(true)}
                    className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-blue-300 transition"
                  >
                    📋 З шаблону
                  </button>
                </div>

                {showRestPicker && (
                  <div className="flex items-center gap-1.5 flex-wrap p-2 bg-slate-900 border border-slate-800 rounded-xl">
                    {[30, 60, 90, 120, 180].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => {
                          setRestInput(sec);
                          handleSaveSessionMeta({ rest_duration_seconds: sec });
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                          restInput === sec
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'bg-slate-950 border-slate-800 text-gray-400'
                        }`}
                      >
                        {sec < 60 ? `0:${sec}` : `${Math.floor(sec / 60)}:${fmt2(sec % 60)}`}
                      </button>
                    ))}
                    <input
                      type="number"
                      min="10"
                      max="600"
                      value={restInput}
                      onChange={(e) => setRestInput(Math.max(10, Number(e.target.value) || 90))}
                      onBlur={() => handleSaveSessionMeta({ rest_duration_seconds: restInput })}
                      className="w-14 text-center px-1.5 py-1 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500"
                    />
                    <span className="text-[11px] text-gray-500">с</span>
                  </div>
                )}

                <textarea
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                  onBlur={() => handleSaveSessionMeta()}
                  placeholder="Опис / цілі тренування (необов'язково)..."
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500 transition resize-none"
                />
              </div>
            ) : (
              session.description && (
                <div className="px-1">
                  <p className="text-xs text-gray-400 leading-relaxed">{session.description}</p>
                </div>
              )
            )}

            {isActive && totalSets > 0 && (
              <button
                ref={progressBarRef}
                onClick={() => setIsStepByStepOpen(true)}
                className={`w-full border rounded-2xl p-3 transition-all duration-500 group ${
                  showStepHint
                    ? 'border-blue-400 bg-blue-900/20 shadow-lg shadow-blue-500/20 animate-pulse'
                    : 'bg-slate-900 border-slate-700 hover:border-blue-600 hover:bg-blue-900/10'
                }`}
              >
                <div className="flex justify-between text-xs text-gray-400 mb-1.5">
                  <span className="flex items-center gap-1.5">
                    <span className="text-blue-500 text-base">📋</span>
                    <span>Підходів виконано</span>
                    {showStepHint ? (
                      <span className="text-[10px] text-blue-400 font-bold ml-1">
                        Натисніть для покрокового режиму!
                      </span>
                    ) : (
                      <span className="text-[10px] text-blue-500 opacity-0 group-hover:opacity-100 transition">
                        → покроковий режим
                      </span>
                    )}
                  </span>
                  <span className="font-bold text-white">
                    {completedSets} / {totalSets}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{
                      width: totalSets > 0 ? `${(completedSets / totalSets) * 100}%` : '0%',
                    }}
                  />
                </div>
              </button>
            )}

            {isDone && comparison && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xl">📊</span>
                    <div>
                      <p className="text-xs font-bold text-white">План vs Факт</p>
                      <p className="text-[11px] text-gray-400">
                        {session.started_at
                          ? `Тривалість: ${formatDuration(session.started_at, session.finished_at)}`
                          : 'Завершене тренування'}
                      </p>
                    </div>
                  </div>
                  {isViewingAsTrainer && !session.reviewed_at && (
                    <button
                      type="button"
                      onClick={handleMarkReviewed}
                      disabled={reviewing}
                      className="px-2.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold transition disabled:opacity-50"
                    >
                      {reviewing ? '…' : '✓ Перевірено'}
                    </button>
                  )}
                  {isViewingAsTrainer && session.reviewed_at && (
                    <span className="text-[10px] px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                      Перевірено ✓
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2">
                    <p className="text-sm font-bold text-emerald-400">
                      {comparison.completedPlannedCount}/{comparison.plannedCount}
                    </p>
                    <p className="text-[9px] text-gray-500 uppercase">
                      {comparison.plannedCount > 0 ? `${comparison.completionPct}% виконано` : 'Підходів'}
                    </p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2">
                    <p
                      className={`text-sm font-bold ${
                        comparison.avgRpeDelta == null
                          ? 'text-gray-400'
                          : comparison.avgRpeDelta >= 0.8
                          ? 'text-rose-300'
                          : comparison.avgRpeDelta <= -0.8
                          ? 'text-sky-300'
                          : 'text-white'
                      }`}
                    >
                      {comparison.avgRpeDelta == null
                        ? '—'
                        : `${comparison.avgRpeDelta > 0 ? '+' : ''}${formatNum(comparison.avgRpeDelta)}`}
                    </p>
                    <p className="text-[9px] text-gray-500 uppercase">Сер. Δ RPE</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2">
                    <p className="text-sm font-bold text-cyan-300">
                      {comparison.extraCount > 0
                        ? `+${comparison.extraCount}`
                        : comparison.missedCount > 0
                        ? `-${comparison.missedCount}`
                        : '0'}
                    </p>
                    <p className="text-[9px] text-gray-500 uppercase">
                      {comparison.extraCount > 0 ? 'Дод. підх.' : 'Пропущено'}
                    </p>
                  </div>
                </div>

                {(session.student_feedback_rating != null || session.student_feedback_comment) && (
                  <div className="pt-2 border-t border-slate-800/80 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-gray-500 font-semibold">Відгук учня</span>
                      {session.student_feedback_rating != null && (
                        <span className="font-bold text-amber-300">
                          Самопочуття: {session.student_feedback_rating}/5
                        </span>
                      )}
                    </div>
                    {session.student_feedback_comment && (
                      <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap">
                        {session.student_feedback_comment}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {exercises.length === 0 && (
              <div className="border border-dashed border-slate-700 rounded-2xl p-8 text-center">
                <div className="text-4xl mb-3">💪</div>
                <p className="text-gray-500 text-sm">Вправ ще немає</p>
              </div>
            )}

            {exercises.map((se) => (
              <SessionExerciseBlock
                key={se.id}
                canEditPlan={canEditPlan}
                canAddExtraSet={canAddExtraSet}
                se={se}
                sessionId={session.id}
                sessionStatus={session.status}
                onSetUpdated={(updatedSet) => handleSetUpdated(se.id, updatedSet)}
                onSetDeleted={(setId) => handleSetDeleted(se.id, setId)}
                onAddSets={(count, source) => handleAddSets(se, count, source)}
                onRemove={() => handleRemoveExercise(se.id)}
                onInfoOpen={(ex) => ex && setInfoExercise(ex)}
                isDragging={dragSrcId === se.id}
                isDragOver={dragOverId === se.id}
                onDragStart={() => handleDragStart(se.id)}
                onDragOver={(e) => handleDragOver(e, se.id)}
                onDrop={() => handleDrop(se.id)}
                onDragEnd={handleDragEnd}
              />
            ))}

            {canEditPlan && (
              <button
                onClick={() => setIsExerciseSelectorOpen(true)}
                className="w-full py-3 rounded-2xl text-sm font-bold text-emerald-400 border border-dashed border-emerald-800 hover:bg-emerald-900/20 transition flex items-center justify-center gap-2"
              >
                <span className="text-lg">+</span> Додати вправу
              </button>
            )}

            <div className="space-y-2 pt-1">
              {canStart && (
                <button
                  onClick={handleStart}
                  className="w-full py-3.5 rounded-2xl font-bold text-sm bg-amber-600 hover:bg-amber-500 transition"
                >
                  ▶ Почати тренування
                </button>
              )}

              {isPlanned && !canStart && (
                <div className="w-full py-3 rounded-2xl text-center text-sm text-gray-500 border border-slate-800">
                  📅 Заплановано на{' '}
                  {new Date(session.planned_date + 'T00:00:00').toLocaleDateString('uk-UA', {
                    day: 'numeric',
                    month: 'long',
                  })}
                </div>
              )}

              {isActive && totalSets > completedSets && (
                <button
                  onClick={handleCompleteAll}
                  className="w-full py-2.5 rounded-2xl font-bold text-xs bg-slate-900 border border-slate-800 text-blue-400 hover:bg-slate-800 transition"
                >
                  ✓ Позначити всі підходи виконаними
                </button>
              )}

              {isActive && (
                <button
                  onClick={handleFinish}
                  className={`w-full py-3.5 rounded-2xl font-bold text-sm transition ${
                    confirmFinish
                      ? 'bg-emerald-600 animate-pulse'
                      : 'bg-slate-800 border border-slate-700 text-emerald-400 hover:bg-emerald-900/20'
                  }`}
                >
                  {confirmFinish ? '⚠️ Натисніть ще раз — завершити' : '✓ Завершити тренування'}
                </button>
              )}

              {canResume && (
                <button
                  onClick={handleResume}
                  className="w-full py-3 rounded-2xl font-bold text-sm bg-slate-800 border border-amber-800/50 text-amber-400 hover:bg-amber-900/20 transition"
                >
                  ↩ Продовжити тренування
                </button>
              )}

              {isViewingAsTrainer && (
                <button
                  onClick={handleNotifyStudent}
                  disabled={notifyingStudent}
                  className={`w-full py-3 rounded-2xl font-bold text-sm transition border ${
                    studentNotified
                      ? 'bg-emerald-900/30 border-emerald-700 text-emerald-400'
                      : 'bg-fuchsia-600 hover:bg-fuchsia-500 border-fuchsia-500 text-white'
                  }`}
                >
                  {notifyingStudent
                    ? '⏳ Надсилання...'
                    : studentNotified
                    ? '✓ Надіслано учню'
                    : '📩 Надіслати учню'}
                </button>
              )}

              <button
                onClick={openDuplicateModal}
                className="w-full py-2.5 rounded-2xl font-bold text-xs border bg-slate-900 border-slate-800 text-teal-300 hover:border-teal-700 transition"
              >
                {isDone ? '📑 Запланувати на основі цієї' : '📑 Копіювати на іншу дату'}
              </button>

              <button
                onClick={handleSaveAsTemplate}
                disabled={savingTemplate}
                className={`w-full py-2.5 rounded-2xl font-bold text-xs border transition ${
                  templateSaved
                    ? 'bg-emerald-900/30 border-emerald-700 text-emerald-400'
                    : 'bg-slate-900 border-slate-800 text-gray-300 hover:border-blue-700 hover:text-blue-400'
                }`}
              >
                {savingTemplate
                  ? '⏳ Збереження...'
                  : templateSaved
                  ? '✓ Збережено в Галерею як шаблон'
                  : '📋 Зберегти як шаблон тренування'}
              </button>

              {canEditPlan && (
                <button
                  onClick={handleDelete}
                  className={`w-full py-2.5 rounded-2xl font-bold text-xs transition border ${
                    confirmDelete
                      ? 'bg-red-600 border-red-500 text-white'
                      : 'bg-transparent border-slate-800 text-gray-500 hover:border-red-900 hover:text-red-400'
                  }`}
                >
                  {confirmDelete ? '⚠️ Підтвердити видалення' : '🗑 Видалити тренування'}
                </button>
              )}
            </div>

            <div className="h-8" />
          </div>
        )}
      </FullscreenModal>

      <CalendarPickerModal
        isOpen={isDatePickerOpen}
        onClose={() => setIsDatePickerOpen(false)}
        selected={dateInput ? new Date(dateInput + 'T00:00:00') : new Date()}
        studentId={isViewingAsTrainer ? session?.owner_id : undefined}
        maxDate={isDone ? new Date() : undefined}
        onSelect={(d) => {
          const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
            d.getDate()
          ).padStart(2, '0')}`;
          setDateInput(iso);
          handleSaveSessionMeta({ planned_date: iso });
        }}
        zIndex={zIndex + 65}
      />

      <CalendarPickerModal
        isOpen={isDupDatePickerOpen}
        onClose={() => setIsDupDatePickerOpen(false)}
        selected={dupDate}
        studentId={isViewingAsTrainer ? session?.owner_id : undefined}
        onSelect={(d) => setDupDate(d)}
        zIndex={zIndex + 85}
      />

      <PopupModal
        isOpen={isDuplicateOpen}
        onClose={() => setIsDuplicateOpen(false)}
        title={isDone ? '📑 Запланувати на основі цієї' : '📑 Копіювати на дату'}
        zIndex={zIndex + 75}
      >
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
              Дата
            </p>
            <button
              type="button"
              onClick={() => setIsDupDatePickerOpen(true)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white hover:border-teal-500/50 transition"
            >
              <span>
                {dupDate.toLocaleDateString('uk-UA', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'long',
                })}
              </span>
              <span className="text-gray-400">📅</span>
            </button>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
              Що скопіювати в план
            </p>
            <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setDupMode('plan')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${
                  dupMode === 'plan' ? 'bg-teal-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                За планом
              </button>
              <button
                type="button"
                onClick={() => setDupMode('actual')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${
                  dupMode === 'actual' ? 'bg-teal-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                За фактом
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDuplicateConfirm}
            disabled={duplicating}
            className="w-full py-3 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-sm transition disabled:opacity-50"
          >
            {duplicating ? '⏳ Копіювання...' : '✓ Створити копію'}
          </button>
        </div>
      </PopupModal>

      <PopupModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        title="✓ Завершити тренування"
        zIndex={zIndex + 80}
      >
        <div className="space-y-3">
          <p className="text-xs text-gray-400">
            За бажанням оцініть самопочуття та залиште короткий коментар (видно тренеру).
          </p>
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
              Самопочуття (1–5)
            </p>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setFeedbackRating((prev) => (prev === n ? null : n))}
                  className={`py-2.5 rounded-xl border text-sm font-bold transition ${
                    feedbackRating === n
                      ? 'bg-amber-500/25 border-amber-500 text-amber-200'
                      : 'bg-slate-900 border-slate-800 text-gray-400 hover:text-white'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <textarea
            value={feedbackComment}
            onChange={(e) => setFeedbackComment(e.target.value)}
            placeholder="Напр.: трохи тягнуло плече, останній підхід дався важко..."
            rows={3}
            className="w-full px-3 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-emerald-500 resize-none"
          />
          <button
            type="button"
            onClick={handleConfirmFinishWithFeedback}
            disabled={finishingWithFeedback}
            className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition disabled:opacity-50"
          >
            {finishingWithFeedback ? '⏳ Завершення...' : '✓ Завершити тренування'}
          </button>
        </div>
      </PopupModal>

      <TemplateSelectorModal
        isOpen={isTemplateSelectorOpen}
        onClose={() => setIsTemplateSelectorOpen(false)}
        onSelect={handleCopyFromTemplate}
        studentId={isViewingAsTrainer ? session?.owner_id : undefined}
        zIndex={zIndex + 55}
      />

      <ExerciseSelectorModal
        isOpen={isExerciseSelectorOpen}
        onClose={() => setIsExerciseSelectorOpen(false)}
        onAddExercises={handleAddExercises}
        zIndex={zIndex + 50}
      />

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        myUserId={user?.id}
        studentId={isViewingAsTrainer ? session?.owner_id : undefined}
        zIndex={zIndex + 60}
      />

      {session && (
        <StepByStepModal
          isOpen={isStepByStepOpen}
          onClose={() => setIsStepByStepOpen(false)}
          session={session}
          myUserId={user?.id}
          onSetUpdated={(seId, updatedSet) => handleSetUpdated(seId, updatedSet)}
          zIndex={zIndex + 70}
        />
      )}
    </>
  );
};
