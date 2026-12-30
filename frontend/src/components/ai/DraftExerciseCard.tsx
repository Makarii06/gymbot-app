import React, { useEffect, useState } from 'react';
import { Check, GripVertical, MessageSquare, Pencil, RotateCcw, Sparkles, X } from 'lucide-react';
import type { AiSessionSetDraft, Exercise, LastSetInfo, TrackingType } from '../../types';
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
import { AddSetDragBar } from '../sets/AddSetDragBar';
import { ColumnConfigButton } from '../sets/ColumnConfigButton';
import { SetIndexBadge } from '../sets/SetIndexBadge';

interface DraftExerciseCardProps {
  name: string;
  description?: string | null;
  trackingType?: TrackingType;
  isDraftRef?: boolean;
  isNewInline?: boolean;
  note?: string | null;
  sets: AiSessionSetDraft[];
  lastSets?: LastSetInfo[];
  disabled?: boolean;
  isDragOver?: boolean;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  onOpenExerciseInfo?: (exercise: Exercise) => void;
  exercise?: Exercise | null;
  onJumpToDraft?: () => void;
  onNoteChange: (note: string) => void;
  onSetsChange: (sets: AiSessionSetDraft[]) => void;
  onRemove: () => void;
}

function toFakeSessionSets(sets: AiSessionSetDraft[]) {
  return sets.map((s, idx) => ({
    id: idx,
    session_exercise_id: 0,
    position: idx + 1,
    planned_reps: s.planned_reps ?? null,
    planned_reps_max: s.planned_reps_max ?? null,
    planned_weight: s.planned_weight ?? null,
    planned_duration_sec: s.planned_duration_sec ?? null,
    planned_rpe: s.planned_rpe ?? null,
    actual_reps: null,
    actual_weight: null,
    actual_duration_sec: null,
    actual_rpe: null,
    completed: false,
    is_warmup: !!s.is_warmup,
    is_extra: false,
  }));
}

export const DraftExerciseCard: React.FC<DraftExerciseCardProps> = ({
  name,
  description,
  trackingType = 'reps',
  isDraftRef = false,
  isNewInline = false,
  note,
  sets,
  lastSets = [],
  disabled = false,
  isDragOver = false,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onOpenExerciseInfo,
  exercise,
  onJumpToDraft,
  onNoteChange,
  onSetsChange,
  onRemove,
}) => {
  const [cols, setCols] = useState<SetColumns>(() =>
    detectSessionColumns(toFakeSessionSets(sets), lastSets, trackingType)
  );
  const [editingNote, setEditingNote] = useState(false);

  // Оновлюємо активні колонки, якщо в підходах з'явився RPE або тривалість
  useEffect(() => {
    const detected = detectSessionColumns(toFakeSessionSets(sets), lastSets, trackingType);
    setCols((prev) => ({
      reps: prev.reps || detected.reps,
      weight: prev.weight || detected.weight,
      duration: prev.duration || detected.duration,
      rpe: prev.rpe || detected.rpe,
    }));
  }, [sets.length, trackingType]);

  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-12 flex-shrink-0' : 'flex-1 min-w-0';
  const workIndices = computeWorkIndices(sets.map((s) => ({ is_warmup: !!s.is_warmup })));
  const nextWorkIndex = workIndices.filter((n) => n > 0).length + 1;
  const lastSet = sets[sets.length - 1];
  const lastSummary = formatLastSetsSummary(lastSets);

  const fillableCount = sets.filter((s, idx) => {
    if (s.is_warmup) return false;
    const wi = workIndices[idx];
    if (wi <= 0 || lastSets.length === 0) return false;
    const ref = lastSets[Math.min(wi - 1, lastSets.length - 1)];
    if (!ref) return false;
    return (
      (s.planned_reps == null && ref.reps != null) ||
      (s.planned_weight == null && ref.weight != null) ||
      (s.planned_duration_sec == null && ref.duration_sec != null) ||
      (s.planned_rpe == null && ref.rpe != null)
    );
  }).length;

  const updateSet = (idx: number, patch: Partial<AiSessionSetDraft>) => {
    onSetsChange(sets.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const duplicateSet = (idx: number) => {
    const src = sets[idx];
    if (!src) return;
    onSetsChange([...sets, { ...src }]);
  };

  const addSets = (count: number) => {
    if (count <= 0) return;
    const src = sets[sets.length - 1];
    const additions: AiSessionSetDraft[] = Array.from({ length: count }, () =>
      src
        ? { ...src, is_warmup: false }
        : trackingType === 'duration'
        ? { planned_duration_sec: 45, is_warmup: false }
        : { planned_reps: 10, is_warmup: false }
    );
    onSetsChange([...sets, ...additions]);
  };

  const applyLastSets = () => {
    if (!lastSets || lastSets.length === 0) return;
    onSetsChange(
      sets.map((s, idx) => {
        if (s.is_warmup) return s;
        const wi = workIndices[idx];
        if (wi <= 0) return s;
        const ref = lastSets[Math.min(wi - 1, lastSets.length - 1)];
        if (!ref) return s;
        return {
          ...s,
          planned_reps: s.planned_reps == null && ref.reps != null ? ref.reps : s.planned_reps,
          planned_weight: s.planned_weight == null && ref.weight != null ? ref.weight : s.planned_weight,
          planned_duration_sec:
            s.planned_duration_sec == null && ref.duration_sec != null
              ? ref.duration_sec
              : s.planned_duration_sec,
          planned_rpe: s.planned_rpe == null && ref.rpe != null ? ref.rpe : s.planned_rpe,
        };
      })
    );
  };

  const handleTitleClick = () => {
    if (isDraftRef && onJumpToDraft) {
      onJumpToDraft();
    } else if (exercise && onOpenExerciseInfo) {
      onOpenExerciseInfo(exercise);
    }
  };

  const titleClickable = (isDraftRef && !!onJumpToDraft) || (!!exercise && !!onOpenExerciseInfo);

  return (
    <div
      draggable={!disabled}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`bg-surface-card border rounded-2xl overflow-hidden transition ${
        isDragOver ? 'border-primary ring-1 ring-primary/30' : 'border-outline'
      }`}
    >
      {/* Шапка вправи */}
      <div className="flex items-start gap-2 px-3 py-2.5">
        {!disabled && (
          <span
            className="text-on-surface-dim cursor-grab active:cursor-grabbing select-none px-0.5 pt-0.5 flex items-center"
            title="Перетягніть для зміни порядку"
          >
            <GripVertical className="h-4 w-4" strokeWidth={1.75} />
          </span>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleTitleClick}
              disabled={!titleClickable}
              className={`text-left text-sm font-semibold text-on-surface truncate max-w-full ${
                titleClickable ? 'hover:text-on-surface-muted transition cursor-pointer' : 'cursor-default'
              }`}
            >
              {name}
            </button>
            {(isDraftRef || isNewInline) && (
              <button
                type="button"
                onClick={isDraftRef ? onJumpToDraft : undefined}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-surface-elevated text-on-surface border border-outline-strong flex-shrink-0 hover:border-primary/40 transition"
                title={isDraftRef ? 'Перейти до редагування цієї вправи' : undefined}
              >
                <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />
                <span>{isNewInline ? 'Нова' : 'З чернетки'}</span>
              </button>
            )}
          </div>
          {description && (
            <p className="text-[11px] text-on-surface-subtle line-clamp-2 mt-0.5 leading-snug">
              {description}
            </p>
          )}
        </div>

        <ColumnConfigButton cols={cols} onChange={setCols} disabled={disabled} />

        {!disabled && (
          <button
            type="button"
            onClick={() => setEditingNote((v) => !v)}
            className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 transition ${
              editingNote || note
                ? 'text-on-surface bg-surface-elevated border border-outline'
                : 'text-on-surface-dim hover:text-on-surface'
            }`}
            title="Нотатка до вправи"
            aria-label="Нотатка до вправи"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}

        {!disabled && (
          <button
            type="button"
            onClick={onRemove}
            className="w-7 h-7 rounded-lg text-on-surface-dim border border-outline hover:text-danger hover:border-danger/40 hover:bg-danger/10 flex items-center justify-center transition flex-shrink-0"
            title="Видалити вправу"
            aria-label="Видалити вправу"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Плашка минулого разу */}
      {lastSummary && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-surface-elevated border border-outline rounded-xl flex items-center justify-between gap-2">
          <p className="text-[11px] text-on-surface-muted font-mono tabular-nums truncate">
            Минулого разу: {lastSummary}
          </p>
          {!disabled && fillableCount > 0 && (
            <button
              type="button"
              onClick={applyLastSets}
              className="flex-shrink-0 px-2 py-0.5 rounded-lg bg-surface border border-outline-strong hover:border-primary/40 text-[10px] font-semibold text-on-surface inline-flex items-center gap-1 transition"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              <span>Підставити</span>
            </button>
          )}
        </div>
      )}

      {/* Коментар до вправи */}
      {editingNote && !disabled ? (
        <div className="px-3 pb-2 flex items-start gap-2">
          <textarea
            value={note || ''}
            onChange={(e) => onNoteChange(e.target.value)}
            placeholder="Коментар до цієї вправи..."
            rows={2}
            autoFocus
            className="flex-1 text-xs bg-surface border border-outline-strong rounded-xl px-3 py-2 text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary resize-none"
          />
          <button
            type="button"
            onClick={() => setEditingNote(false)}
            aria-label="Зберегти нотатку"
            className="w-9 h-9 flex items-center justify-center bg-primary text-on-primary active:opacity-85 rounded-xl transition flex-shrink-0"
          >
            <Check className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      ) : note ? (
        <div
          className={`mx-3 mb-2 px-2.5 py-1.5 bg-surface-elevated border border-outline rounded-lg flex items-start gap-1.5 ${
            !disabled ? 'cursor-pointer hover:border-outline-strong' : ''
          } transition`}
          onClick={() => !disabled && setEditingNote(true)}
        >
          <MessageSquare className="h-3 w-3 text-on-surface-subtle flex-shrink-0 mt-0.5" strokeWidth={1.75} />
          <p className="text-xs text-on-surface-muted">{note}</p>
        </div>
      ) : null}

      {/* Заголовки колонок */}
      <div className="flex items-center gap-1.5 px-4 pb-1 text-[11px] text-on-surface-subtle font-medium">
        <div className="w-7 text-center flex-shrink-0">#</div>
        {cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
        {cols.reps && cols.weight && <div className="w-3 flex-shrink-0" />}
        {cols.weight && <div className="flex-1 min-w-0 text-center">Вага (кг)</div>}
        {cols.duration && (
          <div className={`${compactExtraClass} text-center`}>Сек</div>
        )}
        {cols.rpe && (
          <div className={`${compactExtraClass} text-center`}>RPE</div>
        )}
        {!disabled && <div className="w-7 flex-shrink-0" />}
      </div>

      {/* Підходи */}
      <div className="px-2 pb-2.5 space-y-1">
        {sets.map((st, idx) => {
          const ref =
            !st.is_warmup && lastSets.length > 0 && workIndices[idx] > 0
              ? lastSets[Math.min(workIndices[idx] - 1, lastSets.length - 1)]
              : undefined;

          return (
            <div
              key={idx}
              className="flex items-center gap-1.5 px-1.5 py-1 rounded-xl bg-surface/70 border border-outline"
            >
              <div className="w-7 flex justify-center flex-shrink-0">
                <SetIndexBadge
                  isWarmup={!!st.is_warmup}
                  workIndex={workIndices[idx]}
                  disabled={disabled}
                  onSetWarmup={(nextW) => updateSet(idx, { is_warmup: nextW })}
                  onDuplicate={() => duplicateSet(idx)}
                />
              </div>

              {cols.reps && (
                <input
                  type="text"
                  inputMode="text"
                  disabled={disabled}
                  key={`reps-${idx}-${st.planned_reps ?? ''}-${st.planned_reps_max ?? ''}`}
                  defaultValue={formatRepsRange(st.planned_reps, st.planned_reps_max)}
                  onBlur={(e) => {
                    const parsed = parseRepsRange(e.target.value);
                    updateSet(idx, { planned_reps: parsed.min, planned_reps_max: parsed.max });
                  }}
                  placeholder={ref?.reps != null ? String(ref.reps) : '8-12'}
                  className="flex-1 min-w-0 px-2 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:opacity-60 transition"
                />
              )}

              {cols.reps && cols.weight && (
                <span className="w-3 text-center text-xs text-on-surface-dim flex-shrink-0">×</span>
              )}

              {cols.weight && (
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={disabled}
                  value={st.planned_weight == null ? '' : formatNum(st.planned_weight)}
                  onChange={(e) => {
                    const raw = e.target.value.replace(',', '.');
                    const num = raw === '' ? null : parseFloat(raw);
                    updateSet(idx, {
                      planned_weight: num != null && Number.isFinite(num) ? num : null,
                    });
                  }}
                  placeholder={ref?.weight != null ? formatNum(ref.weight) : '0'}
                  className="flex-1 min-w-0 px-2 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:opacity-60 transition"
                />
              )}

              {cols.duration && (
                <input
                  type="number"
                  inputMode="numeric"
                  disabled={disabled}
                  value={st.planned_duration_sec ?? ''}
                  onChange={(e) => {
                    const num = e.target.value === '' ? null : parseInt(e.target.value, 10);
                    updateSet(idx, {
                      planned_duration_sec: num != null && Number.isFinite(num) ? num : null,
                    });
                  }}
                  placeholder={ref?.duration_sec != null ? String(ref.duration_sec) : '60'}
                  className={`${compactExtraClass} px-1.5 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:opacity-60 transition`}
                />
              )}

              {cols.rpe && (
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={disabled}
                  key={`rpe-${idx}-${st.planned_rpe ?? ''}`}
                  defaultValue={formatNum(st.planned_rpe)}
                  onBlur={(e) => updateSet(idx, { planned_rpe: parseRpe(e.target.value) })}
                  placeholder={ref?.rpe != null ? formatNum(ref.rpe) : '8'}
                  className={`${compactExtraClass} px-1.5 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:opacity-60 transition`}
                />
              )}

              {!disabled && (
                <button
                  type="button"
                  onClick={() => onSetsChange(sets.filter((_, i) => i !== idx))}
                  className="w-7 h-7 rounded-lg text-on-surface-dim hover:text-danger hover:bg-danger/10 flex items-center justify-center transition flex-shrink-0"
                  title="Видалити підхід"
                  aria-label="Видалити підхід"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>
          );
        })}

        {!disabled && (
          <AddSetDragBar
            onAddSets={addSets}
            previewReps={formatRepsRange(lastSet?.planned_reps, lastSet?.planned_reps_max)}
            previewWeight={formatNum(lastSet?.planned_weight)}
            previewDur={formatNum(lastSet?.planned_duration_sec)}
            previewRpe={formatNum(lastSet?.planned_rpe)}
            cols={cols}
            nextWorkIndex={nextWorkIndex}
            hasExistingSets={sets.length > 0}
          />
        )}
      </div>
    </div>
  );
};
