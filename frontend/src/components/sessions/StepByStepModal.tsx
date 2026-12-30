import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Info,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import { api } from '../../api';
import { haptic, useTelegramBackButton } from '../../hooks/useTelegram';
import { Exercise, LastSetInfo, SessionExercise, SessionExerciseSet, TrainingSession } from '../../types';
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
import { ExerciseInfoModal } from '../modals/ExerciseInfoModal';

const fmt2 = (n: number) => String(Math.max(0, n)).padStart(2, '0');
const fmtTimer = (s: number) =>
  s >= 3600
    ? `${Math.floor(s / 3600)}:${fmt2(Math.floor((s % 3600) / 60))}:${fmt2(s % 60)}`
    : `${fmt2(Math.floor(s / 60))}:${fmt2(s % 60)}`;

const fmtVal = formatNum;

const playRestDoneBeep = () => {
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

interface SetDraft {
  reps: string;
  weight: string;
  dur: string;
  rpe: string;
}

function getInitialStepReps(set: SessionExerciseSet, isPlanned: boolean): string {
  if (isPlanned) return formatRepsRange(set.planned_reps, set.planned_reps_max);
  if (set.actual_reps != null) return fmtVal(set.actual_reps);
  if (set.planned_reps_max != null) return '';
  return fmtVal(set.planned_reps);
}

interface StepSetRowProps {
  set: SessionExerciseSet;
  workIndex: number;
  isCurrent: boolean;
  cols: SetColumns;
  lastSetRef?: LastSetInfo;
  sessionId: number;
  seId: number;
  sessionStatus: string;
  onDraftChange: (setId: number, draft: SetDraft) => void;
  onUpdated: (updatedSet: SessionExerciseSet) => void;
}

const StepSetRow: React.FC<StepSetRowProps> = ({
  set,
  workIndex,
  isCurrent,
  cols,
  lastSetRef,
  sessionId,
  seId,
  sessionStatus,
  onDraftChange,
  onUpdated,
}) => {
  const isPlanned = sessionStatus === 'PLANNED';
  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-14 flex-shrink-0' : 'flex-1 min-w-0';

  const initReps = getInitialStepReps(set, isPlanned);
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

  // Таймер підходу: зворотний відлік (якщо задано цільовий час > 0), інакше секундомір угору
  const [swRunning, setSwRunning] = useState(false);
  const swModeRef = useRef<'down' | 'up'>('up');
  const swEndMsRef = useRef<number | null>(null);
  const swStartMsRef = useRef<number | null>(null);
  const swBaseSecRef = useRef<number>(0);
  const swInitialTargetRef = useRef<number>(0);
  const swPausedRemainingRef = useRef<number | null>(null);
  const buildPayloadRef = useRef<typeof buildPayload | null>(null);

  useEffect(() => {
    const nextReps = getInitialStepReps(set, isPlanned);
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
          playRestDoneBeep();
          haptic.success();
          if (!set.completed && !isPlanned && buildPayloadRef.current) {
            void api
              .updateSessionSet(
                sessionId,
                seId,
                set.id,
                buildPayloadRef.current({ overrideDur: completedStr })
              )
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
  }, [swRunning, set.id, set.completed, isPlanned, sessionId, seId, reps, weight, rpe, onDraftChange, onUpdated]);

  const updateReps = (v: string) => {
    setReps(v);
    onDraftChange(set.id, { reps: v, weight, dur, rpe });
  };
  const updateWeight = (v: string) => {
    setWeight(v);
    onDraftChange(set.id, { reps, weight: v, dur, rpe });
  };
  const updateDur = (v: string) => {
    swPausedRemainingRef.current = null;
    swInitialTargetRef.current = 0;
    setDur(v);
    onDraftChange(set.id, { reps, weight, dur: v, rpe });
  };
  const updateRpe = (v: string) => {
    setRpe(v);
    onDraftChange(set.id, { reps, weight, dur, rpe: v });
  };

  const buildPayload = (opts?: {
    forComplete?: boolean;
    overrideReps?: string;
    overrideDur?: string;
    overrideRpe?: string;
  }) => {
    const rVal = opts?.overrideReps ?? reps;
    const dVal = opts?.overrideDur ?? dur;
    const rpeVal = opts?.overrideRpe ?? rpe;
    if (isPlanned) {
      const parsedReps = parseRepsRange(rVal);
      const parsedWeight = weight !== '' ? parseFloat(weight) : null;
      const parsedDur = dVal !== '' ? parseInt(dVal, 10) : null;
      return {
        planned_reps: parsedReps.min,
        planned_reps_max: parsedReps.max,
        planned_weight: parsedWeight != null && Number.isFinite(parsedWeight) ? parsedWeight : null,
        planned_duration_sec: parsedDur != null && Number.isFinite(parsedDur) ? parsedDur : null,
        planned_rpe: parseRpe(rpeVal),
      };
    }

    const parsedReps = rVal !== '' ? parseInt(rVal, 10) : null;
    const parsedWeight = weight !== '' ? parseFloat(weight) : null;
    const parsedDur = dVal !== '' ? parseInt(dVal, 10) : null;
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

  const toggleStopwatch = async () => {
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
      if (!set.completed && !isPlanned) {
        try {
          const updated = await api.updateSessionSet(
            sessionId,
            seId,
            set.id,
            buildPayload({ overrideDur: finalDur })
          );
          onUpdated(updated);
        } catch (e) {
          console.error(e);
        }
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
      const updated = await api.updateSessionSet(sessionId, seId, set.id, {
        ...buildPayload({ forComplete: true, overrideDur }),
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
    if (set.completed && !isPlanned) return;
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

  const isWarmup = set.is_warmup;
  const isCompleted = set.completed;
  const inputDisabled = isCompleted && !isPlanned;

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

  return (
    <div
      className={`flex items-center gap-2 px-3 py-2.5 rounded-2xl border transition-colors ${
        isCurrent && !isCompleted
          ? 'border-primary/70 bg-surface-elevated'
          : isCompleted
          ? 'border-success/30 bg-surface-elevated/50'
          : set.is_extra
          ? 'border-outline-strong bg-surface-card'
          : 'border-outline bg-surface-card'
      }`}
    >
      <div className="w-6 flex items-center justify-center flex-shrink-0">
        {isWarmup ? (
          <span className="w-6 h-6 rounded-lg bg-surface-elevated text-on-surface-muted border border-outline-strong flex items-center justify-center font-mono text-xs font-semibold">
            Р
          </span>
        ) : (
          <span
            className={`text-sm font-semibold font-mono tabular-nums ${
              isCurrent && !isCompleted
                ? 'text-primary'
                : isCompleted
                ? 'text-success'
                : 'text-on-surface-subtle'
            }`}
          >
            {workIndex}
          </span>
        )}
      </div>

      {cols.reps && (
        <input
          type={isPlanned ? 'text' : 'number'}
          inputMode={isPlanned ? 'text' : 'numeric'}
          min={isPlanned ? undefined : '0'}
          placeholder={repsPlaceholder}
          value={reps}
          onChange={(e) => updateReps(e.target.value)}
          onBlur={handleRepsBlur}
          disabled={inputDisabled}
          className={`flex-1 min-w-0 text-center font-mono text-base font-semibold tabular-nums py-2 rounded-xl bg-surface border border-outline text-on-surface ${repsPlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition`}
        />
      )}

      {cols.reps && cols.weight && (
        <span className="text-on-surface-dim text-xs flex-shrink-0 font-semibold select-none">×</span>
      )}

      {cols.weight && (
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="0.5"
          placeholder={weightPlaceholder}
          value={weight}
          onChange={(e) => updateWeight(e.target.value)}
          onBlur={() => handleBlurSave()}
          disabled={inputDisabled}
          className={`flex-1 min-w-0 text-center font-mono text-base font-semibold tabular-nums py-2 rounded-xl bg-surface border border-outline text-on-surface ${weightPlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition`}
        />
      )}

      {cols.duration && (
        <div className={`${!isCompleted && !isPlanned ? 'flex items-center gap-1' : ''} ${compactExtraClass}`}>
          <input
            type="number"
            inputMode="numeric"
            min="0"
            placeholder={durPlaceholder}
            value={dur}
            onChange={(e) => updateDur(e.target.value)}
            onBlur={() => handleBlurSave()}
            disabled={inputDisabled}
            className={`w-full min-w-0 text-center font-mono text-base font-semibold tabular-nums py-2 rounded-xl bg-surface border text-on-surface ${durPlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition ${
              swRunning ? 'border-warning/60' : 'border-outline'
            }`}
          />
          {!isCompleted && !isPlanned && (
            <button
              type="button"
              onClick={toggleStopwatch}
              title={swRunning ? 'Зупинити секундомір' : 'Запустити секундомір'}
              aria-label={swRunning ? 'Зупинити секундомір' : 'Запустити секундомір'}
              className={`w-9 h-10 flex-shrink-0 rounded-xl flex items-center justify-center border transition ${
                swRunning
                  ? 'bg-warning/15 border-warning/50 text-warning animate-pulse'
                  : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-primary hover:border-outline-strong'
              }`}
            >
              {swRunning ? (
                <Pause className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} />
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
          onChange={(e) => updateRpe(e.target.value)}
          onBlur={handleRpeBlur}
          disabled={inputDisabled}
          className={`${compactExtraClass} text-center font-mono text-base font-semibold tabular-nums py-2 rounded-xl bg-surface border border-outline text-on-surface ${rpePlaceholderClass} focus:outline-none focus:border-primary disabled:opacity-45 transition`}
        />
      )}

      <button
        type="button"
        onClick={handleComplete}
        disabled={saving || isPlanned}
        aria-label={isCompleted ? 'Зняти відмітку виконання' : 'Позначити підхід виконаним'}
        className={`w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center transition ${
          isCompleted
            ? 'bg-primary text-on-primary'
            : isCurrent
            ? 'border border-primary/50 bg-surface-elevated text-primary hover:bg-primary hover:text-on-primary'
            : 'border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong'
        }`}
      >
        {saving ? (
          <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : (
          <Check className="h-4 w-4" strokeWidth={2.25} />
        )}
      </button>
    </div>
  );
};

interface RestTimerProps {
  running: boolean;
  seconds: number;
  onAdd: (delta: number) => void;
  onToggle: () => void;
}

const RestTimer: React.FC<RestTimerProps> = ({ running, seconds, onAdd, onToggle }) => {
  const urgent = running && seconds > 0 && seconds <= 10;
  const expired = seconds === 0 && !running;

  const dragStartXRef = useRef<number | null>(null);
  const lastStepRef = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartXRef.current = e.clientX;
    lastStepRef.current = 0;
    isDraggingRef.current = false;
    setDragging(false);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStartXRef.current === null) return;
    const dx = e.clientX - dragStartXRef.current;
    if (!isDraggingRef.current && Math.abs(dx) >= 8) {
      isDraggingRef.current = true;
      setDragging(true);
    }
    if (!isDraggingRef.current) return;
    const step = Math.trunc(dx / 16);
    const deltaSteps = step - lastStepRef.current;
    if (deltaSteps !== 0) {
      lastStepRef.current = step;
      onAdd(deltaSteps * 10);
      haptic.selection();
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLButtonElement>, allowToggle: boolean) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    const wasDragging = isDraggingRef.current;
    dragStartXRef.current = null;
    lastStepRef.current = 0;
    isDraggingRef.current = false;
    setDragging(false);
    if (allowToggle && !wasDragging) {
      onToggle();
    }
  };

  return (
    <div className="flex items-center justify-center gap-2 w-full">
      <button
        type="button"
        onClick={() => {
          onAdd(-30);
          haptic.selection();
        }}
        disabled={seconds <= 0}
        className="h-10 px-3 font-mono text-xs font-semibold tabular-nums text-on-surface-muted hover:text-primary bg-surface-elevated border border-outline hover:border-outline-strong rounded-xl transition disabled:opacity-35"
      >
        −0:30
      </button>

      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, true)}
        onPointerCancel={(e) => finishPointer(e, false)}
        title="Натисніть для старту/паузи або потягніть ліворуч/праворуч (±10с)"
        className={`h-10 min-w-[136px] px-3.5 rounded-xl font-mono font-semibold text-sm tabular-nums transition touch-none select-none flex items-center justify-center gap-1.5 border cursor-ew-resize ${
          dragging
            ? 'bg-surface-elevated text-primary border-primary scale-105'
            : running
            ? urgent
              ? 'bg-danger/12 text-danger border-danger/50'
              : 'bg-warning/12 text-warning border-warning/45'
            : expired
            ? 'bg-surface-card text-on-surface-dim border-outline'
            : 'bg-surface-card text-on-surface border-outline-strong hover:border-primary/50'
        }`}
      >
        <ChevronLeft className="h-3.5 w-3.5 opacity-45 flex-shrink-0" strokeWidth={1.75} />
        <Timer
          className={`h-3.5 w-3.5 flex-shrink-0 ${running && !dragging ? 'animate-pulse' : ''}`}
          strokeWidth={1.75}
        />
        <span className={urgent && !dragging ? 'animate-pulse' : ''}>{fmtTimer(seconds)}</span>
        <ChevronRight className="h-3.5 w-3.5 opacity-45 flex-shrink-0" strokeWidth={1.75} />
      </button>

      <button
        type="button"
        onClick={() => {
          onAdd(30);
          haptic.selection();
        }}
        className="h-10 px-3 font-mono text-xs font-semibold tabular-nums text-on-surface-muted hover:text-primary bg-surface-elevated border border-outline hover:border-outline-strong rounded-xl transition"
      >
        +0:30
      </button>
    </div>
  );
};

interface ExerciseInfoSectionProps {
  exercise?: Exercise | null;
  note?: string | null;
  lastSets?: LastSetInfo[];
  onOpenInfo: () => void;
  onApplyLastSets?: () => void;
  missingCount?: number;
  applyingLastSets?: boolean;
}

const ExerciseInfoSection: React.FC<ExerciseInfoSectionProps> = ({
  exercise,
  note,
  lastSets,
  onOpenInfo,
  onApplyLastSets,
  missingCount = 0,
  applyingLastSets,
}) => {
  const images = (exercise?.media || []).filter((m) => m.media_type === 'image');
  const firstImg = images[0];
  const lastSummary = formatLastSetsSummary(lastSets);

  return (
    <div className="px-4 pt-3 space-y-2">
      <div
        onClick={onOpenInfo}
        className="rounded-2xl overflow-hidden bg-surface-card border border-outline hover:border-outline-strong transition cursor-pointer"
      >
        {firstImg ? (
          <div className="relative">
            <img src={firstImg.url} alt={exercise?.name} className="w-full h-36 object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-surface/95 via-surface/30 to-transparent" />
            <div className="absolute top-2 right-2 bg-surface-card/85 backdrop-blur-sm px-2 py-0.5 rounded-lg border border-outline-strong inline-flex items-center gap-1">
              <Info className="h-3 w-3 text-on-surface-muted" strokeWidth={1.75} />
              <span className="text-[10px] text-on-surface font-medium">Техніка</span>
            </div>
            <div className="absolute bottom-0 left-0 right-0 px-3.5 py-2.5">
              <h2 className="text-base font-semibold text-on-surface leading-snug">{exercise?.name}</h2>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 px-3.5 py-3">
            <div className="w-11 h-11 rounded-lg border border-outline bg-surface-elevated flex items-center justify-center flex-shrink-0">
              <Dumbbell className="h-5 w-5 text-on-surface-muted" strokeWidth={1.5} />
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-base font-semibold text-on-surface truncate">{exercise?.name}</h2>
              {exercise?.description && (
                <p className="text-[11px] text-on-surface-muted truncate mt-0.5">{exercise.description}</p>
              )}
            </div>
            <ChevronRight className="h-4 w-4 text-on-surface-dim flex-shrink-0" strokeWidth={1.5} />
          </div>
        )}
      </div>

      {lastSummary && (
        <div className="px-3 py-2 bg-surface-elevated border border-outline rounded-xl flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <RotateCcw className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0" strokeWidth={1.75} />
            <p className="font-mono text-xs text-on-surface-muted tabular-nums truncate">
              Минулого разу: {lastSummary}
            </p>
          </div>
          {onApplyLastSets && (
            <button
              type="button"
              disabled={applyingLastSets}
              onClick={(e) => {
                e.stopPropagation();
                onApplyLastSets();
              }}
              className="flex-shrink-0 px-2.5 py-1 rounded-lg bg-surface-card hover:border-primary/50 border border-outline-strong text-[11px] font-medium text-on-surface transition disabled:opacity-50 inline-flex items-center gap-1"
            >
              {applyingLastSets ? (
                <span>...</span>
              ) : (
                <>
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  <span>{missingCount > 0 ? `Підставити (+${missingCount})` : 'Підставити'}</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {exercise?.personal_note && (
        <div className="px-3 py-2 bg-surface-card border border-outline rounded-xl">
          <p className="text-xs text-on-surface-muted leading-relaxed">{exercise.personal_note}</p>
        </div>
      )}

      {note && (
        <div className="px-3 py-2 bg-surface-elevated/70 border border-outline rounded-xl flex items-start gap-2">
          <MessageSquare className="h-3.5 w-3.5 text-on-surface-subtle flex-shrink-0 mt-0.5" strokeWidth={1.5} />
          <p className="text-xs text-on-surface leading-relaxed">{note}</p>
        </div>
      )}
    </div>
  );
};

interface StepByStepModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: TrainingSession;
  myUserId?: number | null;
  canEditPlan?: boolean;
  canAddExtraSet?: boolean;
  onSetUpdated: (seId: number, updatedSet: SessionExerciseSet) => void;
  onAddSets?: (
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
  ) => Promise<void>;
  onSwapExercise?: (se: SessionExercise) => void;
  onRequestFinish?: () => void;
  zIndex?: number;
}

export const StepByStepModal: React.FC<StepByStepModalProps> = ({
  isOpen,
  onClose,
  session,
  myUserId,
  canEditPlan = false,
  canAddExtraSet = false,
  onSetUpdated,
  onAddSets,
  onSwapExercise,
  onRequestFinish,
  zIndex = 200,
}) => {
  useTelegramBackButton(isOpen, onClose);
  const exercises: SessionExercise[] = session?.exercises || [];

  const [currentExIdx, setCurrentExIdx] = useState(0);
  const [currentSetId, setCurrentSetId] = useState<number | null>(null);
  const [autoAdvanceMsg, setAutoAdvanceMsg] = useState(false);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [applyingLastSets, setApplyingLastSets] = useState(false);
  const [addingSet, setAddingSet] = useState(false);

  const restDefault = session?.rest_duration_seconds ?? 90;
  const [restSeconds, setRestSeconds] = useState(restDefault);
  const [restRunning, setRestRunning] = useState(false);
  const restEndTimeRef = useRef<number | null>(null);
  const restTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const draftsRef = useRef<Record<number, SetDraft>>({});

  const touchStartX = useRef<number | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDraftChange = useCallback((setId: number, draft: SetDraft) => {
    draftsRef.current[setId] = draft;
  }, []);

  const syncRestTimer = useCallback(() => {
    if (!restEndTimeRef.current) return;
    const remaining = Math.ceil((restEndTimeRef.current - Date.now()) / 1000);
    if (remaining <= 0) {
      restEndTimeRef.current = null;
      setRestSeconds(0);
      setRestRunning(false);
      haptic.warning();
      playRestDoneBeep();
    } else {
      setRestSeconds(remaining);
    }
  }, []);

  const startRestTimer = useCallback((seconds: number) => {
    const safeSec = Math.max(1, seconds);
    restEndTimeRef.current = Date.now() + safeSec * 1000;
    setRestSeconds(safeSec);
    setRestRunning(true);
  }, []);

  const addRestTime = useCallback(
    (delta: number) => {
      if (restRunning && restEndTimeRef.current) {
        const nextEnd = restEndTimeRef.current + delta * 1000;
        const remaining = Math.ceil((nextEnd - Date.now()) / 1000);
        if (remaining <= 0) {
          restEndTimeRef.current = null;
          setRestSeconds(0);
          setRestRunning(false);
        } else {
          restEndTimeRef.current = nextEnd;
          setRestSeconds(remaining);
        }
      } else {
        setRestSeconds((s) => Math.max(0, s + delta));
      }
    },
    [restRunning]
  );

  const toggleRestTimer = useCallback(() => {
    if (restRunning) {
      syncRestTimer();
      if (restEndTimeRef.current) {
        const remaining = Math.max(0, Math.ceil((restEndTimeRef.current - Date.now()) / 1000));
        setRestSeconds(remaining);
      }
      restEndTimeRef.current = null;
      setRestRunning(false);
    } else {
      startRestTimer(restSeconds > 0 ? restSeconds : restDefault);
    }
  }, [restRunning, restSeconds, restDefault, startRestTimer, syncRestTimer]);

  useEffect(() => {
    if (restTimerRef.current) clearInterval(restTimerRef.current);
    if (!restRunning) return;
    restTimerRef.current = setInterval(syncRestTimer, 250);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncRestTimer();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (restTimerRef.current) clearInterval(restTimerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [restRunning, syncRestTimer]);

  useEffect(() => {
    if (!isOpen) return;
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    draftsRef.current = {};
    restEndTimeRef.current = null;
    setAutoAdvanceMsg(false);
    setRestRunning(false);
    setRestSeconds(session?.rest_duration_seconds ?? 90);

    const firstIncompleteExIdx = exercises.findIndex(
      (ex) => ex.sets.length === 0 || !ex.sets.every((s) => s.completed)
    );
    const exIdx = firstIncompleteExIdx === -1 ? 0 : firstIncompleteExIdx;
    setCurrentExIdx(exIdx);

    const firstSet = exercises[exIdx]?.sets?.find((s) => !s.completed);
    setCurrentSetId(firstSet?.id ?? exercises[exIdx]?.sets?.[0]?.id ?? null);
  }, [isOpen]);

  useEffect(() => {
    if (!topBarRef.current) return;
    const itemW = 50;
    const containerW = topBarRef.current.clientWidth;
    topBarRef.current.scrollTo({
      left: Math.max(0, currentExIdx * itemW - containerW / 2 + itemW / 2),
      behavior: 'smooth',
    });
  }, [currentExIdx]);

  const currentEx = exercises[currentExIdx];

  const findNextIncompleteSet = useCallback(
    (fromSetId: number | null, fromExIdx: number): { setId: number; exIdx: number } | null => {
      for (let ei = fromExIdx; ei < exercises.length; ei++) {
        const ex = exercises[ei];
        const startSI =
          ei === fromExIdx && fromSetId !== null
            ? ex.sets.findIndex((s) => s.id === fromSetId) + 1
            : 0;
        for (let si = startSI; si < ex.sets.length; si++) {
          if (!ex.sets[si].completed) {
            return { setId: ex.sets[si].id, exIdx: ei };
          }
        }
      }
      return null;
    },
    [exercises]
  );

  const goToExercise = useCallback(
    (idx: number) => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
      setAutoAdvanceMsg(false);
      const clamped = Math.max(0, Math.min(idx, exercises.length - 1));
      setCurrentExIdx(clamped);
      const ex = exercises[clamped];
      const firstIncomplete = ex?.sets?.find((s) => !s.completed);
      setCurrentSetId(firstIncomplete?.id ?? ex?.sets?.[0]?.id ?? null);
      haptic.selection();
    },
    [exercises]
  );

  const triggerAutoAdvance = useCallback(
    (nextExIdx: number) => {
      setAutoAdvanceMsg(true);
      advanceTimerRef.current = setTimeout(() => {
        goToExercise(nextExIdx);
        setAutoAdvanceMsg(false);
      }, 1100);
    },
    [goToExercise]
  );

  const handleBottomComplete = async () => {
    if (!currentSetId || !currentEx) return;
    const set = currentEx.sets.find((s) => s.id === currentSetId);
    if (!set || set.completed) return;

    const draft = draftsRef.current[set.id];
    const parsedReps =
      draft && draft.reps !== ''
        ? parseInt(draft.reps, 10)
        : set.actual_reps ?? set.planned_reps ?? undefined;
    const parsedWeight =
      draft && draft.weight !== ''
        ? parseFloat(draft.weight)
        : set.actual_weight != null
        ? parseFloat(String(set.actual_weight))
        : set.planned_weight != null
        ? parseFloat(String(set.planned_weight))
        : undefined;
    const parsedDur =
      draft && draft.dur !== ''
        ? parseInt(draft.dur, 10)
        : set.actual_duration_sec ?? set.planned_duration_sec ?? undefined;
    const parsedRpe =
      draft && draft.rpe !== ''
        ? parseRpe(draft.rpe) ?? undefined
        : set.actual_rpe != null
        ? parseFloat(String(set.actual_rpe))
        : set.planned_rpe != null
        ? parseFloat(String(set.planned_rpe))
        : undefined;

    const payload = {
      actual_reps: parsedReps,
      actual_weight: parsedWeight,
      actual_duration_sec: parsedDur,
      actual_rpe: parsedRpe,
      completed: true,
    };

    try {
      const updated = await api.updateSessionSet(session.id, currentEx.id, set.id, payload);
      haptic.success();
      onSetUpdated(currentEx.id, updated);

      startRestTimer(restDefault);

      const allWillBeDone = currentEx.sets.every((s) => (s.id === set.id ? true : s.completed));
      if (allWillBeDone) {
        const nextExIdx = exercises.findIndex(
          (ex, i) => i > currentExIdx && ex.sets.some((s) => !s.completed)
        );
        if (nextExIdx !== -1) triggerAutoAdvance(nextExIdx);
      } else {
        const next = findNextIncompleteSet(set.id, currentExIdx);
        if (next) setCurrentSetId(next.setId);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const existingWorkingSets = currentEx ? currentEx.sets.filter((s) => !s.is_warmup) : [];
  const missingLastSets =
    canEditPlan && currentEx?.last_sets && currentEx.last_sets.length > existingWorkingSets.length
      ? currentEx.last_sets.slice(existingWorkingSets.length)
      : [];

  const handleApplyLastSets = useCallback(async () => {
    if (!currentEx || !currentEx.last_sets?.length || applyingLastSets) return;
    const workSets = currentEx.sets.filter((s) => !s.is_warmup);
    const targetSets = workSets.filter((s) => !s.completed);
    const missing =
      canEditPlan && onAddSets && currentEx.last_sets.length > workSets.length
        ? currentEx.last_sets.slice(workSets.length)
        : [];
    if (targetSets.length === 0 && missing.length === 0) return;
    setApplyingLastSets(true);
    try {
      for (const s of targetSets) {
        const workIdx = workSets.indexOf(s);
        const ref = currentEx.last_sets[Math.min(workIdx, currentEx.last_sets.length - 1)];
        const patch: Record<string, number> = {};
        if (s.actual_weight == null && s.planned_weight == null && ref.weight != null) {
          patch.actual_weight = ref.weight;
        }
        if (
          s.actual_reps == null &&
          (s.planned_reps == null || s.planned_reps_max != null) &&
          ref.reps != null
        ) {
          patch.actual_reps = ref.reps;
        }
        if (
          s.actual_duration_sec == null &&
          s.planned_duration_sec == null &&
          ref.duration_sec != null
        ) {
          patch.actual_duration_sec = ref.duration_sec;
        }
        if (Object.keys(patch).length > 0) {
          const updated = await api.updateSessionSet(session.id, currentEx.id, s.id, patch);
          onSetUpdated(currentEx.id, updated);
        }
      }
      if (canEditPlan && onAddSets && missing.length > 0) {
        for (const ref of missing) {
          await onAddSets(currentEx, 1, {
            reps: ref.reps ?? undefined,
            weight: ref.weight ?? undefined,
            dur: ref.duration_sec ?? undefined,
            rpe: ref.rpe ?? undefined,
            isWarmup: false,
            fillActual: true,
          });
        }
      }
      haptic.selection();
    } catch (e) {
      console.error(e);
    } finally {
      setApplyingLastSets(false);
    }
  }, [currentEx, applyingLastSets, session.id, onSetUpdated, canEditPlan, onAddSets]);

  const handleQuickAddSet = async () => {
    if (!currentEx || !onAddSets || addingSet) return;
    setAddingSet(true);
    try {
      await onAddSets(currentEx, 1, { isWarmup: false, fillActual: false });
      haptic.selection();
    } finally {
      setAddingSet(false);
    }
  };

  const handleBottomSkip = () => {
    if (!currentEx) return;
    const next = findNextIncompleteSet(currentSetId, currentExIdx);
    if (next) {
      if (next.exIdx !== currentExIdx) {
        goToExercise(next.exIdx);
      } else {
        setCurrentSetId(next.setId);
      }
    }
  };

  const handleRowSetUpdated = useCallback(
    (updatedSet: SessionExerciseSet) => {
      if (!currentEx) return;
      const prevSet = currentEx.sets.find((s) => s.id === updatedSet.id);
      const justCompleted = !prevSet?.completed && updatedSet.completed;
      onSetUpdated(currentEx.id, updatedSet);

      if (!updatedSet.completed) {
        setCurrentSetId(updatedSet.id);
        return;
      }

      if (justCompleted) {
        startRestTimer(restDefault);
      }

      const allWillBeDone = currentEx.sets.every((s) =>
        s.id === updatedSet.id ? true : s.completed
      );
      if (allWillBeDone) {
        const nextExIdx = exercises.findIndex(
          (ex, i) => i > currentExIdx && ex.sets.some((s) => !s.completed)
        );
        if (nextExIdx !== -1) {
          triggerAutoAdvance(nextExIdx);
          return;
        }
      }

      if (currentSetId === updatedSet.id) {
        const next = findNextIncompleteSet(updatedSet.id, currentExIdx);
        if (next && next.exIdx === currentExIdx) {
          setCurrentSetId(next.setId);
        }
      }
    },
    [
      currentEx,
      exercises,
      currentExIdx,
      currentSetId,
      findNextIncompleteSet,
      triggerAutoAdvance,
      onSetUpdated,
      startRestTimer,
      restDefault,
    ]
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const delta = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 50) return;
    if (delta < 0 && currentExIdx < exercises.length - 1) {
      goToExercise(currentExIdx + 1);
    } else if (delta > 0 && currentExIdx > 0) {
      goToExercise(currentExIdx - 1);
    }
  };

  const getExStatus = (ex: SessionExercise): 'done' | 'partial' | 'empty' | 'pending' => {
    if (!ex.sets.length) return 'empty';
    if (ex.sets.every((s) => s.completed)) return 'done';
    if (ex.sets.some((s) => s.completed)) return 'partial';
    return 'pending';
  };

  const doneExCount = exercises.filter(
    (ex) => ex.sets.length > 0 && ex.sets.every((s) => s.completed)
  ).length;
  const totalAllSets = exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
  const completedAllSets = exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.completed).length,
    0
  );
  const totalProgressPct =
    totalAllSets > 0 ? Math.round((completedAllSets / totalAllSets) * 100) : 0;

  const completedSetsInCurrent = currentEx?.sets?.filter((s) => s.completed).length ?? 0;
  const totalSetsInCurrent = currentEx?.sets?.length ?? 0;
  const allDone = doneExCount === exercises.length && exercises.length > 0;
  const cols = detectSessionColumns(
    currentEx?.sets || [],
    currentEx?.last_sets,
    currentEx?.exercise?.tracking_type
  );
  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-14 flex-shrink-0' : 'flex-1 min-w-0';

  const canApplyLastSets =
    session.status === 'IN_PROGRESS' &&
    !!currentEx?.last_sets?.length &&
    (missingLastSets.length > 0 ||
      existingWorkingSets
        .filter((s) => !s.completed)
        .some((s) => {
          const workIdx = existingWorkingSets.indexOf(s);
          const ref = currentEx.last_sets![Math.min(workIdx, currentEx.last_sets!.length - 1)];
          return (
            (s.actual_weight == null && s.planned_weight == null && ref.weight != null) ||
            (s.actual_reps == null &&
              (s.planned_reps == null || s.planned_reps_max != null) &&
              ref.reps != null) ||
            (s.actual_duration_sec == null && s.planned_duration_sec == null && ref.duration_sec != null)
          );
        }));

  const summaryWorkSets = exercises
    .flatMap((ex) => ex.sets)
    .filter((s) => s.completed && !s.is_warmup);
  const summaryVolume = Math.round(
    summaryWorkSets.reduce((acc, s) => {
      const r = s.actual_reps ?? s.planned_reps ?? 0;
      const wRaw = s.actual_weight ?? s.planned_weight;
      const w = wRaw != null ? parseFloat(String(wRaw)) : 0;
      return acc + r * (Number.isFinite(w) ? w : 0);
    }, 0)
  );
  const summaryMinutes = session.started_at
    ? Math.max(
        1,
        Math.round(
          (Date.now() -
            new Date(
              session.started_at.endsWith('Z') ? session.started_at : session.started_at + 'Z'
            ).getTime()) /
            60000
        )
      )
    : null;

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 flex flex-col bg-surface text-on-surface max-w-md mx-auto tg-safe-top"
        style={{ zIndex }}
      >
        {/* Шапка */}
        <div className="flex-shrink-0 px-4 pt-3 pb-2.5 flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-[11px] text-on-surface-subtle tabular-nums">
              Вправа {Math.min(currentExIdx + 1, Math.max(1, exercises.length))}/{exercises.length} · {completedAllSets}/{totalAllSets} підх.
            </p>
            <p className="text-sm font-semibold text-on-surface truncate">{session?.title}</p>
          </div>
          {canEditPlan && onSwapExercise && currentEx && (
            <button
              type="button"
              onClick={() => onSwapExercise(currentEx)}
              className="h-9 w-9 flex items-center justify-center rounded-lg bg-surface-elevated border border-outline text-on-surface-muted hover:text-primary hover:border-outline-strong transition flex-shrink-0"
              title="Замінити поточну вправу"
              aria-label="Замінити вправу"
            >
              <ArrowLeftRight className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 flex items-center justify-center rounded-lg bg-surface-elevated border border-outline text-on-surface-muted hover:text-primary hover:border-outline-strong transition flex-shrink-0"
            aria-label="Закрити"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Тонка смуга загального прогресу */}
        <div className="flex-shrink-0 h-1 bg-ring-track w-full">
          <div
            className="h-full bg-primary transition-[width] duration-300"
            style={{ width: `${totalProgressPct}%` }}
          />
        </div>

        {/* Пілюлі вправ */}
        <div
          ref={topBarRef}
          className="flex-shrink-0 flex items-center gap-2 px-4 py-2.5 overflow-x-auto border-b border-outline scrollbar-none"
        >
          {exercises.map((ex, i) => {
            const status = getExStatus(ex);
            const isCurrent = i === currentExIdx;
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => goToExercise(i)}
                className={`flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center font-mono text-xs font-semibold tabular-nums transition-colors border ${
                  isCurrent
                    ? 'border-primary bg-primary text-on-primary scale-105'
                    : status === 'done'
                    ? 'border-success/50 bg-success/12 text-success'
                    : status === 'partial'
                    ? 'border-outline-strong bg-surface-elevated text-on-surface'
                    : 'border-outline bg-surface-card text-on-surface-subtle'
                }`}
              >
                {status === 'done' && !isCurrent ? (
                  <Check className="h-4 w-4" strokeWidth={2.25} />
                ) : (
                  i + 1
                )}
              </button>
            );
          })}
          <div className="flex-shrink-0 w-4" />
        </div>

        <div
          ref={contentRef}
          className="flex-1 overflow-y-auto"
          style={{ paddingBottom: 'var(--kb-inset, 0px)' }}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {currentEx ? (
            <>
              <ExerciseInfoSection
                exercise={currentEx.exercise}
                note={currentEx.note}
                lastSets={currentEx.last_sets}
                onOpenInfo={() => currentEx.exercise && setInfoExercise(currentEx.exercise)}
                onApplyLastSets={canApplyLastSets ? handleApplyLastSets : undefined}
                missingCount={missingLastSets.length}
                applyingLastSets={applyingLastSets}
              />

              <div className="px-4 pt-3 pb-2">
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-label-sm font-medium text-on-surface-subtle">
                    Підходи
                  </p>
                  <p className="font-mono text-xs text-on-surface-subtle tabular-nums">
                    <span className="text-success font-semibold">{completedSetsInCurrent}</span>/
                    {totalSetsInCurrent}
                  </p>
                </div>

                {/* Заголовки колонок */}
                {currentEx.sets.length > 0 && (
                  <div className="flex items-center gap-2 px-3 pb-1 text-[10px] text-on-surface-subtle font-medium">
                    <div className="w-6 text-center flex-shrink-0 font-mono">#</div>
                    {cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
                    {cols.reps && cols.weight && <div className="w-2.5 flex-shrink-0" />}
                    {cols.weight && <div className="flex-1 min-w-0 text-center">Вага</div>}
                    {cols.duration && (
                      <div className={`${compactExtraClass} text-center`}>Сек</div>
                    )}
                    {cols.rpe && (
                      <div className={`${compactExtraClass} text-center`}>RPE</div>
                    )}
                    <div className="w-10 flex-shrink-0" />
                  </div>
                )}

                <div className="space-y-2">
                  {(() => {
                    const workIndices = computeWorkIndices(currentEx.sets);
                    return currentEx.sets.map((set, i) => {
                      const lastSetRef =
                        !set.is_warmup &&
                        currentEx.last_sets &&
                        currentEx.last_sets.length > 0 &&
                        workIndices[i] > 0
                          ? currentEx.last_sets[Math.min(workIndices[i] - 1, currentEx.last_sets.length - 1)]
                          : undefined;
                      return (
                        <StepSetRow
                          key={set.id}
                          set={set}
                          workIndex={workIndices[i]}
                          isCurrent={set.id === currentSetId}
                          cols={cols}
                          lastSetRef={lastSetRef}
                          sessionId={session.id}
                          seId={currentEx.id}
                          sessionStatus={session.status}
                          onDraftChange={handleDraftChange}
                          onUpdated={handleRowSetUpdated}
                        />
                      );
                    });
                  })()}
                  {currentEx.sets.length === 0 && (
                    <p className="text-center text-on-surface-subtle py-8 text-sm">
                      Підходів для цієї вправи немає
                    </p>
                  )}

                  {onAddSets && (canEditPlan || canAddExtraSet) && (
                    <button
                      type="button"
                      disabled={addingSet}
                      onClick={handleQuickAddSet}
                      className="w-full py-2.5 rounded-xl border border-dashed border-outline-strong bg-surface-card text-on-surface-muted hover:text-primary hover:border-primary/50 text-xs font-semibold transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>
                        {addingSet
                          ? 'Додавання...'
                          : canEditPlan
                          ? 'Підхід'
                          : 'Додатковий підхід'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <p className="flex items-center justify-center gap-1 text-[10px] text-on-surface-dim pb-6 pt-2">
                <ChevronLeft className="h-3 w-3" strokeWidth={1.5} />
                <span>свайп між вправами</span>
                <ChevronRight className="h-3 w-3" strokeWidth={1.5} />
              </p>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-on-surface-subtle">
              <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                <Dumbbell className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
              </div>
              <p className="text-sm">Вправ немає</p>
            </div>
          )}
        </div>

        {/* Дворядна нижня панель */}
        <div className="flex-shrink-0 border-t border-outline bg-surface/95 backdrop-blur-md px-4 pb-4 pt-3 tg-safe-bottom">
          {allDone ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2 text-center bg-surface-card border border-outline rounded-2xl p-2.5">
                <div>
                  <p className="font-mono text-sm font-semibold text-success tabular-nums">
                    {summaryWorkSets.length}
                  </p>
                  <p className="text-[10px] text-on-surface-subtle">підх.</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-on-surface tabular-nums">
                    {summaryVolume > 0 ? `${summaryVolume} кг` : '—'}
                  </p>
                  <p className="text-[10px] text-on-surface-subtle">тоннаж</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-on-surface tabular-nums">
                    {summaryMinutes != null ? `${summaryMinutes} хв` : '—'}
                  </p>
                  <p className="text-[10px] text-on-surface-subtle">час</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (onRequestFinish) {
                    onRequestFinish();
                  } else {
                    onClose();
                  }
                }}
                className="w-full py-3.5 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition inline-flex items-center justify-center gap-2"
              >
                <Check className="h-4 w-4" strokeWidth={2.25} />
                <span>Завершити тренування</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <RestTimer
                running={restRunning}
                seconds={restSeconds}
                onAdd={addRestTime}
                onToggle={toggleRestTimer}
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleBottomSkip}
                  className="px-4 h-12 flex-shrink-0 rounded-xl bg-surface-elevated border border-outline hover:border-outline-strong text-xs font-semibold text-on-surface transition"
                >
                  Пропустити
                </button>

                <button
                  type="button"
                  onClick={handleBottomComplete}
                  className="flex-1 h-12 rounded-xl bg-primary hover:opacity-90 flex items-center justify-center gap-2 text-sm font-semibold text-on-primary transition"
                >
                  <Check className="h-4 w-4" strokeWidth={2.25} />
                  <span>Виконати підхід</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {autoAdvanceMsg && (
          <div
            className="absolute bottom-32 left-0 right-0 flex justify-center pointer-events-none"
            style={{ zIndex: 10 }}
          >
            <div className="flex items-center gap-2.5 px-5 py-3 bg-surface-elevated/95 border border-outline-strong rounded-xl backdrop-blur-md shadow-2xl">
              <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin flex-shrink-0" />
              <span className="text-sm font-medium text-on-surface">Наступна вправа…</span>
            </div>
          </div>
        )}
      </div>

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        myUserId={myUserId}
        zIndex={zIndex + 10}
      />
    </>
  );
};
