import React, { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { WorkoutExercise } from '../../types';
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

interface PhantomSet {
  target_reps: string;
  target_weight: string;
  target_duration_sec: string;
  is_warmup: boolean;
}

const EMPTY_PHANTOM: PhantomSet = {
  target_reps: '',
  target_weight: '',
  target_duration_sec: '',
  is_warmup: false,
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

  const [phantom, setPhantom] = useState<PhantomSet>(EMPTY_PHANTOM);
  const [savingPhantom, setSavingPhantom] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [showDuration, setShowDuration] = useState(() =>
    sets.some((s) => s.target_duration_sec != null && s.target_duration_sec > 0)
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const firstImage = (exercise?.media || []).find((m) => m.media_type === 'image');

  const handleSetBlur = useCallback(
    async (setId: number, field: string, rawValue: string) => {
      const value =
        rawValue === ''
          ? null
          : field === 'target_weight'
          ? parseFloat(rawValue)
          : parseInt(rawValue, 10);
      try {
        await api.updateSet(setId, { [field]: value });
        onUpdate();
      } catch (e: any) {
        console.error(`updateSet error: ${e.message}`);
      }
    },
    [onUpdate]
  );

  const handleWarmupToggle = async (setId: number, current: boolean) => {
    try {
      await api.updateSet(setId, { is_warmup: !current });
      onUpdate();
    } catch (e: any) {
      console.error(e);
    }
  };

  const handleDeleteSet = async (setId: number) => {
    if (confirmDeleteId !== setId) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      setConfirmDeleteId(setId);
      confirmTimer.current = setTimeout(() => setConfirmDeleteId(null), 3000);
      return;
    }
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    setConfirmDeleteId(null);
    try {
      await api.deleteSet(setId);
      onUpdate();
    } catch (e: any) {
      console.error(e);
    }
  };

  const savePhantomIfNeeded = async (updatedPhantom: PhantomSet) => {
    const hasReps = updatedPhantom.target_reps !== '';
    const hasWeight = updatedPhantom.target_weight !== '';
    const hasDur = updatedPhantom.target_duration_sec !== '';
    if (!hasReps && !hasWeight && !hasDur) return;
    if (savingPhantom) return;

    setSavingPhantom(true);
    try {
      await api.addSetToExercise(workoutExercise.id, {
        position: sets.length + 1,
        target_reps: hasReps ? parseInt(updatedPhantom.target_reps, 10) : null,
        target_weight: hasWeight ? parseFloat(updatedPhantom.target_weight) : null,
        target_duration_sec: hasDur ? parseInt(updatedPhantom.target_duration_sec, 10) : null,
        is_warmup: updatedPhantom.is_warmup,
      });
      setPhantom(EMPTY_PHANTOM);
      onUpdate();
    } catch (e: any) {
      console.error(e);
    } finally {
      setSavingPhantom(false);
    }
  };

  const handlePhantomBlur = async (field: keyof PhantomSet, value: string | boolean) => {
    const updated = { ...phantom, [field]: value };
    setPhantom(updated);
    await savePhantomIfNeeded(updated);
  };

  const [localNote, setLocalNote] = useState(workoutExercise.note || '');
  const handleNoteBlur = async () => {
    try {
      await api.updateExerciseNoteInDay(dayId, workoutExercise.id, localNote || null);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <>
      <div
        className={`bg-slate-900 border rounded-2xl overflow-hidden transition ${
          isDraggingOver ? 'border-blue-500/60 bg-blue-500/5' : 'border-slate-800'
        }`}
        draggable={!readOnly}
        onDragStart={onDragStart ? (e) => onDragStart(workoutExercise, e) : undefined}
        onDragOver={onDragOver ? (e) => { e.preventDefault(); onDragOver(workoutExercise, e); } : undefined}
        onDrop={onDrop ? () => onDrop(workoutExercise) : undefined}
      >
        <div
          className="flex items-center p-3 cursor-pointer hover:bg-slate-800/60 transition"
          onClick={() => setInfoOpen(true)}
        >
          <div className="w-12 h-12 rounded-xl overflow-hidden flex-shrink-0 mr-3 bg-slate-800 flex items-center justify-center">
            {firstImage ? (
              <img src={firstImage.url} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-2xl">💪</span>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-white truncate">
              {exercise?.name || `Вправа #${workoutExercise.exercise_id}`}
            </p>
            {exercise?.personal_note && (
              <p className="text-[11px] text-amber-400/90 truncate mt-0.5">
                📝 {exercise.personal_note}
              </p>
            )}
            {exercise?.tags && exercise.tags.length > 0 && (
              <div className="flex gap-1 mt-1 flex-wrap">
                {exercise.tags.slice(0, 3).map((tag) => (
                  <span
                    key={tag.id}
                    className="text-[9px] px-1.5 py-0.5 bg-blue-500/10 text-blue-400 rounded-full border border-blue-500/15"
                  >
                    {tag.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {!readOnly && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowDuration((v) => !v);
              }}
              className={`mr-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                showDuration
                  ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
                  : 'bg-slate-800 text-gray-500 border-slate-700 hover:text-gray-300'
              }`}
              title="Показати/приховати час (сек)"
            >
              ⏱
            </button>
          )}

          {!readOnly && (
            <div className="ml-1 text-gray-600 flex-shrink-0 cursor-grab active:cursor-grabbing px-1">
              ⠿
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
              className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-gray-300 placeholder-gray-600 focus:outline-none focus:border-slate-600 transition"
            />
          </div>
        )}
        {readOnly && workoutExercise.note && (
          <p className="px-3 pb-2 text-xs text-gray-500 italic">{workoutExercise.note}</p>
        )}

        <div className="px-3 pb-3 space-y-1.5">
          {sets.length > 0 && (
            <div className="flex items-center gap-1 px-1 mb-1 text-[9px] font-bold text-gray-600 uppercase">
              <span className="w-5">#</span>
              <span className="flex-1 text-center">Повт.</span>
              <span className="flex-1 text-center">Вага кг</span>
              {showDuration && <span className="w-14 text-center">Сек</span>}
              <span className="w-7 text-center">🔥</span>
              {!readOnly && <span className="w-6" />}
            </div>
          )}

          {sets.map((set, idx) => (
            <div
              key={set.id}
              className={`flex items-center gap-1 rounded-xl px-1 py-1 ${
                set.is_warmup ? 'bg-amber-500/10' : 'bg-slate-800/50'
              }`}
            >
              <span className="w-5 text-xs font-bold text-gray-600 text-center">{idx + 1}</span>

              <input
                type="number"
                inputMode="numeric"
                defaultValue={set.target_reps ?? ''}
                onBlur={(e) => handleSetBlur(set.id, 'target_reps', e.target.value)}
                placeholder="—"
                disabled={readOnly}
                className="flex-1 min-w-0 px-2 py-1.5 bg-slate-700 rounded-lg text-center text-sm text-white focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-transparent disabled:text-gray-400"
              />

              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                defaultValue={set.target_weight ?? ''}
                onBlur={(e) => handleSetBlur(set.id, 'target_weight', e.target.value)}
                placeholder="—"
                disabled={readOnly}
                className="flex-1 min-w-0 px-2 py-1.5 bg-slate-700 rounded-lg text-center text-sm text-white focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-transparent disabled:text-gray-400"
              />

              {showDuration && (
                <input
                  type="number"
                  inputMode="numeric"
                  defaultValue={set.target_duration_sec ?? ''}
                  onBlur={(e) => handleSetBlur(set.id, 'target_duration_sec', e.target.value)}
                  placeholder="с"
                  disabled={readOnly}
                  className="w-14 px-1.5 py-1.5 bg-slate-700 rounded-lg text-center text-sm text-cyan-300 focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:bg-transparent disabled:text-gray-400"
                />
              )}

              <button
                onClick={() => !readOnly && handleWarmupToggle(set.id, set.is_warmup)}
                disabled={readOnly}
                className={`w-7 h-7 rounded-lg text-sm transition flex-shrink-0 ${
                  set.is_warmup
                    ? 'bg-amber-500/30 text-amber-400'
                    : 'bg-slate-700 text-gray-600 hover:text-amber-400'
                }`}
              >
                🔥
              </button>

              {!readOnly && (
                <button
                  onClick={() => handleDeleteSet(set.id)}
                  className={`w-6 h-7 rounded-lg text-xs flex items-center justify-center transition flex-shrink-0 ${
                    confirmDeleteId === set.id
                      ? 'bg-red-600/30 text-red-400'
                      : 'text-gray-600 hover:text-red-400'
                  }`}
                >
                  {confirmDeleteId === set.id ? '✓' : '×'}
                </button>
              )}
            </div>
          ))}

          {!readOnly && (
            <div className="flex items-center gap-1 rounded-xl px-1 py-1 border border-dashed border-slate-700">
              <span className="w-5 text-xs font-bold text-gray-700 text-center">{sets.length + 1}</span>

              <input
                type="number"
                inputMode="numeric"
                value={phantom.target_reps}
                onChange={(e) => setPhantom((p) => ({ ...p, target_reps: e.target.value }))}
                onBlur={(e) => handlePhantomBlur('target_reps', e.target.value)}
                placeholder="—"
                className="flex-1 min-w-0 px-2 py-1.5 bg-slate-800 rounded-lg text-center text-sm text-gray-400 placeholder-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:text-white"
              />

              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                value={phantom.target_weight}
                onChange={(e) => setPhantom((p) => ({ ...p, target_weight: e.target.value }))}
                onBlur={(e) => handlePhantomBlur('target_weight', e.target.value)}
                placeholder="—"
                className="flex-1 min-w-0 px-2 py-1.5 bg-slate-800 rounded-lg text-center text-sm text-gray-400 placeholder-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:text-white"
              />

              {showDuration && (
                <input
                  type="number"
                  inputMode="numeric"
                  value={phantom.target_duration_sec}
                  onChange={(e) => setPhantom((p) => ({ ...p, target_duration_sec: e.target.value }))}
                  onBlur={(e) => handlePhantomBlur('target_duration_sec', e.target.value)}
                  placeholder="с"
                  className="w-14 px-1.5 py-1.5 bg-slate-800 rounded-lg text-center text-sm text-cyan-300 placeholder-gray-700 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
              )}

              <button
                onClick={() => setPhantom((p) => ({ ...p, is_warmup: !p.is_warmup }))}
                className={`w-7 h-7 rounded-lg text-sm transition flex-shrink-0 ${
                  phantom.is_warmup
                    ? 'bg-amber-500/30 text-amber-400'
                    : 'bg-slate-800 text-gray-700 hover:text-amber-400'
                }`}
              >
                🔥
              </button>

              <div className="w-6 flex justify-center">
                {savingPhantom && (
                  <div className="w-3.5 h-3.5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                )}
              </div>
            </div>
          )}

          {sets.length === 0 && readOnly && (
            <p className="text-xs text-gray-600 text-center py-1">Підходи не задані</p>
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
