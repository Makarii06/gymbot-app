import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dumbbell, GripVertical, X } from 'lucide-react';
import { api } from '../../api';
import { WorkoutExercise, WorkoutSetTemplate } from '../../types';
import {
  computeWorkIndices,
  countActiveColumns,
  detectTemplateColumns,
  formatNum,
  formatRepsRange,
  parseRepsRange,
  parseRpe,
  SetColumns,
} from '../../utils/format';
import { AddSetDragBar } from '../sets/AddSetDragBar';
import { ColumnConfigButton } from '../sets/ColumnConfigButton';
import { SetIndexBadge } from '../sets/SetIndexBadge';
import { toast } from '../ui/ToastProvider';
import { ExerciseInfoModal } from './ExerciseInfoModal';

interface InlineSetsEditorProps {
  workoutExercise: WorkoutExercise;
  dayId: number;
  onUpdate: () => void;
  readOnly?: boolean;
  onDragStart?: (we: WorkoutExercise, e: React.DragEvent) => void;
  onDragOver?: (we: WorkoutExercise, e: React.DragEvent) => void;
  onDrop?: (we: WorkoutExercise) => void;
  isDraggingOver?: boolean;
}

interface TemplateSetDraft {
  reps: string;
  weight: string;
  dur: string;
  rpe: string;
}

interface TemplateSetRowProps {
  set: WorkoutSetTemplate;
  workIndex: number;
  cols: SetColumns;
  readOnly: boolean;
  onDraftChange: (setId: number, draft: TemplateSetDraft) => void;
  onSavePatch: (setId: number, patch: Record<string, number | null>) => Promise<void>;
  onSetWarmup: (setId: number, nextWarmup: boolean) => Promise<void>;
  onDuplicate: (set: WorkoutSetTemplate) => void;
  onDelete: (setId: number) => void;
}

const TemplateSetRow: React.FC<TemplateSetRowProps> = ({
  set,
  workIndex,
  cols,
  readOnly,
  onDraftChange,
  onSavePatch,
  onSetWarmup,
  onDuplicate,
  onDelete,
}) => {
  const [reps, setReps] = useState(() => formatRepsRange(set.target_reps, set.target_reps_max));
  const [weight, setWeight] = useState(() => formatNum(set.target_weight));
  const [dur, setDur] = useState(() => formatNum(set.target_duration_sec));
  const [rpe, setRpe] = useState(() => formatNum(set.target_rpe));
  const [savingWarmup, setSavingWarmup] = useState(false);

  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-12 flex-shrink-0' : 'flex-1 min-w-0';

  useEffect(() => {
    const nextReps = formatRepsRange(set.target_reps, set.target_reps_max);
    const nextWeight = formatNum(set.target_weight);
    const nextDur = formatNum(set.target_duration_sec);
    const nextRpe = formatNum(set.target_rpe);
    setReps(nextReps);
    setWeight(nextWeight);
    setDur(nextDur);
    setRpe(nextRpe);
    onDraftChange(set.id, { reps: nextReps, weight: nextWeight, dur: nextDur, rpe: nextRpe });
  }, [
    set.id,
    set.target_reps,
    set.target_reps_max,
    set.target_weight,
    set.target_duration_sec,
    set.target_rpe,
    onDraftChange,
  ]);

  const handleWarmup = async (nextWarmup: boolean) => {
    setSavingWarmup(true);
    try {
      await onSetWarmup(set.id, nextWarmup);
    } finally {
      setSavingWarmup(false);
    }
  };

  const handleRepsBlur = () => {
    const parsed = parseRepsRange(reps);
    const normalized = formatRepsRange(parsed.min, parsed.max);
    setReps(normalized);
    onDraftChange(set.id, { reps: normalized, weight, dur, rpe });
    if (
      parsed.min !== (set.target_reps ?? null) ||
      parsed.max !== (set.target_reps_max ?? null)
    ) {
      onSavePatch(set.id, { target_reps: parsed.min, target_reps_max: parsed.max });
    }
  };

  const handleWeightBlur = () => {
    if (weight !== formatNum(set.target_weight)) {
      const parsed = weight === '' ? null : parseFloat(weight);
      onSavePatch(set.id, { target_weight: parsed != null && Number.isFinite(parsed) ? parsed : null });
    }
  };

  const handleDurBlur = () => {
    if (dur !== formatNum(set.target_duration_sec)) {
      const parsed = dur === '' ? null : parseInt(dur, 10);
      onSavePatch(set.id, { target_duration_sec: parsed != null && Number.isFinite(parsed) ? parsed : null });
    }
  };

  const handleRpeBlur = () => {
    const parsed = parseRpe(rpe);
    const normalized = formatNum(parsed);
    setRpe(normalized);
    onDraftChange(set.id, { reps, weight, dur, rpe: normalized });
    const prevRpe = set.target_rpe != null ? Number(set.target_rpe) : null;
    if (parsed !== prevRpe) {
      onSavePatch(set.id, { target_rpe: parsed });
    }
  };

  return (
    <div className="flex items-center gap-1.5 px-2 py-2 rounded-xl border bg-surface/70 border-outline transition-colors">
      <SetIndexBadge
        isWarmup={set.is_warmup}
        workIndex={workIndex}
        disabled={readOnly}
        saving={savingWarmup}
        onSetWarmup={handleWarmup}
        onDuplicate={readOnly ? undefined : () => onDuplicate(set)}
      />

      {cols.reps && (
        <input
          type="text"
          inputMode="text"
          value={reps}
          onChange={(e) => {
            const v = e.target.value;
            setReps(v);
            onDraftChange(set.id, { reps: v, weight, dur, rpe });
          }}
          onBlur={handleRepsBlur}
          placeholder="повт"
          disabled={readOnly}
          className="flex-1 min-w-0 text-center font-mono text-sm tabular-nums py-1.5 bg-surface border border-outline rounded-lg text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:bg-transparent disabled:border-transparent disabled:text-on-surface-muted transition"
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
          value={weight}
          onChange={(e) => {
            const v = e.target.value;
            setWeight(v);
            onDraftChange(set.id, { reps, weight: v, dur, rpe });
          }}
          onBlur={handleWeightBlur}
          placeholder="кг"
          disabled={readOnly}
          className="flex-1 min-w-0 text-center font-mono text-sm tabular-nums py-1.5 bg-surface border border-outline rounded-lg text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:bg-transparent disabled:border-transparent disabled:text-on-surface-muted transition"
        />
      )}

      {cols.duration && (
        <input
          type="number"
          inputMode="numeric"
          min="0"
          value={dur}
          onChange={(e) => {
            const v = e.target.value;
            setDur(v);
            onDraftChange(set.id, { reps, weight, dur: v, rpe });
          }}
          onBlur={handleDurBlur}
          placeholder="с"
          disabled={readOnly}
          className={`${compactExtraClass} text-center font-mono text-sm tabular-nums py-1.5 bg-surface border border-outline rounded-lg text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:bg-transparent disabled:border-transparent disabled:text-on-surface-muted transition`}
        />
      )}

      {cols.rpe && (
        <input
          type="number"
          inputMode="decimal"
          min="1"
          max="10"
          step="0.5"
          value={rpe}
          onChange={(e) => {
            const v = e.target.value;
            setRpe(v);
            onDraftChange(set.id, { reps, weight, dur, rpe: v });
          }}
          onBlur={handleRpeBlur}
          placeholder="RPE"
          disabled={readOnly}
          className={`${compactExtraClass} text-center font-mono text-sm tabular-nums py-1.5 bg-surface border border-outline rounded-lg text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary disabled:bg-transparent disabled:border-transparent disabled:text-on-surface-muted transition`}
        />
      )}

      {!readOnly && (
        <button
          type="button"
          onClick={() => onDelete(set.id)}
          title="Видалити підхід"
          aria-label="Видалити підхід"
          className="w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center text-on-surface-dim hover:text-danger hover:bg-danger/10 transition"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
};

export const InlineSetsEditor: React.FC<InlineSetsEditorProps> = ({
  workoutExercise,
  dayId,
  onUpdate,
  readOnly = false,
  onDragStart,
  onDragOver,
  onDrop,
  isDraggingOver = false,
}) => {
  const sets = workoutExercise.sets || [];
  const exercise = workoutExercise.exercise || null;

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
  });

  const [addingSets, setAddingSets] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [cols, setCols] = useState<SetColumns>(() =>
    detectTemplateColumns(sets, exercise?.tracking_type)
  );
  const draftsRef = useRef<Record<number, TemplateSetDraft>>({});
  const [, setDraftVersion] = useState(0);

  // Лише вмикаємо колонки, якщо в даних з'явились відповідні значення (не вимикаємо вручну увімкнені)
  useEffect(() => {
    const hasReps = sets.some((s) => s.target_reps != null || s.target_reps_max != null);
    const hasWeight = sets.some((s) => s.target_weight != null);
    const hasDuration = sets.some((s) => (s.target_duration_sec ?? 0) > 0);
    const hasRpe = sets.some((s) => s.target_rpe != null);
    setCols((prev) => {
      const next = {
        reps: prev.reps || hasReps,
        weight: prev.weight || hasWeight,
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
  }, [sets]);

  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-12 flex-shrink-0' : 'flex-1 min-w-0';

  const firstImage = (exercise?.media || []).find((m) => m.media_type === 'image');
  const workIndices = computeWorkIndices(sets);
  const nextWorkIndex = sets.filter((s) => !s.is_warmup).length + 1;

  const handleDraftChange = useCallback((setId: number, draft: TemplateSetDraft) => {
    draftsRef.current[setId] = draft;
    setDraftVersion((v) => v + 1);
  }, []);

  const handleSavePatch = useCallback(
    async (setId: number, patch: Record<string, number | null>) => {
      try {
        await api.updateSet(setId, patch);
        onUpdate();
      } catch (e: any) {
        console.error(`updateSet error: ${e.message}`);
      }
    },
    [onUpdate]
  );

  const handleSetWarmup = useCallback(
    async (setId: number, nextWarmup: boolean) => {
      try {
        await api.updateSet(setId, { is_warmup: nextWarmup });
        onUpdate();
      } catch (e: any) {
        console.error(e);
      }
    },
    [onUpdate]
  );

  const handleDeleteSet = async (setId: number) => {
    try {
      await api.deleteSet(setId);
      onUpdate();
    } catch (e: any) {
      console.error(e);
    }
  };

  const handleAddSets = async (count: number) => {
    if (addingSets || count <= 0) return;
    setAddingSets(true);
    try {
      const lastSet = sets[sets.length - 1];
      const draft = lastSet ? draftsRef.current[lastSet.id] : undefined;

      const repsStr = draft ? draft.reps : formatRepsRange(lastSet?.target_reps, lastSet?.target_reps_max);
      const weightStr = draft ? draft.weight : formatNum(lastSet?.target_weight);
      const durStr = draft ? draft.dur : formatNum(lastSet?.target_duration_sec);
      const rpeStr = draft ? draft.rpe : formatNum(lastSet?.target_rpe);

      const parsedReps = parseRepsRange(repsStr);
      const targetReps = parsedReps.min;
      const targetRepsMax = parsedReps.max;
      const targetWeight = weightStr !== '' ? parseFloat(weightStr) : null;
      const targetDur = durStr !== '' ? parseInt(durStr, 10) : null;
      const targetRpe = parseRpe(rpeStr);

      // Якщо останній підхід має ще незбережені зміни — зберігаємо їх перед клонуванням
      if (lastSet && draft) {
        const dirty =
          draft.reps !== formatRepsRange(lastSet.target_reps, lastSet.target_reps_max) ||
          draft.weight !== formatNum(lastSet.target_weight) ||
          draft.dur !== formatNum(lastSet.target_duration_sec) ||
          draft.rpe !== formatNum(lastSet.target_rpe);
        if (dirty) {
          await api.updateSet(lastSet.id, {
            target_reps: targetReps,
            target_reps_max: targetRepsMax,
            target_weight: targetWeight,
            target_duration_sec: targetDur,
            target_rpe: targetRpe,
          });
        }
      }

      for (let i = 0; i < count; i++) {
        await api.addSetToExercise(workoutExercise.id, {
          position: sets.length + 1 + i,
          target_reps: targetReps,
          target_reps_max: targetRepsMax,
          target_weight: targetWeight,
          target_duration_sec: targetDur,
          target_rpe: targetRpe,
          is_warmup: false,
        });
      }
      onUpdate();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setAddingSets(false);
    }
  };

  const handleDuplicateSet = async (set: WorkoutSetTemplate) => {
    if (addingSets) return;
    setAddingSets(true);
    try {
      const draft = draftsRef.current[set.id];
      const repsStr = draft ? draft.reps : formatRepsRange(set.target_reps, set.target_reps_max);
      const weightStr = draft ? draft.weight : formatNum(set.target_weight);
      const durStr = draft ? draft.dur : formatNum(set.target_duration_sec);
      const rpeStr = draft ? draft.rpe : formatNum(set.target_rpe);
      const parsedReps = parseRepsRange(repsStr);
      await api.addSetToExercise(workoutExercise.id, {
        position: sets.length + 1,
        target_reps: parsedReps.min,
        target_reps_max: parsedReps.max,
        target_weight: weightStr !== '' ? parseFloat(weightStr) : null,
        target_duration_sec: durStr !== '' ? parseInt(durStr, 10) : null,
        target_rpe: parseRpe(rpeStr),
        is_warmup: set.is_warmup,
      });
      onUpdate();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setAddingSets(false);
    }
  };

  const [localNote, setLocalNote] = useState(workoutExercise.note || '');
  const handleNoteBlur = async () => {
    try {
      await api.updateExerciseNoteInDay(dayId, workoutExercise.id, localNote || null);
    } catch (e) {
      console.error(e);
    }
  };

  const lastSet = sets[sets.length - 1];
  const lastDraft = lastSet ? draftsRef.current[lastSet.id] : undefined;
  const previewReps = lastDraft
    ? lastDraft.reps
    : formatRepsRange(lastSet?.target_reps, lastSet?.target_reps_max);
  const previewWeight = lastDraft ? lastDraft.weight : formatNum(lastSet?.target_weight);
  const previewDur = lastDraft ? lastDraft.dur : formatNum(lastSet?.target_duration_sec);
  const previewRpe = lastDraft ? lastDraft.rpe : formatNum(lastSet?.target_rpe);

  return (
    <>
      <div
        className={`bg-surface-card border rounded-2xl overflow-hidden transition ${
          isDraggingOver ? 'border-primary/60 bg-surface-elevated/40' : 'border-outline'
        }`}
        draggable={!readOnly}
        onDragStart={onDragStart ? (e) => onDragStart(workoutExercise, e) : undefined}
        onDragOver={onDragOver ? (e) => { e.preventDefault(); onDragOver(workoutExercise, e); } : undefined}
        onDrop={onDrop ? () => onDrop(workoutExercise) : undefined}
      >
        <div
          className="flex items-center p-3 cursor-pointer hover:bg-surface-elevated/50 transition"
          onClick={() => setInfoOpen(true)}
        >
          <div className="w-11 h-11 rounded-lg overflow-hidden flex-shrink-0 mr-3 border border-outline bg-surface-elevated flex items-center justify-center">
            {firstImage ? (
              <img src={firstImage.url} alt="" className="w-full h-full object-cover" />
            ) : (
              <Dumbbell className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-on-surface truncate">
              {exercise?.name || `Вправа #${workoutExercise.exercise_id}`}
            </p>
            {exercise?.personal_note && (
              <p className="text-[11px] text-on-surface-muted truncate mt-0.5">
                {exercise.personal_note}
              </p>
            )}
            {exercise?.tags && exercise.tags.length > 0 && (
              <div className="flex gap-1 mt-1 flex-wrap">
                {exercise.tags.slice(0, 3).map((tag) => (
                  <span
                    key={tag.id}
                    className="text-[10px] px-1.5 py-0.5 bg-surface-elevated text-on-surface-muted rounded-full border border-outline"
                  >
                    {tag.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {!readOnly && (
            <div className="mr-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
              <ColumnConfigButton cols={cols} onChange={setCols} />
            </div>
          )}

          {!readOnly && (
            <div
              data-vaul-no-drag
              className="ml-0.5 text-on-surface-dim flex-shrink-0 cursor-grab active:cursor-grabbing px-0.5 flex items-center"
            >
              <GripVertical className="h-4 w-4" strokeWidth={1.5} />
            </div>
          )}
        </div>

        {!readOnly && (
          <div className="px-3 pb-2">
            <input
              type="text"
              value={localNote}
              onChange={(e) => setLocalNote(e.target.value)}
              onBlur={handleNoteBlur}
              placeholder="Нотатка до вправи в цьому шаблоні..."
              className="w-full px-3 py-1.5 bg-surface border border-outline rounded-xl text-xs text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition"
            />
          </div>
        )}
        {readOnly && workoutExercise.note && (
          <p className="px-3 pb-2 text-xs text-on-surface-muted italic">{workoutExercise.note}</p>
        )}

        {/* Заголовки колонок завжди видимі (коли не readOnly або є підходи) */}
        {(!readOnly || sets.length > 0) && (
          <div className="flex items-center gap-1.5 px-4 pb-1 text-[10px] text-on-surface-subtle font-medium">
            <div className="w-7 text-center flex-shrink-0 font-mono">#</div>
            {cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
            {cols.reps && cols.weight && <div className="w-3 flex-shrink-0" />}
            {cols.weight && <div className="flex-1 min-w-0 text-center">Вага (кг)</div>}
            {cols.duration && <div className={`${compactExtraClass} text-center`}>Сек</div>}
            {cols.rpe && <div className={`${compactExtraClass} text-center`}>RPE</div>}
            {!readOnly && <div className="w-7 flex-shrink-0" />}
          </div>
        )}

        <div className="px-2 pb-2.5 space-y-1">
          {sets.map((set, idx) => (
            <TemplateSetRow
              key={set.id}
              set={set}
              workIndex={workIndices[idx]}
              cols={cols}
              readOnly={readOnly}
              onDraftChange={handleDraftChange}
              onSavePatch={handleSavePatch}
              onSetWarmup={handleSetWarmup}
              onDuplicate={handleDuplicateSet}
              onDelete={handleDeleteSet}
            />
          ))}

          {sets.length === 0 && readOnly && (
            <p className="text-xs text-on-surface-subtle text-center py-1">Підходи не задані</p>
          )}

          {!readOnly && (
            <AddSetDragBar
              onAddSets={handleAddSets}
              previewReps={previewReps}
              previewWeight={previewWeight}
              previewDur={previewDur}
              previewRpe={previewRpe}
              cols={cols}
              nextWorkIndex={nextWorkIndex}
              hasExistingSets={sets.length > 0}
              adding={addingSets}
            />
          )}
        </div>
      </div>

      <ExerciseInfoModal
        isOpen={infoOpen}
        onClose={() => setInfoOpen(false)}
        exercise={exercise}
        myUserId={me?.id}
        zIndex={450}
      />
    </>
  );
};
