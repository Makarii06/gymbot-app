import React, { useEffect, useState } from 'react';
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
      className={`bg-slate-900 border rounded-2xl overflow-hidden transition ${
        isDragOver ? 'border-violet-500 ring-1 ring-violet-500/40' : 'border-slate-800'
      }`}
    >
      {/* Шапка вправи */}
      <div className="flex items-start gap-2 px-3 py-2.5">
        {!disabled && (
          <span
            className="text-gray-600 cursor-grab active:cursor-grabbing text-sm select-none px-0.5 pt-0.5"
            title="Перетягніть для зміни порядку"
          >
            ⋮⋮
          </span>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleTitleClick}
              disabled={!titleClickable}
              className={`text-left text-sm font-bold text-white truncate max-w-full ${
                titleClickable ? 'hover:text-violet-300 transition cursor-pointer' : 'cursor-default'
              }`}
            >
              {name}
            </button>
            {(isDraftRef || isNewInline) && (
              <button
                type="button"
                onClick={isDraftRef ? onJumpToDraft : undefined}
                className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-500/40 flex-shrink-0 hover:bg-teal-500/30 transition"
                title={isDraftRef ? 'Перейти до редагування цієї вправи' : undefined}
              >
                ✨ {isNewInline ? 'Нова' : 'З чернетки'}
              </button>
            )}
          </div>
          {description && (
            <p className="text-[11px] text-gray-400 line-clamp-2 mt-0.5 leading-snug">
              {description}
            </p>
          )}
        </div>

        <ColumnConfigButton cols={cols} onChange={setCols} disabled={disabled} />

        {!disabled && (
          <button
            type="button"
            onClick={() => setEditingNote((v) => !v)}
            className={`text-sm px-1 flex-shrink-0 transition ${
              editingNote || note ? 'text-blue-400' : 'text-gray-500 hover:text-blue-400'
            }`}
            title="Нотатка до вправи"
          >
            ✏️
          </button>
        )}

        {!disabled && (
          <button
            type="button"
            onClick={onRemove}
            className="text-xs px-2 py-1 rounded-lg text-gray-600 border border-slate-700 hover:text-red-400 hover:border-red-900 transition flex-shrink-0"
            title="Видалити вправу"
          >
            ✕
          </button>
        )}
      </div>

      {/* Плашка минулого разу */}
      {lastSummary && (
        <div className="mx-3 mb-2 px-2.5 py-1.5 bg-cyan-950/35 border border-cyan-800/30 rounded-xl flex items-center justify-between gap-2">
          <p className="text-[11px] text-cyan-300/90 truncate">↺ Минулого разу: {lastSummary}</p>
          {!disabled && fillableCount > 0 && (
            <button
              type="button"
              onClick={applyLastSets}
              className="flex-shrink-0 px-2 py-0.5 rounded-lg bg-cyan-700/30 hover:bg-cyan-700/50 border border-cyan-600/40 text-[10px] font-semibold text-cyan-200 transition"
            >
              ↺ Підставити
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
            className="flex-1 text-xs bg-slate-800 border border-blue-700/60 rounded-xl px-3 py-2 text-gray-300 placeholder-gray-600 focus:outline-none resize-none"
          />
          <button
            type="button"
            onClick={() => setEditingNote(false)}
            className="w-9 h-9 flex items-center justify-center bg-blue-600 hover:bg-blue-500 rounded-xl text-white transition flex-shrink-0"
          >
            ✓
          </button>
        </div>
      ) : note ? (
        <div
          className={`mx-3 mb-2 px-2.5 py-1.5 bg-slate-800/60 border border-slate-700/50 rounded-lg ${
            !disabled ? 'cursor-pointer hover:border-slate-600' : ''
          } transition`}
          onClick={() => !disabled && setEditingNote(true)}
        >
          <p className="text-xs text-gray-400">💬 {note}</p>
        </div>
      ) : null}

      {/* Заголовки колонок */}
      <div className="flex items-center gap-1.5 px-4 pb-1 text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
        <div className="w-7 text-center flex-shrink-0">#</div>
        {cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
        {cols.reps && cols.weight && <div className="w-3 flex-shrink-0" />}
        {cols.weight && <div className="flex-1 min-w-0 text-center">Вага (кг)</div>}
        {cols.duration && (
          <div className={`${compactExtraClass} text-center text-cyan-400/80`}>Сек</div>
        )}
        {cols.rpe && (
          <div className={`${compactExtraClass} text-center text-violet-400/80`}>RPE</div>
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
              className="flex items-center gap-1.5 px-1.5 py-1 rounded-xl bg-slate-950/40"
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
                  className="flex-1 min-w-0 px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                />
              )}

              {cols.reps && cols.weight && (
                <span className="w-3 text-center text-xs text-gray-600 flex-shrink-0">×</span>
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
                  className="flex-1 min-w-0 px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-white placeholder-gray-600 focus:outline-none focus:border-emerald-500 disabled:opacity-60"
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
                  className={`${compactExtraClass} px-1.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-cyan-200 placeholder-gray-600 focus:outline-none focus:border-cyan-500 disabled:opacity-60`}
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
                  className={`${compactExtraClass} px-1.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-violet-200 placeholder-gray-600 focus:outline-none focus:border-violet-500 disabled:opacity-60`}
                />
              )}

              {!disabled && (
                <button
                  type="button"
                  onClick={() => onSetsChange(sets.filter((_, i) => i !== idx))}
                  className="w-7 h-7 rounded-lg text-gray-600 hover:text-red-400 hover:bg-red-900/20 flex items-center justify-center text-xs transition flex-shrink-0"
                  title="Видалити підхід"
                >
                  ✕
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
