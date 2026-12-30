import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Calendar,
  Check,
  ClipboardList,
  Clock,
  Copy,
  Dumbbell,
  GripVertical,
  Loader2,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Pause,
  Pencil,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { api } from '../../api';
import { useSessionRealtime } from '../../hooks/useSessionRealtime';
import { haptic } from '../../hooks/useTelegram';
import { Exercise, LastSetInfo, SessionExercise, SessionExerciseSet, WorkoutDay } from '../../types';
import {
  canResumeDoneSession,
  classifySessionDate,
  formatDurationMinutes,
  getLocalTodayStr,
  getSessionDurationMinutes,
} from '../../utils/dates';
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
import { computeWorkoutMuscleLoad, estimateWorkoutMinutes } from '../../utils/workoutLoad';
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
import { toast } from '../ui/ToastProvider';
import { ReadOnlyExerciseCard } from '../workouts/ReadOnlyExerciseCard';
import { WorkoutMuscleTab } from '../workouts/WorkoutMuscleTab';
import { StepByStepModal } from './StepByStepModal';

const fmt2 = (n: number) => String(n).padStart(2, '0');

const formatElapsed = (startedAt: string | null | undefined): string => {
  if (!startedAt) return '00:00:00';
  const startMs = new Date(startedAt.endsWith('Z') ? startedAt : startedAt + 'Z').getTime();
  const ms = Math.max(0, Date.now() - startMs);
  const s = Math.floor(ms / 1000);
  return `${fmt2(Math.floor(s / 3600))}:${fmt2(Math.floor((s % 3600) / 60))}:${fmt2(s % 60)}`;
};

const fmtVal = formatNum;

const playSetDoneBeep = () => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  } catch {
    // Web Audio може бути недоступний у WebView
  }
};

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
  const [swRunning, setSwRunning] = useState(false);
  const swModeRef = useRef<'down' | 'up'>('up');
  const swEndMsRef = useRef<number | null>(null);
  const swStartMsRef = useRef<number | null>(null);
  const swBaseSecRef = useRef<number>(0);
  const swInitialTargetRef = useRef<number>(0);
  const swPausedRemainingRef = useRef<number | null>(null);
  const buildPayloadRef = useRef<typeof buildPayload | null>(null);

  useEffect(() => {
    if (!swRunning) return;
    const id = window.setInterval(() => {
      if (swModeRef.current === 'down') {
        if (swEndMsRef.current == null) return;
        const remaining = Math.max(0, Math.ceil((swEndMsRef.current - Date.now()) / 1000));
        if (remaining <= 0) {
          const completedDur = swInitialTargetRef.current;
          const completedStr = String(completedDur);
          window.clearInterval(id);
          swEndMsRef.current = null;
          swPausedRemainingRef.current = null;
          swInitialTargetRef.current = 0;
          setSwRunning(false);
          setDur(completedStr);
          onDraftChange(set.id, { reps, weight, dur: completedStr, rpe });
          playSetDoneBeep();
          haptic.success();
          if (!set.completed && !(isPlanned && !canEditPlan) && buildPayloadRef.current) {
            void api
              .updateSessionSet(sessionId, seId, set.id, {
                ...buildPayloadRef.current(),
                actual_duration_sec: completedDur,
              })
              .then((updated) => onUpdated(updated))
              .catch((e) => console.error(e));
          }
        } else {
          const nextStr = String(remaining);
          setDur(nextStr);
          onDraftChange(set.id, { reps, weight, dur: nextStr, rpe });
        }
      } else {
        if (swStartMsRef.current == null) return;
        const elapsed = Math.floor((Date.now() - swStartMsRef.current) / 1000);
        const nextStr = String(swBaseSecRef.current + elapsed);
        setDur(nextStr);
        onDraftChange(set.id, { reps, weight, dur: nextStr, rpe });
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [swRunning, set.id, set.completed, isPlanned, canEditPlan, sessionId, seId, reps, weight, rpe, onDraftChange, onUpdated]);

  const toggleStopwatch = () => {
    if (swRunning) {
      if (swModeRef.current === 'down') {
        const remaining =
          swEndMsRef.current != null
            ? Math.max(0, Math.ceil((swEndMsRef.current - Date.now()) / 1000))
            : 0;
        swEndMsRef.current = null;
        swPausedRemainingRef.current = remaining > 0 ? remaining : null;
        const remStr = String(remaining);
        setDur(remStr);
        onDraftChange(set.id, { reps, weight, dur: remStr, rpe });
        setSwRunning(false);
        return;
      }

      let finalDur = dur;
      if (swStartMsRef.current != null) {
        const elapsed = Math.floor((Date.now() - swStartMsRef.current) / 1000);
        finalDur = String(swBaseSecRef.current + elapsed);
        setDur(finalDur);
        onDraftChange(set.id, { reps, weight, dur: finalDur, rpe });
      }
      swStartMsRef.current = null;
      setSwRunning(false);
      if (!set.completed && !(isPlanned && !canEditPlan)) {
        const parsedDur = finalDur !== '' ? parseInt(finalDur, 10) : null;
        void api
          .updateSessionSet(sessionId, seId, set.id, {
            ...buildPayload(),
            actual_duration_sec: parsedDur != null && Number.isFinite(parsedDur) ? parsedDur : null,
          })
          .then((updated) => onUpdated(updated))
          .catch((e) => console.error(e));
      }
    } else {
      const pausedRem = swPausedRemainingRef.current;
      if (pausedRem != null && pausedRem > 0 && swInitialTargetRef.current > 0) {
        swModeRef.current = 'down';
        swEndMsRef.current = Date.now() + pausedRem * 1000;
        swPausedRemainingRef.current = null;
        setSwRunning(true);
        haptic.selection();
        return;
      }

      const inputVal = dur !== '' ? parseInt(dur, 10) : NaN;
      const targetSec =
        Number.isFinite(inputVal) && inputVal > 0
          ? inputVal
          : set.planned_duration_sec != null && set.planned_duration_sec > 0
          ? set.planned_duration_sec
          : lastSetRef?.duration_sec != null && lastSetRef.duration_sec > 0
          ? lastSetRef.duration_sec
          : 0;

      if (targetSec > 0) {
        swModeRef.current = 'down';
        swInitialTargetRef.current = targetSec;
        swPausedRemainingRef.current = null;
        swEndMsRef.current = Date.now() + targetSec * 1000;
        const targetStr = String(targetSec);
        setDur(targetStr);
        onDraftChange(set.id, { reps, weight, dur: targetStr, rpe });
      } else {
        swModeRef.current = 'up';
        swInitialTargetRef.current = 0;
        swPausedRemainingRef.current = null;
        swBaseSecRef.current = 0;
        swStartMsRef.current = Date.now();
      }
      setSwRunning(true);
      haptic.selection();
    }
  };

  useEffect(() => {
    const nextReps = getInitialRepsInput(set, isPlanned);
    const nextWeight = isPlanned ? fmtVal(set.planned_weight) : fmtVal(set.actual_weight ?? set.planned_weight);
    const nextDur = isPlanned ? fmtVal(set.planned_duration_sec) : fmtVal(set.actual_duration_sec ?? set.planned_duration_sec);
    const nextRpe = isPlanned ? fmtVal(set.planned_rpe) : fmtVal(set.actual_rpe);
    setReps(nextReps);
    setWeight(nextWeight);
    setDur(nextDur);
    setRpe(nextRpe);
    swPausedRemainingRef.current = null;
    swInitialTargetRef.current = 0;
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

  buildPayloadRef.current = buildPayload;

  const handleComplete = async () => {
    if (isPlanned) return;
    let overrideDur: string | undefined;
    if (swRunning) {
      if (swModeRef.current === 'down' && swEndMsRef.current != null && swInitialTargetRef.current > 0) {
        const remaining = Math.max(0, Math.ceil((swEndMsRef.current - Date.now()) / 1000));
        const doneSec = Math.max(1, swInitialTargetRef.current - remaining);
        overrideDur = String(doneSec);
        setDur(overrideDur);
        onDraftChange(set.id, { reps, weight, dur: overrideDur, rpe });
        swEndMsRef.current = null;
        swInitialTargetRef.current = 0;
        swPausedRemainingRef.current = null;
      } else if (swStartMsRef.current != null) {
        const elapsed = Math.floor((Date.now() - swStartMsRef.current) / 1000);
        overrideDur = String(swBaseSecRef.current + elapsed);
        setDur(overrideDur);
        onDraftChange(set.id, { reps, weight, dur: overrideDur, rpe });
        swStartMsRef.current = null;
      }
      setSwRunning(false);
    } else if (
      swModeRef.current === 'down' &&
      swInitialTargetRef.current > 0 &&
      swPausedRemainingRef.current != null &&
      swPausedRemainingRef.current < swInitialTargetRef.current
    ) {
      const doneSec = Math.max(1, swInitialTargetRef.current - swPausedRemainingRef.current);
      overrideDur = String(doneSec);
      setDur(overrideDur);
      onDraftChange(set.id, { reps, weight, dur: overrideDur, rpe });
      swInitialTargetRef.current = 0;
      swPausedRemainingRef.current = null;
    }
    setSaving(true);
    try {
      const payload = buildPayload({ forComplete: true });
      if (overrideDur !== undefined) {
        const parsed = parseInt(overrideDur, 10);
        if (Number.isFinite(parsed)) payload.actual_duration_sec = parsed;
      }
      const updated = await api.updateSessionSet(sessionId, seId, set.id, {
        ...payload,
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
    ? 'placeholder:text-on-surface-subtle'
    : 'placeholder:text-on-surface-dim';

  const weightPlaceholder = lastSetRef?.weight != null ? formatNum(lastSetRef.weight) : 'кг';
  const weightPlaceholderClass = 'placeholder:text-on-surface-dim';

  const durPlaceholder = lastSetRef?.duration_sec != null ? formatNum(lastSetRef.duration_sec) : 'с';
  const durPlaceholderClass = 'placeholder:text-on-surface-dim';

  const rpePlaceholder = !isPlanned && set.planned_rpe != null ? formatNum(set.planned_rpe) : 'RPE';
  const rpePlaceholderClass =
    !isPlanned && set.planned_rpe != null
      ? 'placeholder:text-on-surface-subtle'
      : 'placeholder:text-on-surface-dim';

  const canToggleBadge = canEditPlan || !!set.is_extra;

  return (
    <div
      className={`px-2 py-2 rounded-xl transition-colors space-y-1 ${
        set.is_extra
          ? 'bg-surface-elevated border border-outline-strong'
          : isCompleted
          ? 'bg-surface-elevated/60 border border-outline'
          : isDone && !isCompleted
          ? 'bg-danger/8 border border-danger/25 opacity-85'
          : 'bg-surface/70 border border-outline'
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
          className={`flex-1 min-w-0 text-center font-mono text-sm tabular-nums py-1.5 bg-surface border border-outline rounded-lg text-on-surface ${repsPlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition`}
        />
      )}

      {cols.reps && cols.weight && (
        <span className="text-on-surface-dim text-xs flex-shrink-0 select-none w-3 text-center">×</span>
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
          className={`flex-1 min-w-0 text-center font-mono text-sm tabular-nums py-1.5 bg-surface border border-outline rounded-lg text-on-surface ${weightPlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition`}
        />
      )}

      {cols.duration && (
        <div className={`${isActive && !isCompleted ? 'flex items-center gap-1' : ''} ${compactExtraClass}`}>
          <input
            type="number"
            inputMode="numeric"
            min="0"
            placeholder={durPlaceholder}
            value={dur}
            onChange={(e) => {
              swPausedRemainingRef.current = null;
              swInitialTargetRef.current = 0;
              const v = e.target.value;
              setDur(v);
              onDraftChange(set.id, { reps, weight, dur: v, rpe });
            }}
            onBlur={() => handleBlurSave()}
            disabled={inputDisabled}
            className={`w-full min-w-0 text-center font-mono text-sm tabular-nums py-1.5 bg-surface border rounded-lg text-on-surface ${durPlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition ${
              swRunning ? 'border-warning/60' : 'border-outline'
            }`}
          />
          {isActive && !isCompleted && (
            <button
              type="button"
              onClick={toggleStopwatch}
              title={swRunning ? 'Зупинити секундомір' : 'Запустити секундомір'}
              aria-label={swRunning ? 'Зупинити секундомір' : 'Запустити секундомір'}
              className={`w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center border transition ${
                swRunning
                  ? 'bg-warning/15 border-warning/50 text-warning animate-pulse'
                  : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-primary hover:border-outline-strong'
              }`}
            >
              {swRunning ? (
                <Pause className="h-3 w-3 fill-current" strokeWidth={1.75} />
              ) : (
                <Play className="h-3 w-3 fill-current" strokeWidth={1.75} />
              )}
            </button>
          )}
        </div>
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
          className={`${compactExtraClass} text-center font-mono text-sm tabular-nums py-1.5 bg-surface border border-outline rounded-lg text-on-surface ${rpePlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition`}
        />
      )}

      {showComplete && (
        <button
          type="button"
          onClick={handleComplete}
          disabled={saving}
          aria-label={isCompleted ? 'Зняти відмітку виконання' : 'Позначити підхід виконаним'}
          className={`w-8 h-8 flex-shrink-0 rounded-lg flex items-center justify-center transition ${
            isCompleted
              ? 'bg-primary text-on-primary'
              : 'border border-outline bg-surface-elevated text-on-surface-muted hover:border-primary/50 hover:text-primary'
          }`}
        >
          {saving ? (
            <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
          ) : (
            <Check className="h-4 w-4" strokeWidth={2.25} />
          )}
        </button>
      )}

      {canDeleteRow && (
        <button
          type="button"
          onClick={handleDeleteClick}
          title={set.is_extra ? 'Видалити додатковий підхід' : 'Видалити підхід'}
          aria-label={set.is_extra ? 'Видалити додатковий підхід' : 'Видалити підхід'}
          className="w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center text-on-surface-dim hover:text-danger hover:bg-danger/10 transition"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      )}
      {!canDeleteRow && canEditPlan && <span className="w-7 flex-shrink-0" />}
      </div>

      {/* Компактна мітка "+ дод." під час тренування */}
      {!isDone && set.is_extra && (
        <div className="pl-8 flex items-center gap-1.5 text-[10px]">
          <span className="px-1.5 py-0.5 rounded bg-surface-card text-on-surface-muted border border-outline-strong font-medium">
            + дод. підхід
          </span>
        </div>
      )}

      {/* Рядковий розбір План vs Факт у DONE-сесіях */}
      {isDone && diff && (diff.status === 'extra' || diff.status === 'missed' || diff.planSummary) && (
        <div className="pl-8 flex flex-wrap items-center gap-1 text-[10px] font-mono tabular-nums">
          {diff.status === 'extra' && (
            <span className="px-1.5 py-0.5 rounded bg-surface-card text-on-surface border border-outline-strong font-medium">
              + дод.
            </span>
          )}
          {diff.status === 'missed' && (
            <span className="px-1.5 py-0.5 rounded bg-danger/10 text-danger border border-danger/25 font-sans font-medium">
              Пропущено
            </span>
          )}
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
};

// ─── SessionExerciseBlock ──────────────────────────────────

interface SessionExerciseBlockProps {
  canEditPlan: boolean;
  canAddExtraSet: boolean;
  showPlanControls?: boolean;
  se: SessionExercise;
  sessionId: number;
  sessionStatus: string;
  onSetUpdated: (updatedSet: SessionExerciseSet) => void;
  onSetDeleted: (setId: number) => void;
  onAddSets: (
    count: number,
    source?: {
      reps?: number;
      repsMax?: number;
      weight?: number;
      dur?: number;
      rpe?: number;
      isWarmup?: boolean;
      fillActual?: boolean;
    }
  ) => Promise<void>;
  onRemove: () => void;
  onSwap?: () => void;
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
  showPlanControls = true,
  se,
  sessionId,
  sessionStatus,
  onSetUpdated,
  onSetDeleted,
  onAddSets,
  onRemove,
  onSwap,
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

  const existingWorkingSets = se.sets.filter((s) => !s.is_warmup);
  const missingLastSets =
    canEditPlan && se.last_sets && se.last_sets.length > existingWorkingSets.length
      ? se.last_sets.slice(existingWorkingSets.length)
      : [];

  const fillableSets = (() => {
    if (!se.last_sets || se.last_sets.length === 0) return [];
    const targetSets = isPlanned
      ? existingWorkingSets
      : existingWorkingSets.filter((s) => !s.completed);
    return targetSets
      .map((s) => {
        const workIdx = existingWorkingSets.indexOf(s);
        const ref = se.last_sets![Math.min(workIdx, se.last_sets!.length - 1)];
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
    if (applyingLastSets || (fillableSets.length === 0 && missingLastSets.length === 0)) return;
    setApplyingLastSets(true);
    try {
      let enabledWeight = false;
      let enabledReps = false;
      let enabledDur = false;
      let enabledRpe = false;
      for (const { set: targetSet, patch } of fillableSets) {
        if ('actual_weight' in patch || 'planned_weight' in patch) enabledWeight = true;
        if ('actual_reps' in patch || 'planned_reps' in patch) enabledReps = true;
        if ('actual_duration_sec' in patch || 'planned_duration_sec' in patch) enabledDur = true;
        const updated = await api.updateSessionSet(sessionId, se.id, targetSet.id, patch);
        onSetUpdated(updated);
      }
      if (canEditPlan && missingLastSets.length > 0) {
        for (const ref of missingLastSets) {
          if (ref.weight != null) enabledWeight = true;
          if (ref.reps != null) enabledReps = true;
          if (ref.duration_sec != null) enabledDur = true;
          if (ref.rpe != null) enabledRpe = true;
          await onAddSets(1, {
            reps: ref.reps ?? undefined,
            weight: ref.weight ?? undefined,
            dur: ref.duration_sec ?? undefined,
            rpe: ref.rpe ?? undefined,
            isWarmup: false,
            fillActual: !isPlanned,
          });
        }
      }
      setCols((prev) => ({
        ...prev,
        weight: prev.weight || enabledWeight,
        reps: prev.reps || enabledReps,
        duration: prev.duration || enabledDur,
        rpe: prev.rpe || enabledRpe,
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
      draggable={canEditPlan && showPlanControls}
      onDragStart={canEditPlan && showPlanControls ? onDragStart : undefined}
      onDragOver={canEditPlan && showPlanControls ? onDragOver : undefined}
      onDrop={canEditPlan && showPlanControls ? onDrop : undefined}
      onDragEnd={canEditPlan && showPlanControls ? onDragEnd : undefined}
      className={`bg-surface-card border rounded-2xl overflow-hidden transition-colors ${
        isDragOver
          ? 'border-primary/60 bg-surface-elevated/50 scale-[1.01]'
          : isDragging
          ? 'border-outline-strong opacity-40'
          : 'border-outline'
      }`}
    >
      <div className="flex items-center gap-2 p-3">
        {canEditPlan && showPlanControls && (
          <div className="text-on-surface-dim cursor-grab active:cursor-grabbing select-none flex-shrink-0 flex items-center">
            <GripVertical className="h-4 w-4" strokeWidth={1.5} />
          </div>
        )}

        <div
          className="w-10 h-10 rounded-lg overflow-hidden border border-outline bg-surface-elevated flex items-center justify-center flex-shrink-0 cursor-pointer"
          onClick={() => onInfoOpen(ex)}
        >
          {firstImg ? (
            <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
          ) : (
            <Dumbbell className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
          )}
        </div>

        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onInfoOpen(ex)}>
          <p className="text-sm font-semibold text-on-surface truncate">{ex?.name || '—'}</p>
          {ex?.personal_note && (
            <p className="text-[11px] text-on-surface-muted truncate mt-0.5">
              {ex.personal_note}
            </p>
          )}
        </div>

        <ColumnConfigButton cols={cols} onChange={setCols} />

        {canEditPlan && onSwap && (
          <button
            type="button"
            onClick={onSwap}
            className="w-7 h-7 flex items-center justify-center rounded-lg border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong flex-shrink-0 transition"
            title="Замінити вправу"
            aria-label="Замінити вправу"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}

        {canEditPlan && showPlanControls && (
          <button
            type="button"
            onClick={openNoteEdit}
            className="w-7 h-7 flex items-center justify-center rounded-lg border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong flex-shrink-0 transition"
            title="Нотатка тренування"
            aria-label="Нотатка тренування"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        )}

        {canEditPlan && showPlanControls && (
          <button
            type="button"
            onClick={handleRemoveClick}
            className={`text-xs h-7 px-2 rounded-lg transition flex-shrink-0 border flex items-center justify-center ${
              confirmRemove
                ? 'bg-danger/12 text-danger border-danger/35 font-medium'
                : 'text-on-surface-dim border-outline hover:text-danger hover:border-danger/30'
            }`}
            aria-label={confirmRemove ? 'Підтвердити видалення вправи' : 'Видалити вправу'}
          >
            {confirmRemove ? 'Видалити?' : <X className="h-3.5 w-3.5" strokeWidth={1.75} />}
          </button>
        )}
      </div>

      {lastSetsSummary && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-surface-elevated border border-outline rounded-xl flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <RotateCcw className="h-3 w-3 text-on-surface-subtle flex-shrink-0" strokeWidth={1.75} />
            <p className="font-mono text-[11px] text-on-surface-muted tabular-nums truncate">
              Минулого разу: {lastSetsSummary}
            </p>
          </div>
          {(fillableSets.length > 0 || missingLastSets.length > 0) && (
            <button
              type="button"
              disabled={applyingLastSets}
              onClick={handleApplyLastSets}
              className="flex-shrink-0 px-2 py-0.5 rounded-lg bg-surface-card hover:border-primary/50 border border-outline-strong text-[10px] font-medium text-on-surface transition disabled:opacity-50 inline-flex items-center gap-1"
            >
              {applyingLastSets ? (
                <span>...</span>
              ) : (
                <>
                  <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.75} />
                  <span>{missingLastSets.length > 0 ? `Підставити (+${missingLastSets.length})` : 'Підставити'}</span>
                </>
              )}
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
            className="flex-1 text-xs bg-surface border border-outline-strong rounded-xl px-3 py-2 text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary resize-none"
          />
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              handleNoteBlur();
            }}
            aria-label="Зберегти коментар"
            className="w-9 h-9 flex items-center justify-center bg-primary hover:opacity-90 rounded-xl text-on-primary transition flex-shrink-0"
          >
            <Check className="h-4 w-4" strokeWidth={2.25} />
          </button>
        </div>
      ) : noteValue ? (
        <div
          className={`mx-3 mb-2 px-2.5 py-1.5 bg-surface-elevated/70 border border-outline rounded-xl flex items-start gap-1.5 ${
            canEditPlan ? 'cursor-pointer hover:border-outline-strong' : ''
          } transition`}
          onClick={openNoteEdit}
        >
          <MessageSquare className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="text-xs text-on-surface-muted">{noteValue}</p>
        </div>
      ) : null}

      <div className="flex items-center gap-1.5 px-4 pb-1 text-[10px] text-on-surface-subtle font-medium">
        <div className="w-7 text-center flex-shrink-0 font-mono">#</div>
        {cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
        {cols.reps && cols.weight && <div className="w-3 flex-shrink-0" />}
        {cols.weight && <div className="flex-1 min-w-0 text-center">Вага (кг)</div>}
        {cols.duration && <div className={`${compactExtraClass} text-center`}>Сек</div>}
        {cols.rpe && <div className={`${compactExtraClass} text-center`}>RPE</div>}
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

        {canEditPlan && showPlanControls && (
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

        {((!canEditPlan && canAddExtraSet) || (canEditPlan && !showPlanControls && canAddExtraSet)) && (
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
            className="w-full py-2 rounded-xl border border-dashed border-outline-strong bg-surface-card hover:border-primary/50 text-xs font-semibold text-on-surface-muted hover:text-primary transition disabled:opacity-50 inline-flex items-center justify-center gap-1"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span>{addingSets ? 'Додавання...' : 'Додатковий підхід'}</span>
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
  const { data: muscleGroups = [] } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });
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

  const [mode, setMode] = useState<'view' | 'edit'>(isNewlyCreated ? 'edit' : 'view');
  const [viewTab, setViewTab] = useState<'exercises' | 'muscles'>('exercises');
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const [titleInput, setTitleInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [restInput, setRestInput] = useState(90);
  const [durationInput, setDurationInput] = useState('');
  const [showRestPicker, setShowRestPicker] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isTemplateSelectorOpen, setIsTemplateSelectorOpen] = useState(false);
  const [notifyingStudent, setNotifyingStudent] = useState(false);
  const [studentNotified, setStudentNotified] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  // Запис минулого тренування
  const [isLogPastOpen, setIsLogPastOpen] = useState(false);
  const [pastDurationInput, setPastDurationInput] = useState('');
  const [pastMarkAllDone, setPastMarkAllDone] = useState(true);
  const [pastFeedbackRating, setPastFeedbackRating] = useState<number | null>(null);
  const [pastFeedbackComment, setPastFeedbackComment] = useState('');
  const [loggingPast, setLoggingPast] = useState(false);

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
  const [swappingSe, setSwappingSe] = useState<SessionExercise | null>(null);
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
      const mins = getSessionDurationMinutes(session.started_at, session.finished_at);
      setDurationInput(mins != null ? String(mins) : '');
    }
  }, [
    session?.id,
    session?.title,
    session?.description,
    session?.planned_date,
    session?.rest_duration_seconds,
    session?.started_at,
    session?.finished_at,
  ]);

  useEffect(() => {
    if (isOpen) {
      setMode(isNewlyCreated ? 'edit' : 'view');
      setViewTab('exercises');
      setIsMenuOpen(false);
      setIsLogPastOpen(false);
    } else {
      setConfirmFinish(false);
      setConfirmDelete(false);
      setTemplateSaved(false);
      setShowRestPicker(false);
      setIsDatePickerOpen(false);
      setIsMenuOpen(false);
      setIsLogPastOpen(false);
      setStudentNotified(false);
      setDragSrcId(null);
      setDragOverId(null);
    }
  }, [isOpen, sessionId, isNewlyCreated]);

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

  const isPlanned = session?.status === 'PLANNED';
  const isActive = session?.status === 'IN_PROGRESS';
  const isDone = session?.status === 'DONE';

  const isOwner = !!(session && user && session.owner_id === user.id);
  const isViewingAsTrainer = !!(session && user && session.owner_id !== user.id);
  const canEditPlan = session ? (isOwner ? session.trainer_id == null : true) : true;
  const canAddExtraSet = !canEditPlan && (isActive || isDone);
  const canEditSession = canEditPlan || isDone;

  const dateKind = session ? classifySessionDate(session.planned_date) : 'today';
  const canStartNow = isPlanned && (dateKind === 'today' || dateKind === 'night_yesterday');
  const isPastPlanned = isPlanned && dateKind === 'past';
  const canResumeNow = session ? canResumeDoneSession(session) : false;

  const exercises = session?.exercises || [];
  const completedSets = exercises.flatMap((se) => se.sets).filter((s) => s.completed).length;
  const totalSets = exercises.flatMap((se) => se.sets).length;
  const comparison = session && isDone ? computeSessionComparison(session) : null;
  const sessionDurationMin = session
    ? getSessionDurationMinutes(session.started_at, session.finished_at)
    : null;

  const muscleLoad = useMemo(
    () =>
      computeWorkoutMuscleLoad(exercises, muscleGroups, {
        mode: 'weighted',
        setsScope: isDone ? 'actual' : 'planned',
      }),
    [exercises, muscleGroups, isDone]
  );

  const estimatedMinutes = useMemo(
    () => estimateWorkoutMinutes(exercises, session?.rest_duration_seconds ?? 90),
    [exercises, session?.rest_duration_seconds]
  );

  const renderStatusBadgeContent = () => {
    if (isActive) {
      return (
        <>
          <Clock className="h-3 w-3" strokeWidth={1.75} />
          <span className="font-mono tabular-nums">{timer}</span>
        </>
      );
    }
    if (isDone) {
      return (
        <>
          <Check className="h-3 w-3" strokeWidth={2.25} />
          <span>Виконано</span>
        </>
      );
    }
    if (dateKind === 'night_yesterday') {
      return (
        <>
          <Moon className="h-3 w-3" strokeWidth={1.75} />
          <span>Нічне</span>
        </>
      );
    }
    return (
      <>
        <Calendar className="h-3 w-3" strokeWidth={1.75} />
        <span>План</span>
      </>
    );
  };

  const patchLocalSession = (updater: (prev: any) => any) => {
    queryClient.setQueryData(['session', sessionId], (old: any) => (old ? updater(old) : old));
  };

  const handleSaveSessionMeta = async (overrides?: {
    title?: string;
    description?: string | null;
    planned_date?: string;
    rest_duration_seconds?: number;
    duration_minutes?: number | null;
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
    const hasDurationOverride = overrides !== undefined && 'duration_minutes' in overrides;

    if (
      !hasDurationOverride &&
      nextTitle === session.title &&
      nextDesc === (session.description || null) &&
      nextDate === session.planned_date &&
      nextRest === (session.rest_duration_seconds ?? 90)
    ) {
      return;
    }
    try {
      const payload: Record<string, any> = {
        title: nextTitle,
        description: nextDesc,
        planned_date: nextDate || undefined,
        rest_duration_seconds: nextRest,
        client_today: getLocalTodayStr(),
      };
      if (hasDurationOverride) {
        payload.duration_minutes = overrides!.duration_minutes;
      }
      const updated = await api.updateSession(session.id, payload);
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      onUpdate();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleSaveDurationInput = async () => {
    if (!session || !canEditPlan || !isDone) return;
    const trimmed = durationInput.trim();
    if (!trimmed) {
      if (sessionDurationMin != null) {
        await handleSaveSessionMeta({ duration_minutes: null });
      }
      return;
    }
    const parsed = parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDurationInput(sessionDurationMin != null ? String(sessionDurationMin) : '');
      return;
    }
    const clamped = Math.min(1440, parsed);
    if (clamped === sessionDurationMin) return;
    await handleSaveSessionMeta({ duration_minutes: clamped });
  };

  const handleMoveToToday = async () => {
    if (!session || !canEditPlan) return;
    const todayStr = getLocalTodayStr();
    setDateInput(todayStr);
    await handleSaveSessionMeta({ planned_date: todayStr });
    haptic.selection();
  };

  const openLogPastModal = () => {
    setPastDurationInput(sessionDurationMin != null ? String(sessionDurationMin) : '');
    setPastMarkAllDone(totalSets > 0);
    setPastFeedbackRating(session?.student_feedback_rating ?? null);
    setPastFeedbackComment(session?.student_feedback_comment ?? '');
    setIsLogPastOpen(true);
  };

  const handleConfirmLogPast = async (manualEntry: boolean) => {
    if (!session || loggingPast) return;
    setLoggingPast(true);
    try {
      if (!manualEntry && pastMarkAllDone && totalSets > completedSets) {
        const completed = await api.completeAllSessionSets(session.id);
        queryClient.setQueryData(['session', session.id], completed);
      }
      const trimmedDur = pastDurationInput.trim();
      const parsedDur = trimmedDur ? parseInt(trimmedDur, 10) : null;
      const validDur =
        parsedDur != null && Number.isFinite(parsedDur) && parsedDur > 0
          ? Math.min(1440, parsedDur)
          : undefined;
      const payload: {
        feedback_rating?: number | null;
        feedback_comment?: string | null;
        duration_minutes?: number | null;
      } = {};
      if (validDur !== undefined) payload.duration_minutes = validDur;
      if (isOwner && session.trainer_id != null) {
        payload.feedback_rating = pastFeedbackRating;
        payload.feedback_comment = pastFeedbackComment.trim() || null;
      }
      const updated = await api.finishSession(session.id, payload);
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      setIsLogPastOpen(false);
      haptic.success();
      onUpdate();
      if (manualEntry) {
        setMode('edit');
      } else {
        setMode('view');
        setViewTab('exercises');
      }
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setLoggingPast(false);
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
      toast.error(`Помилка: ${e.message}`);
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
      toast.error(`Помилка: ${e.message}`);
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

  const swapInitialMuscle = useMemo(() => {
    const ex = swappingSe?.exercise;
    if (!ex || !ex.muscles || ex.muscles.length === 0 || muscleGroups.length === 0) return null;
    const primary = ex.muscles.find((m) => m.role === 'primary') || ex.muscles[0];
    const byId = new Map(muscleGroups.map((g) => [g.id, g]));
    let cur = byId.get(primary.muscle_group_id);
    const seen = new Set<number>();
    while (cur && cur.parent_group_id != null && !seen.has(cur.id)) {
      seen.add(cur.id);
      const parent = byId.get(cur.parent_group_id);
      if (!parent) break;
      cur = parent;
    }
    return cur || null;
  }, [swappingSe, muscleGroups]);

  const handleSwapExercise = async (newExerciseId: number) => {
    if (!session || !swappingSe) return;
    if (newExerciseId === swappingSe.exercise_id) return;
    const updatedSe = await api.updateSessionExercise(session.id, swappingSe.id, {
      exercise_id: newExerciseId,
    });
    patchLocalSession((prev) => ({
      ...prev,
      exercises: (prev.exercises || []).map((item: SessionExercise) =>
        item.id === updatedSe.id ? updatedSe : item
      ),
    }));
    queryClient.invalidateQueries({ queryKey: ['sessions'] });
    queryClient.invalidateQueries({ queryKey: ['active-session'] });
    haptic.success();
    toast.success('Вправу замінено');
  };

  const handleStart = async () => {
    if (!session) return;
    try {
      const updated = await api.startSession(session.id);
      haptic.medium();
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      queryClient.invalidateQueries({ queryKey: ['active-session'] });
      onUpdate();
      setShowStepHint(true);
      setTimeout(() => {
        progressBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
      setTimeout(() => setShowStepHint(false), 5000);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleResume = async () => {
    if (!session) return;
    try {
      const updated = await api.resumeSession(session.id);
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      queryClient.invalidateQueries({ queryKey: ['active-session'] });
      onUpdate();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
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
      const updated = await api.finishSession(session.id);
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      haptic.success();
      setIsStepByStepOpen(false);
      setMode('view');
      setViewTab('exercises');
      setConfirmFinish(false);
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      queryClient.invalidateQueries({ queryKey: ['active-session'] });
      toast.success('Тренування завершено');
      onUpdate();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleConfirmFinishWithFeedback = async () => {
    if (!session || finishingWithFeedback) return;
    setFinishingWithFeedback(true);
    try {
      const updated = await api.finishSession(session.id, {
        feedback_rating: feedbackRating,
        feedback_comment: feedbackComment.trim() || null,
      });
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      haptic.success();
      setIsFeedbackModalOpen(false);
      setIsStepByStepOpen(false);
      setMode('view');
      setViewTab('exercises');
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      queryClient.invalidateQueries({ queryKey: ['active-session'] });
      toast.success('Тренування завершено');
      onUpdate();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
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
      toast.error(`Помилка: ${e.message}`);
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
        client_today: getLocalTodayStr(),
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
      toast.error(`Помилка: ${e.message}`);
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
      toast.error(`Помилка: ${e.message}`);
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
      toast.error(`Помилка: ${e.message}`);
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
      toast.error(`Помилка: ${e.message}`);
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
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleAddSets = async (
    se: SessionExercise,
    count: number,
    source?: {
      reps?: number;
      repsMax?: number;
      weight?: number;
      dur?: number;
      rpe?: number;
      isWarmup?: boolean;
      fillActual?: boolean;
    }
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
              ...(source?.fillActual
                ? {
                    actual_reps: reps,
                    actual_weight: weight,
                    actual_duration_sec: dur,
                    actual_rpe: rpe,
                  }
                : {}),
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
      toast.error(`Помилка: ${e.message}`);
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

  const isEditMode = mode === 'edit';
  const showFullPlanEditor = isEditMode && canEditPlan;

  const formattedSessionDate = session
    ? new Date(session.planned_date + 'T00:00:00').toLocaleDateString('uk-UA', {
        day: 'numeric',
        month: 'long',
      })
    : '';
  const formattedSessionDateShort = session
    ? new Date(session.planned_date + 'T00:00:00').toLocaleDateString('uk-UA', {
        day: 'numeric',
        month: 'short',
      })
    : '';

  const renderPlanVsActualCard = () => {
    if (!isDone || !comparison || !session) return null;
    return (
      <div className="bg-surface-card border border-outline rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg border border-outline bg-surface-elevated flex items-center justify-center flex-shrink-0">
              <BarChart3 className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-xs font-semibold text-on-surface">План vs Факт</p>
              <p className="text-[11px] text-on-surface-subtle font-mono tabular-nums">
                {sessionDurationMin != null
                  ? `Тривалість: ${formatDurationMinutes(sessionDurationMin)}`
                  : formattedSessionDate}
              </p>
            </div>
          </div>
          {isViewingAsTrainer && session.reviewed_at && (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full bg-success/10 text-success border border-success/25 font-medium">
              <Check className="h-3 w-3" strokeWidth={2.25} />
              <span>Перевірено</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="bg-surface border border-outline rounded-xl p-2">
            <p className="font-mono text-sm font-semibold text-success tabular-nums">
              {comparison.completedPlannedCount}/{comparison.plannedCount}
            </p>
            <p className="text-[10px] text-on-surface-subtle">
              {comparison.plannedCount > 0 ? `${comparison.completionPct}% виконано` : 'Підходів'}
            </p>
          </div>
          <div className="bg-surface border border-outline rounded-xl p-2">
            <p
              className={`font-mono text-sm font-semibold tabular-nums ${
                comparison.avgRpeDelta == null
                  ? 'text-on-surface-dim'
                  : comparison.avgRpeDelta >= 0.8
                  ? 'text-danger'
                  : comparison.avgRpeDelta <= -0.8
                  ? 'text-on-surface-muted'
                  : 'text-on-surface'
              }`}
            >
              {comparison.avgRpeDelta == null
                ? '—'
                : `${comparison.avgRpeDelta > 0 ? '+' : ''}${formatNum(comparison.avgRpeDelta)}`}
            </p>
            <p className="text-[10px] text-on-surface-subtle">Сер. Δ RPE</p>
          </div>
          <div className="bg-surface border border-outline rounded-xl p-2">
            <p
              className={`font-mono text-sm font-semibold tabular-nums ${
                comparison.extraCount > 0
                  ? 'text-on-surface'
                  : comparison.missedCount > 0
                  ? 'text-danger'
                  : 'text-on-surface-muted'
              }`}
            >
              {comparison.extraCount > 0
                ? `+${comparison.extraCount}`
                : comparison.missedCount > 0
                ? `-${comparison.missedCount}`
                : '0'}
            </p>
            <p className="text-[10px] text-on-surface-subtle">
              {comparison.extraCount > 0 ? 'Дод. підх.' : 'Пропущено'}
            </p>
          </div>
        </div>

        {(session.student_feedback_rating != null || session.student_feedback_comment) && (
          <div className="pt-2 border-t border-outline space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-on-surface-subtle font-medium">Відгук учня</span>
              {session.student_feedback_rating != null && (
                <span className="font-medium text-on-surface">
                  Самопочуття:{' '}
                  <span className="font-mono tabular-nums">{session.student_feedback_rating}/5</span>
                </span>
              )}
            </div>
            {session.student_feedback_comment && (
              <p className="text-xs text-on-surface-muted leading-relaxed whitespace-pre-wrap">
                {session.student_feedback_comment}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderFooter = (): React.ReactNode => {
    if (loading || !session) return undefined;

    if (isEditMode) {
      if (isViewingAsTrainer && isPlanned) {
        return (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await handleSaveSessionMeta();
                await handleSaveDurationInput();
                setMode('view');
              }}
              className="flex-1 py-3 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition inline-flex items-center justify-center gap-1.5"
            >
              <Check className="h-4 w-4" strokeWidth={2.25} />
              <span>Готово</span>
            </button>
            <button
              type="button"
              onClick={handleNotifyStudent}
              disabled={notifyingStudent}
              className={`flex-1 py-3 rounded-xl font-semibold text-sm transition inline-flex items-center justify-center gap-1.5 border ${
                studentNotified
                  ? 'bg-success/10 border-success/35 text-success'
                  : 'bg-surface-elevated border-outline hover:border-outline-strong text-on-surface'
              }`}
            >
              {notifyingStudent ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              ) : studentNotified ? (
                <>
                  <Check className="h-4 w-4" strokeWidth={2.25} />
                  <span>Надіслано</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" strokeWidth={1.5} />
                  <span>Надіслати</span>
                </>
              )}
            </button>
          </div>
        );
      }
      return (
        <button
          type="button"
          onClick={async () => {
            await handleSaveSessionMeta();
            await handleSaveDurationInput();
            setMode('view');
          }}
          className="w-full py-3 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition inline-flex items-center justify-center gap-1.5"
        >
          <Check className="h-4 w-4" strokeWidth={2.25} />
          <span>Готово</span>
        </button>
      );
    }

    // View mode — ТРЕНЕР
    if (isViewingAsTrainer) {
      if (isPlanned) {
        return (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleNotifyStudent}
              disabled={notifyingStudent}
              className={`flex-1 py-3 rounded-xl font-semibold text-sm transition inline-flex items-center justify-center gap-1.5 ${
                studentNotified
                  ? 'bg-success/10 border border-success/35 text-success'
                  : 'bg-primary hover:opacity-90 text-on-primary'
              }`}
            >
              {notifyingStudent ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              ) : studentNotified ? (
                <>
                  <Check className="h-4 w-4" strokeWidth={2.25} />
                  <span>Надіслано учню</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" strokeWidth={1.75} />
                  <span>Надіслати учню</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className="px-4 py-3 rounded-xl font-medium text-sm bg-surface-elevated hover:border-outline-strong border border-outline text-on-surface transition inline-flex items-center gap-1.5"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Редагувати</span>
            </button>
          </div>
        );
      }
      if (isActive) {
        return (
          <div className="flex items-center gap-2">
            <div className="flex-1 px-3 py-2.5 rounded-xl bg-warning/10 border border-warning/35 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-warning animate-pulse flex-shrink-0" />
              <span className="font-mono text-xs font-semibold text-warning tabular-nums">
                LIVE · {completedSets}/{totalSets} підх.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className="px-4 py-2.5 rounded-xl font-medium text-sm bg-surface-elevated hover:border-outline-strong border border-outline text-on-surface transition inline-flex items-center gap-1.5"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>План</span>
            </button>
          </div>
        );
      }
      if (isDone) {
        if (!session.reviewed_at) {
          return (
            <button
              type="button"
              onClick={handleMarkReviewed}
              disabled={reviewing}
              className="w-full py-3 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              {reviewing ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              ) : (
                <>
                  <Check className="h-4 w-4" strokeWidth={2.25} />
                  <span>Позначити перевіреним</span>
                </>
              )}
            </button>
          );
        }
        return (
          <button
            type="button"
            onClick={openDuplicateModal}
            className="w-full py-3 rounded-xl font-medium text-sm bg-surface-elevated hover:border-outline-strong border border-outline text-on-surface transition inline-flex items-center justify-center gap-1.5"
          >
            <Copy className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
            <span>Запланувати наступне</span>
          </button>
        );
      }
      return undefined;
    }

    // View mode — АТЛЕТ / УЧЕНЬ
    if (isPlanned && canStartNow) {
      return (
        <button
          type="button"
          onClick={handleStart}
          className="w-full py-3.5 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition inline-flex items-center justify-center gap-2"
        >
          {dateKind === 'night_yesterday' ? (
            <>
              <Moon className="h-4 w-4" strokeWidth={1.75} />
              <span>Почати нічне тренування</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
              <span>Почати тренування</span>
            </>
          )}
        </button>
      );
    }

    if (isPlanned && dateKind === 'future') {
      return (
        <div className="flex items-center gap-2">
          <div className="flex-1 text-center py-2.5 px-3 rounded-xl font-mono text-xs font-medium text-on-surface-muted bg-surface-card border border-outline inline-flex items-center justify-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{formattedSessionDate}</span>
          </div>
          {canEditPlan && (
            <button
              type="button"
              onClick={() => setMode('edit')}
              className="px-4 py-2.5 rounded-xl font-medium text-sm bg-surface-elevated hover:border-outline-strong border border-outline text-on-surface transition inline-flex items-center gap-1.5"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Редагувати</span>
            </button>
          )}
        </div>
      );
    }

    if (isPlanned && isPastPlanned) {
      return (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={openLogPastModal}
            className="flex-1 py-3 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition inline-flex items-center justify-center gap-1.5"
          >
            <PenLine className="h-4 w-4" strokeWidth={1.75} />
            <span>Записати виконання</span>
          </button>
          {canEditPlan && (
            <button
              type="button"
              onClick={handleMoveToToday}
              className="px-3.5 py-3 rounded-xl font-medium text-xs bg-surface-elevated hover:border-outline-strong border border-outline text-on-surface transition whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <Calendar className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
              <span>На сьогодні</span>
            </button>
          )}
        </div>
      );
    }

    if (isActive) {
      return (
        <div className="flex gap-2">
          {totalSets > 0 && (
            <button
              type="button"
              onClick={() => setIsStepByStepOpen(true)}
              className="px-4 py-3.5 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
              <span>Покроково</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleFinish}
            className={`flex-1 py-3.5 rounded-xl font-semibold text-sm transition inline-flex items-center justify-center gap-1.5 ${
              confirmFinish
                ? 'border border-warning/45 bg-warning/15 text-warning animate-pulse'
                : 'border border-outline bg-surface-elevated text-on-surface hover:border-primary/50'
            }`}
          >
            {confirmFinish ? (
              <>
                <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
                <span>Підтвердити завершення</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4" strokeWidth={2.25} />
                <span>Завершити</span>
              </>
            )}
          </button>
        </div>
      );
    }

    return undefined;
  };

  return (
    <>
      <FullscreenModal
        isOpen={isOpen}
        onClose={handleClose}
        title={showFullPlanEditor ? undefined : session?.title || '…'}
        titleNode={
          showFullPlanEditor && session ? (
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              onBlur={() => handleSaveSessionMeta()}
              placeholder="Назва тренування..."
              className="w-full bg-transparent text-headline-md-mobile font-semibold text-on-surface placeholder:text-on-surface-dim focus:outline-none border-b border-transparent focus:border-primary pb-0.5 transition"
            />
          ) : undefined
        }
        zIndex={zIndex}
        footer={renderFooter()}
        headerCenter={
          session ? (
            <div className="flex items-center gap-1.5">
              {isConnected && (
                <span
                  className="w-2 h-2 rounded-full bg-success animate-pulse"
                  title="Live-синхронізація активна"
                />
              )}
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-full border ${
                  isActive
                    ? 'bg-warning/12 border-warning/35 text-warning'
                    : isDone
                    ? 'bg-success/10 border-success/25 text-success'
                    : 'bg-surface-elevated border-outline text-on-surface-muted'
                }`}
              >
                {renderStatusBadgeContent()}
              </span>
              {!isEditMode && canEditSession && (
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className="h-8 w-8 rounded-lg bg-surface-elevated hover:border-outline-strong border border-outline flex items-center justify-center text-on-surface-muted hover:text-primary transition"
                  aria-label="Редагувати"
                  title="Редагувати"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
              {!isEditMode && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(false);
                    setIsMenuOpen(true);
                  }}
                  className="h-8 w-8 rounded-lg bg-surface-elevated hover:border-outline-strong border border-outline flex items-center justify-center text-on-surface-muted hover:text-primary transition"
                  aria-label="Меню дій"
                  title="Дії"
                >
                  <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
                </button>
              )}
            </div>
          ) : undefined
        }
      >
        {loading && (
          <div className="flex justify-center py-20">
            <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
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
                      className={`flex-shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition ${
                        isCurrent
                          ? 'bg-warning/12 border-warning/40 text-warning'
                          : 'bg-surface-card border-outline text-on-surface-muted hover:border-outline-strong'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isCurrent ? 'bg-warning animate-pulse' : 'bg-success'
                        }`}
                      />
                      <span className="max-w-[90px] truncate">{ls.student_name.split(' ')[0]}</span>
                      <span className="text-[10px] text-on-surface-subtle font-mono tabular-nums">
                        {ls.completed_sets}/{ls.total_sets}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* VIEW MODE для PLANNED та DONE */}
            {!isEditMode && (isPlanned || isDone) && (
              <>
                {isPlanned && dateKind === 'night_yesterday' && (
                  <div className="px-3 py-2 bg-surface-card border border-outline rounded-xl text-xs text-on-surface-muted flex items-center gap-2">
                    <Moon className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0" strokeWidth={1.5} />
                    <span>Нічне тренування · запишеться за {formattedSessionDateShort}</span>
                  </div>
                )}

                {!canEditPlan && isPlanned && (
                  <div className="px-3 py-2 bg-surface-card border border-outline rounded-xl text-xs text-on-surface-muted flex items-center gap-2">
                    <ClipboardList className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0" strokeWidth={1.5} />
                    <span>План призначив тренер</span>
                  </div>
                )}

                {isPlanned && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-on-surface-subtle font-mono tabular-nums px-0.5">
                    <span className="inline-flex items-center gap-1 font-sans">
                      <Calendar className="h-3 w-3" strokeWidth={1.5} />
                      {formattedSessionDate}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" strokeWidth={1.5} />
                      {Math.floor(restInput / 60)}:{fmt2(restInput % 60)}
                    </span>
                    <span>{exercises.length} вправ</span>
                    <span>{muscleLoad.totalWorkingSets} роб. підх.</span>
                    {estimatedMinutes > 0 && <span>~{estimatedMinutes} хв</span>}
                  </div>
                )}

                {isDone && renderPlanVsActualCard()}

                {session.description && (
                  <p className="text-xs text-on-surface-muted leading-relaxed whitespace-pre-wrap px-0.5">
                    {session.description}
                  </p>
                )}

                {/* 2 вкладки: Вправи / М'язи */}
                <div className="flex bg-surface-card border border-outline p-1 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => setViewTab('exercises')}
                    className={`flex-1 py-2 rounded-lg text-label-sm transition ${
                      viewTab === 'exercises'
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'text-on-surface-subtle hover:text-on-surface'
                    }`}
                  >
                    Вправи
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewTab('muscles')}
                    className={`flex-1 py-2 rounded-lg text-label-sm transition ${
                      viewTab === 'muscles'
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'text-on-surface-subtle hover:text-on-surface'
                    }`}
                  >
                    М&apos;язи
                  </button>
                </div>

                {viewTab === 'exercises' ? (
                  <div className="space-y-3">
                    {exercises.length === 0 ? (
                      <div className="border border-dashed border-outline-strong rounded-2xl p-8 text-center space-y-3">
                        <div className="h-12 w-12 rounded-full border border-outline bg-surface-elevated flex items-center justify-center mx-auto">
                          <Dumbbell className="h-5 w-5 text-on-surface-muted" strokeWidth={1.5} />
                        </div>
                        <p className="text-on-surface-subtle text-sm">Вправ ще немає</p>
                        {canEditPlan && (
                          <button
                            type="button"
                            onClick={() => setMode('edit')}
                            className="mt-1 px-4 py-2 rounded-xl border border-outline bg-surface-elevated hover:border-outline-strong text-xs font-semibold text-on-surface transition inline-flex items-center gap-1.5"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
                            <span>Додати вправи</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      exercises.map((se) => (
                        <ReadOnlyExerciseCard
                          key={se.id}
                          exercise={se.exercise}
                          note={se.note}
                          sets={se.sets}
                          mode={isDone ? 'done' : 'planned'}
                          lastSets={se.last_sets}
                          onInfoOpen={(ex) => ex && setInfoExercise(ex)}
                        />
                      ))
                    )}
                  </div>
                ) : (
                  <WorkoutMuscleTab
                    exercises={exercises}
                    muscleGroups={muscleGroups}
                    setsScope={isDone ? 'actual' : 'planned'}
                    subtitle={isDone ? 'Навантаження за фактом' : 'Планове навантаження'}
                  />
                )}
              </>
            )}

            {/* ACTIVE (IN_PROGRESS) view mode */}
            {!isEditMode && isActive && (
              <>
                {!canEditPlan && (
                  <div className="px-3 py-2 bg-surface-card border border-outline rounded-xl text-xs text-on-surface-muted flex items-center gap-2">
                    <ClipboardList className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0" strokeWidth={1.5} />
                    <span>План веде тренер. Записуйте фактичні результати; за потреби можна додати додатковий підхід.</span>
                  </div>
                )}

                {session.description && (
                  <p className="text-xs text-on-surface-muted leading-relaxed px-0.5">
                    {session.description}
                  </p>
                )}

                {totalSets > 0 && (
                  <button
                    ref={progressBarRef}
                    type="button"
                    onClick={() => setIsStepByStepOpen(true)}
                    className={`w-full border rounded-2xl p-3 transition-colors group ${
                      showStepHint
                        ? 'border-primary bg-surface-elevated animate-pulse'
                        : 'bg-surface-card border-outline-strong hover:border-primary/50'
                    }`}
                  >
                    <div className="flex justify-between text-xs text-on-surface-muted mb-1.5">
                      <span className="flex items-center gap-1.5">
                        <ClipboardList className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
                        <span>Підходів виконано</span>
                        {showStepHint ? (
                          <span className="text-[11px] text-primary font-semibold ml-1">
                            Натисніть для покрокового режиму
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-on-surface-subtle opacity-0 group-hover:opacity-100 transition">
                            <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
                            <span>покроковий режим</span>
                          </span>
                        )}
                      </span>
                      <span className="font-mono font-semibold text-on-surface tabular-nums">
                        {completedSets} / {totalSets}
                      </span>
                    </div>
                    <div className="h-1.5 bg-ring-track rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-[width] duration-300"
                        style={{
                          width: totalSets > 0 ? `${(completedSets / totalSets) * 100}%` : '0%',
                        }}
                      />
                    </div>
                  </button>
                )}

                {exercises.length === 0 ? (
                  <div className="border border-dashed border-outline-strong rounded-2xl p-8 text-center space-y-2">
                    <div className="h-12 w-12 rounded-full border border-outline bg-surface-elevated flex items-center justify-center mx-auto">
                      <Dumbbell className="h-5 w-5 text-on-surface-muted" strokeWidth={1.5} />
                    </div>
                    <p className="text-on-surface-subtle text-sm">Вправ ще немає</p>
                  </div>
                ) : (
                  exercises.map((se) => (
                    <SessionExerciseBlock
                      key={se.id}
                      canEditPlan={canEditPlan}
                      canAddExtraSet={canAddExtraSet}
                      showPlanControls={false}
                      se={se}
                      sessionId={session.id}
                      sessionStatus={session.status}
                      onSetUpdated={(updatedSet) => handleSetUpdated(se.id, updatedSet)}
                      onSetDeleted={(setId) => handleSetDeleted(se.id, setId)}
                      onAddSets={(count, source) => handleAddSets(se, count, source)}
                      onRemove={() => handleRemoveExercise(se.id)}
                      onSwap={canEditPlan ? () => setSwappingSe(se) : undefined}
                      onInfoOpen={(ex) => ex && setInfoExercise(ex)}
                      isDragging={false}
                      isDragOver={false}
                      onDragStart={() => {}}
                      onDragOver={() => {}}
                      onDrop={() => {}}
                      onDragEnd={() => {}}
                    />
                  ))
                )}
              </>
            )}

            {/* EDIT MODE */}
            {isEditMode && (
              <>
                {!canEditPlan && (
                  <div className="px-3 py-2 bg-surface-card border border-outline rounded-xl text-xs text-on-surface-muted flex items-center gap-2">
                    <ClipboardList className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0" strokeWidth={1.5} />
                    <span>План веде тренер. Записуйте фактичні результати; за потреби можна додати додатковий підхід.</span>
                  </div>
                )}

                {canEditPlan && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsDatePickerOpen(true)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 bg-surface-card hover:border-outline-strong border border-outline rounded-lg text-xs font-medium text-on-surface transition"
                      >
                        <Calendar className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
                        <span>{formattedSessionDateShort || 'Дата'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowRestPicker((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-mono text-xs font-medium tabular-nums transition ${
                          showRestPicker
                            ? 'bg-primary border-primary text-on-primary'
                            : 'bg-surface-card border-outline text-on-surface-muted hover:border-outline-strong hover:text-on-surface'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>{Math.floor(restInput / 60)}:{fmt2(restInput % 60)}</span>
                      </button>

                      {!isDone && (
                        <button
                          type="button"
                          onClick={() => setIsTemplateSelectorOpen(true)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-surface-card hover:border-outline-strong border border-outline rounded-lg text-xs font-medium text-on-surface transition"
                        >
                          <ClipboardList className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
                          <span>З шаблону</span>
                        </button>
                      )}
                    </div>

                    {showRestPicker && (
                      <div className="flex items-center gap-1.5 flex-wrap p-2 bg-surface-card border border-outline rounded-xl">
                        {[30, 60, 90, 120, 180].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => {
                              setRestInput(sec);
                              handleSaveSessionMeta({ rest_duration_seconds: sec });
                            }}
                            className={`px-2.5 py-1 rounded-lg font-mono text-xs font-semibold tabular-nums border transition ${
                              restInput === sec
                                ? 'bg-primary border-primary text-on-primary'
                                : 'bg-surface border-outline text-on-surface-muted hover:text-on-surface'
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
                          className="w-14 text-center px-1.5 py-1 bg-surface border border-outline rounded-lg font-mono text-xs text-on-surface tabular-nums focus:outline-none focus:border-primary"
                        />
                        <span className="text-[11px] text-on-surface-subtle">с</span>
                      </div>
                    )}

                    {/* Ненав'язливе поле тривалості для DONE-сесії */}
                    {isDone && (
                      <div className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-outline rounded-xl">
                        <Clock className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0" strokeWidth={1.5} />
                        <span className="text-xs text-on-surface-muted">Тривалість (необов&apos;язково):</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          max="1440"
                          value={durationInput}
                          onChange={(e) => setDurationInput(e.target.value)}
                          onBlur={handleSaveDurationInput}
                          placeholder="—"
                          className="w-16 text-center px-2 py-1 bg-surface border border-outline rounded-lg font-mono text-xs text-on-surface tabular-nums placeholder:text-on-surface-dim focus:outline-none focus:border-primary"
                        />
                        <span className="text-[11px] text-on-surface-subtle">хв</span>
                      </div>
                    )}

                    <textarea
                      value={descInput}
                      onChange={(e) => setDescInput(e.target.value)}
                      onBlur={() => handleSaveSessionMeta()}
                      placeholder="Опис / цілі тренування (необов'язково)..."
                      rows={2}
                      className="w-full px-3 py-2 bg-surface-card border border-outline rounded-xl text-xs text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition resize-none"
                    />
                  </div>
                )}

                {exercises.length === 0 && (
                  <div className="border border-dashed border-outline-strong rounded-2xl p-8 text-center space-y-2">
                    <div className="h-12 w-12 rounded-full border border-outline bg-surface-elevated flex items-center justify-center mx-auto">
                      <Dumbbell className="h-5 w-5 text-on-surface-muted" strokeWidth={1.5} />
                    </div>
                    <p className="text-on-surface-subtle text-sm">Вправ ще немає</p>
                  </div>
                )}

                {exercises.map((se) => (
                  <SessionExerciseBlock
                    key={se.id}
                    canEditPlan={canEditPlan}
                    canAddExtraSet={canAddExtraSet}
                    showPlanControls={canEditPlan}
                    se={se}
                    sessionId={session.id}
                    sessionStatus={session.status}
                    onSetUpdated={(updatedSet) => handleSetUpdated(se.id, updatedSet)}
                    onSetDeleted={(setId) => handleSetDeleted(se.id, setId)}
                    onAddSets={(count, source) => handleAddSets(se, count, source)}
                    onRemove={() => handleRemoveExercise(se.id)}
                    onSwap={canEditPlan ? () => setSwappingSe(se) : undefined}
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
                    type="button"
                    onClick={() => setIsExerciseSelectorOpen(true)}
                    className="w-full py-3 rounded-xl text-sm font-semibold text-on-surface border border-dashed border-outline-strong bg-surface-card hover:border-primary/50 hover:text-primary transition flex items-center justify-center gap-1.5"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2} />
                    <span>Додати вправу</span>
                  </button>
                )}
              </>
            )}

            <div className="h-6" />
          </div>
        )}
      </FullscreenModal>

      {/* Меню дій ⋯ */}
      {session && (
        <PopupModal
          isOpen={isMenuOpen}
          onClose={() => {
            setIsMenuOpen(false);
            setConfirmDelete(false);
          }}
          title="Дії з тренуванням"
          zIndex={zIndex + 45}
        >
          <div className="space-y-2">
            {canEditPlan && !isDone && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  setIsTemplateSelectorOpen(true);
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <ClipboardList className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
                <span>Заповнити з шаблону</span>
              </button>
            )}

            {canEditPlan && isPlanned && dateKind !== 'today' && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  handleMoveToToday();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <Calendar className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
                <span>Перенести на сьогодні</span>
              </button>
            )}

            {canEditPlan && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  setIsDatePickerOpen(true);
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <Calendar className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
                <span>Змінити дату</span>
              </button>
            )}

            {isViewingAsTrainer && isPlanned && canStartNow && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  handleStart();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <Play className="h-4 w-4 text-warning flex-shrink-0" strokeWidth={1.75} />
                <span>Почати за учня</span>
              </button>
            )}

            {isViewingAsTrainer && isPlanned && isPastPlanned && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  openLogPastModal();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <PenLine className="h-4 w-4 text-success flex-shrink-0" strokeWidth={1.75} />
                <span>Записати як виконане</span>
              </button>
            )}

            {(isActive || (isDone && completedSets < totalSets)) && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  handleCompleteAll();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <Check className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={2} />
                <span>Позначити всі підходи виконаними</span>
              </button>
            )}

            {isViewingAsTrainer && isActive && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  handleFinish();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <Check className="h-4 w-4 text-success flex-shrink-0" strokeWidth={2} />
                <span>Завершити за учня</span>
              </button>
            )}

            {canResumeNow && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  handleResume();
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
              >
                <Undo2 className="h-4 w-4 text-warning flex-shrink-0" strokeWidth={1.75} />
                <span>Повернути в активні</span>
              </button>
            )}

            {isViewingAsTrainer && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  handleNotifyStudent();
                }}
                disabled={notifyingStudent}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition disabled:opacity-50"
              >
                <Send className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
                <span>
                  {notifyingStudent
                    ? 'Надсилання...'
                    : studentNotified
                    ? 'Надіслано учню'
                    : 'Надіслати учню в Telegram'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                openDuplicateModal();
              }}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
            >
              <Copy className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
              <span>{isDone ? 'Запланувати на основі цієї' : 'Копіювати на іншу дату'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveAsTemplate}
              disabled={savingTemplate}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition disabled:opacity-50"
            >
              <Save className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
              <span>
                {savingTemplate
                  ? 'Збереження...'
                  : templateSaved
                  ? 'Збережено в Галерею'
                  : 'Зберегти як шаблон у Галерею'}
              </span>
            </button>

            {canEditPlan && (
              <>
                <div className="h-px bg-outline my-1" />
                <button
                  type="button"
                  onClick={handleDelete}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-left border transition ${
                    confirmDelete
                      ? 'bg-danger/20 border-danger/55 text-danger'
                      : 'bg-danger/8 border-danger/30 text-danger hover:bg-danger/15'
                  }`}
                >
                  {confirmDelete ? (
                    <AlertTriangle className="h-4 w-4 flex-shrink-0" strokeWidth={1.75} />
                  ) : (
                    <Trash2 className="h-4 w-4 flex-shrink-0" strokeWidth={1.5} />
                  )}
                  <span>
                    {confirmDelete ? 'Підтвердити видалення' : 'Видалити тренування'}
                  </span>
                </button>
              </>
            )}
          </div>
        </PopupModal>
      )}

      {/* Модал «Записати минуле тренування» */}
      <PopupModal
        isOpen={isLogPastOpen}
        onClose={() => setIsLogPastOpen(false)}
        title="Записати минуле тренування"
        zIndex={zIndex + 80}
      >
        <div className="space-y-3">
          <p className="text-xs text-on-surface-muted">
            Тренування за {formattedSessionDate} буде збережене як виконане без запуску таймера.
          </p>

          <div>
            <label className="text-[11px] font-medium text-on-surface-subtle block mb-1.5">
              Тривалість, хв (необов&apos;язково)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="1440"
              value={pastDurationInput}
              onChange={(e) => setPastDurationInput(e.target.value)}
              placeholder="Напр., 50"
              className="w-full px-3.5 py-2.5 bg-surface border border-outline rounded-xl font-mono text-sm text-on-surface tabular-nums placeholder:text-on-surface-dim focus:outline-none focus:border-primary"
            />
          </div>

          {totalSets > 0 && (
            <label className="flex items-center gap-2.5 px-3 py-2.5 bg-surface border border-outline rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={pastMarkAllDone}
                onChange={(e) => setPastMarkAllDone(e.target.checked)}
                className="w-4 h-4 rounded accent-white"
              />
              <span className="text-xs text-on-surface">
                Позначити заплановані підходи виконаними ({totalSets})
              </span>
            </label>
          )}

          {isOwner && session?.trainer_id != null && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-medium text-on-surface-subtle">
                Самопочуття (1–5, необов&apos;язково)
              </p>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setPastFeedbackRating((prev) => (prev === n ? null : n))}
                    className={`py-2 rounded-xl border font-mono text-sm font-semibold tabular-nums transition ${
                      pastFeedbackRating === n
                        ? 'bg-primary border-primary text-on-primary'
                        : 'bg-surface border-outline text-on-surface-muted hover:text-on-surface hover:border-outline-strong'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <textarea
                value={pastFeedbackComment}
                onChange={(e) => setPastFeedbackComment(e.target.value)}
                placeholder="Коментар для тренера..."
                rows={2}
                className="w-full px-3 py-2 bg-surface border border-outline rounded-xl text-xs text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong resize-none"
              />
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => handleConfirmLogPast(false)}
              disabled={loggingPast}
              className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              {loggingPast ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  <span>Збереження...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" strokeWidth={2.25} />
                  <span>Зберегти як виконане</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleConfirmLogPast(true)}
              disabled={loggingPast}
              className="w-full py-2.5 rounded-xl bg-surface-elevated hover:border-outline-strong border border-outline text-on-surface font-medium text-xs transition disabled:opacity-50"
            >
              Ввести підходи вручну
            </button>
          </div>
        </div>
      </PopupModal>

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
        title={isDone ? 'Запланувати на основі цієї' : 'Копіювати на дату'}
        zIndex={zIndex + 75}
      >
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-medium text-on-surface-subtle mb-1.5">
              Дата
            </p>
            <button
              type="button"
              onClick={() => setIsDupDatePickerOpen(true)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-surface border border-outline rounded-xl text-sm text-on-surface hover:border-outline-strong transition"
            >
              <span>
                {dupDate.toLocaleDateString('uk-UA', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'long',
                })}
              </span>
              <Calendar className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
            </button>
          </div>

          <div>
            <p className="text-[11px] font-medium text-on-surface-subtle mb-1.5">
              Що скопіювати в план
            </p>
            <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setDupMode('plan')}
                className={`flex-1 py-2 rounded-lg text-xs transition ${
                  dupMode === 'plan'
                    ? 'bg-primary text-on-primary font-semibold'
                    : 'text-on-surface-subtle hover:text-on-surface'
                }`}
              >
                За планом
              </button>
              <button
                type="button"
                onClick={() => setDupMode('actual')}
                className={`flex-1 py-2 rounded-lg text-xs transition ${
                  dupMode === 'actual'
                    ? 'bg-primary text-on-primary font-semibold'
                    : 'text-on-surface-subtle hover:text-on-surface'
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
            className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            {duplicating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                <span>Копіювання...</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4" strokeWidth={2.25} />
                <span>Створити копію</span>
              </>
            )}
          </button>
        </div>
      </PopupModal>

      <PopupModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        title="Завершити тренування"
        zIndex={zIndex + 80}
      >
        <div className="space-y-3">
          <p className="text-xs text-on-surface-muted">
            За бажанням оцініть самопочуття та залиште короткий коментар (видно тренеру).
          </p>
          <div>
            <p className="text-[11px] font-medium text-on-surface-subtle mb-1.5">
              Самопочуття (1–5)
            </p>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setFeedbackRating((prev) => (prev === n ? null : n))}
                  className={`py-2.5 rounded-xl border font-mono text-sm font-semibold tabular-nums transition ${
                    feedbackRating === n
                      ? 'bg-primary border-primary text-on-primary'
                      : 'bg-surface border-outline text-on-surface-muted hover:text-on-surface hover:border-outline-strong'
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
            className="w-full px-3 py-2.5 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong resize-none"
          />
          <button
            type="button"
            onClick={handleConfirmFinishWithFeedback}
            disabled={finishingWithFeedback}
            className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            {finishingWithFeedback ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                <span>Завершення...</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4" strokeWidth={2.25} />
                <span>Завершити тренування</span>
              </>
            )}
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

      <ExerciseSelectorModal
        isOpen={!!swappingSe}
        onClose={() => setSwappingSe(null)}
        onAddExercises={async () => {}}
        singleSelect
        onSelectSingle={handleSwapExercise}
        initialMuscleFilter={swapInitialMuscle}
        title="Замінити вправу"
        zIndex={zIndex + 85}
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
          canEditPlan={canEditPlan}
          canAddExtraSet={canAddExtraSet}
          onSetUpdated={(seId, updatedSet) => handleSetUpdated(seId, updatedSet)}
          onAddSets={(se, count, source) => handleAddSets(se, count, source)}
          onSwapExercise={canEditPlan ? (se) => setSwappingSe(se) : undefined}
          onRequestFinish={handleFinish}
          zIndex={zIndex + 70}
        />
      )}
    </>
  );
};
