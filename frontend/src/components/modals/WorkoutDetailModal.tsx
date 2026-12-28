import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { WorkoutDay, WorkoutExercise } from '../../types';
import { BottomSheet } from './BottomSheet';
import { ExerciseSelectorModal } from './ExerciseSelectorModal';
import { InlineSetsEditor } from './InlineSetsEditor';

interface WorkoutDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  workoutDay: WorkoutDay | null;
  onUpdate?: () => void;
  onDeleted?: () => void;
  isNewlyCreated?: boolean;
  initialDefaultTitle?: string;
  zIndex?: number;
  readOnly?: boolean;
}

export const WorkoutDetailModal: React.FC<WorkoutDetailModalProps> = ({
  isOpen,
  onClose,
  workoutDay,
  onUpdate,
  onDeleted,
  isNewlyCreated = false,
  initialDefaultTitle = '',
  zIndex = 150,
  readOnly = false,
}) => {
  const [dayDetail, setDayDetail] = useState<WorkoutDay | null>(null);
  const [loading, setLoading] = useState(false);
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dragSource = useRef<WorkoutExercise | null>(null);
  const [draggingOverId, setDraggingOverId] = useState<number | null>(null);

  const loadDetail = async (isBackground = false) => {
    if (!workoutDay) return;
    if (!isBackground) setLoading(true);
    try {
      const data = await api.getWorkoutDay(workoutDay.id);
      setDayDetail(data);
      if (!isBackground) {
        setTitle(data.title || '');
        setDescription(data.description || '');
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && workoutDay) {
      setTitle(workoutDay.title || '');
      setDescription(workoutDay.description || '');
      setConfirmDelete(false);
      loadDetail();
    } else {
      setDayDetail(null);
      setConfirmDelete(false);
    }
  }, [isOpen, workoutDay?.id]);

  const exercises = dayDetail?.exercises || [];

  const handleSaveMeta = async () => {
    if (!dayDetail || readOnly) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setTitle(dayDetail.title);
      return;
    }
    const nextDesc = description.trim() || null;
    if (trimmedTitle === dayDetail.title && nextDesc === (dayDetail.description || null)) return;
    try {
      const updated = await api.updateWorkoutDay(dayDetail.id, {
        title: trimmedTitle,
        description: nextDesc,
      });
      setDayDetail((prev) =>
        prev ? { ...prev, title: updated.title, description: updated.description } : prev
      );
      onUpdate?.();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleClose = async () => {
    if (isSelectorOpen) return;
    if (workoutDay && isNewlyCreated && !readOnly) {
      const unchangedTitle = title.trim() === (initialDefaultTitle || workoutDay.title).trim();
      const emptyDesc = !description.trim();
      if (exercises.length === 0 && unchangedTitle && emptyDesc) {
        try {
          await api.deleteWorkoutDay(workoutDay.id);
          onUpdate?.();
        } catch {
          /* ignore */
        }
        onClose();
        return;
      }
    }
    await handleSaveMeta();
    onClose();
  };

  const handleDeleteWorkout = async () => {
    if (!dayDetail || readOnly) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      deleteTimerRef.current = setTimeout(() => setConfirmDelete(false), 3500);
      return;
    }
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    try {
      await api.deleteWorkoutDay(dayDetail.id);
      onDeleted?.();
      onUpdate?.();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleAddExercises = async (exerciseIds: number[]) => {
    if (!dayDetail) return;
    for (const exId of exerciseIds) {
      await api.addExerciseToDay(dayDetail.id, { exercise_id: exId, with_initial_set: true });
    }
    await loadDetail(true);
    onUpdate?.();
  };

  const handleRemoveExercise = async (weId: number) => {
    if (!dayDetail) return;
    await api.removeExerciseFromDay(dayDetail.id, weId);
    await loadDetail(true);
    onUpdate?.();
  };

  const handleDragStart = (we: WorkoutExercise, e: React.DragEvent) => {
    dragSource.current = we;
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (we: WorkoutExercise, _e: React.DragEvent) => {
    if (dragSource.current && dragSource.current.id !== we.id) {
      setDraggingOverId(we.id);
    }
  };

  const handleDrop = async (targetWe: WorkoutExercise) => {
    setDraggingOverId(null);
    if (!dragSource.current || !dayDetail) return;
    if (dragSource.current.id === targetWe.id) return;

    const list = [...(dayDetail.exercises || [])];
    const srcIdx = list.findIndex((e) => e.id === dragSource.current!.id);
    const tgtIdx = list.findIndex((e) => e.id === targetWe.id);
    if (srcIdx === -1 || tgtIdx === -1) return;

    const [moved] = list.splice(srcIdx, 1);
    list.splice(tgtIdx, 0, moved);

    const order = list.map((e, pos) => ({ we_id: e.id, position: pos + 1 }));

    setDayDetail({ ...dayDetail, exercises: list });
    dragSource.current = null;

    try {
      await api.reorderExercisesInDay(dayDetail.id, order);
      onUpdate?.();
    } catch (err) {
      console.error(err);
      await loadDetail(true);
    }
  };

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={handleClose}
        fullHeight
        hideCloseButton
        title={readOnly ? workoutDay?.title || 'Тренування' : title || 'Тренування'}
        titleNode={
          !readOnly ? (
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={handleSaveMeta}
              placeholder="Назва тренування..."
              className="w-full bg-transparent text-base font-bold text-white placeholder-gray-500 focus:outline-none border-b border-transparent focus:border-blue-500 pb-0.5 transition"
            />
          ) : undefined
        }
        zIndex={zIndex}
      >
        <div className="p-4 space-y-3 pb-10">
          {!readOnly ? (
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={handleSaveMeta}
              placeholder="Опис тренування (необов'язково)..."
              rows={2}
              className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-2xl text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500 transition resize-none"
            />
          ) : (
            dayDetail?.description && (
              <p className="text-sm text-gray-400 bg-slate-900 p-3 rounded-2xl border border-slate-800">
                {dayDetail.description}
              </p>
            )
          )}

          {loading && (
            <div className="flex justify-center py-12">
              <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {!loading && exercises.length === 0 && (
            <div className="flex flex-col items-center py-10 text-center">
              <div className="text-5xl mb-3">🏋️‍♂️</div>
              <p className="text-gray-400 font-semibold mb-1">Вправ ще немає</p>
              <p className="text-gray-600 text-sm">Додайте вправи нижче</p>
            </div>
          )}

          {!loading &&
            exercises.map((we) => (
              <div key={we.id}>
                <InlineSetsEditor
                  workoutExercise={we}
                  dayId={dayDetail!.id}
                  onUpdate={() => loadDetail(true)}
                  readOnly={readOnly}
                  onDragStart={readOnly ? undefined : handleDragStart}
                  onDragOver={readOnly ? undefined : handleDragOver}
                  onDrop={readOnly ? undefined : handleDrop}
                  isDraggingOver={draggingOverId === we.id}
                />
                {!readOnly && (
                  <div className="flex justify-end mt-1">
                    <RemoveExerciseButton onRemove={() => handleRemoveExercise(we.id)} />
                  </div>
                )}
              </div>
            ))}

          {!readOnly && (
            <>
              <button
                onClick={() => setIsSelectorOpen(true)}
                className="w-full py-3 rounded-2xl text-sm font-bold text-emerald-400 border border-dashed border-emerald-800 hover:bg-emerald-900/20 transition flex items-center justify-center gap-2 mt-2"
              >
                <span className="text-lg">+</span>
                Додати вправу
              </button>

              <button
                onClick={handleDeleteWorkout}
                className={`w-full py-2.5 rounded-2xl font-bold text-xs transition border mt-4 ${
                  confirmDelete
                    ? 'bg-red-600 border-red-500 text-white'
                    : 'bg-transparent border-slate-800 text-gray-500 hover:border-red-900 hover:text-red-400'
                }`}
              >
                {confirmDelete ? '⚠️ Підтвердити видалення' : '🗑 Видалити тренування'}
              </button>
            </>
          )}
        </div>
      </BottomSheet>

      <ExerciseSelectorModal
        isOpen={isSelectorOpen}
        onClose={() => setIsSelectorOpen(false)}
        onAddExercises={handleAddExercises}
        zIndex={zIndex + 50}
      />
    </>
  );
};

const RemoveExerciseButton: React.FC<{ onRemove: () => void }> = ({ onRemove }) => {
  const [confirm, setConfirm] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleClick = () => {
    if (!confirm) {
      setConfirm(true);
      timer.current = setTimeout(() => setConfirm(false), 3000);
    } else {
      if (timer.current) clearTimeout(timer.current);
      onRemove();
    }
  };

  return (
    <button
      onClick={handleClick}
      className={`text-xs px-3 py-1 rounded-lg transition ${
        confirm
          ? 'bg-red-600/20 text-red-400 border border-red-800'
          : 'text-gray-600 hover:text-red-400'
      }`}
    >
      {confirm ? '⚠️ Підтвердити видалення' : 'Видалити вправу'}
    </button>
  );
};
