import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Calendar,
  Check,
  ClipboardList,
  Dumbbell,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import { Exercise, WorkoutDay, WorkoutExercise } from '../../types';
import { computeWorkoutMuscleLoad, estimateWorkoutMinutes } from '../../utils/workoutLoad';
import { toast } from '../ui/ToastProvider';
import { ReadOnlyExerciseCard } from '../workouts/ReadOnlyExerciseCard';
import { WorkoutMuscleTab } from '../workouts/WorkoutMuscleTab';
import { BottomSheet } from './BottomSheet';
import { ExerciseInfoModal } from './ExerciseInfoModal';
import { ExerciseSelectorModal } from './ExerciseSelectorModal';
import { InlineSetsEditor } from './InlineSetsEditor';
import { PopupModal } from './PopupModal';
import { ScheduleTemplateModal } from './ScheduleTemplateModal';

interface WorkoutDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  workoutDay: WorkoutDay | null;
  onUpdate?: () => void;
  onDeleted?: () => void;
  onScheduled?: (sessionId: number) => void;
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
  onScheduled,
  isNewlyCreated = false,
  initialDefaultTitle = '',
  zIndex = 150,
  readOnly = false,
}) => {
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe, enabled: isOpen });
  const { data: muscleGroups = [] } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });

  const [dayDetail, setDayDetail] = useState<WorkoutDay | null>(null);
  const [loading, setLoading] = useState(false);

  const [mode, setMode] = useState<'view' | 'edit'>(isNewlyCreated ? 'edit' : 'view');
  const [viewTab, setViewTab] = useState<'exercises' | 'muscles'>('exercises');

  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);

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
      setMode(!readOnly && isNewlyCreated ? 'edit' : 'view');
      setViewTab('exercises');
      setIsMenuOpen(false);
      setIsScheduleOpen(false);
      setInfoExercise(null);
      loadDetail();
    } else {
      setDayDetail(null);
      setConfirmDelete(false);
    }
  }, [isOpen, workoutDay?.id, isNewlyCreated, readOnly]);

  const exercises = dayDetail?.exercises || [];

  const loadSummary = useMemo(
    () =>
      computeWorkoutMuscleLoad(exercises, muscleGroups, {
        mode: 'weighted',
        setsScope: 'planned',
      }),
    [exercises, muscleGroups]
  );

  const estimatedMinutes = useMemo(() => estimateWorkoutMinutes(exercises, 90), [exercises]);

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
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleSwitchToView = async () => {
    await handleSaveMeta();
    setMode('view');
  };

  const handleClose = async () => {
    if (isSelectorOpen || !!infoExercise || isScheduleOpen || isMenuOpen) return;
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
      setIsMenuOpen(false);
      onDeleted?.();
      onUpdate?.();
      onClose();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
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

  const isEdit = mode === 'edit' && !readOnly;

  const headerCenter = (
    <div className="flex items-center gap-1.5">
      {isEdit ? (
        <button
          type="button"
          onClick={handleSwitchToView}
          className="px-3 py-1.5 rounded-lg bg-primary hover:opacity-90 text-on-primary text-xs font-semibold transition inline-flex items-center gap-1"
        >
          <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
          <span>Готово</span>
        </button>
      ) : (
        <>
          {!readOnly && (
            <button
              type="button"
              onClick={() => setMode('edit')}
              className="h-8 w-8 rounded-lg bg-surface-elevated hover:border-outline-strong border border-outline flex items-center justify-center text-on-surface-muted hover:text-primary transition"
              aria-label="Редагувати тренування"
              title="Редагувати"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
          {!readOnly && dayDetail && (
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
        </>
      )}
    </div>
  );

  const footer =
    !isEdit && !readOnly && dayDetail && exercises.length > 0 ? (
      <button
        type="button"
        onClick={() => setIsScheduleOpen(true)}
        className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition inline-flex items-center justify-center gap-2"
      >
        <Calendar className="h-4 w-4" strokeWidth={1.75} />
        <span>Запланувати тренування</span>
      </button>
    ) : undefined;

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={handleClose}
        fullHeight
        hideCloseButton
        title={isEdit ? title || 'Тренування' : dayDetail?.title || workoutDay?.title || 'Тренування'}
        titleNode={
          isEdit ? (
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={handleSaveMeta}
              placeholder="Назва тренування..."
              className="w-full bg-transparent text-headline-md-mobile font-semibold text-on-surface placeholder:text-on-surface-dim focus:outline-none border-b border-transparent focus:border-primary pb-0.5 transition"
            />
          ) : undefined
        }
        headerCenter={headerCenter}
        footer={footer}
        zIndex={zIndex}
      >
        {isEdit ? (
          <div className="p-4 space-y-3 pb-10">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={handleSaveMeta}
              placeholder="Опис тренування (необов'язково)..."
              rows={2}
              className="w-full px-3.5 py-2.5 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition resize-none"
            />

            {loading && (
              <div className="flex justify-center py-12">
                <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            )}

            {!loading && exercises.length === 0 && (
              <div className="flex flex-col items-center py-10 text-center space-y-2.5">
                <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                  <Dumbbell className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <p className="text-on-surface font-medium text-sm">Вправ ще немає</p>
                <p className="text-on-surface-subtle text-xs">Додайте вправи нижче</p>
              </div>
            )}

            {!loading &&
              exercises.map((we) => (
                <div key={we.id}>
                  <InlineSetsEditor
                    workoutExercise={we}
                    dayId={dayDetail!.id}
                    onUpdate={() => loadDetail(true)}
                    readOnly={false}
                    onDragStart={handleDragStart}
                    onDragOver={handleDragOver}
                    onDrop={handleDrop}
                    isDraggingOver={draggingOverId === we.id}
                  />
                  <div className="flex justify-end mt-1">
                    <RemoveExerciseButton onRemove={() => handleRemoveExercise(we.id)} />
                  </div>
                </div>
              ))}

            <button
              type="button"
              onClick={() => setIsSelectorOpen(true)}
              className="w-full py-3 rounded-xl text-sm font-semibold text-on-surface border border-dashed border-outline-strong bg-surface hover:border-primary/50 hover:text-primary transition flex items-center justify-center gap-1.5 mt-2"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              <span>Додати вправу</span>
            </button>

            <button
              type="button"
              onClick={handleDeleteWorkout}
              className={`w-full py-2.5 rounded-xl font-semibold text-xs transition border mt-4 inline-flex items-center justify-center gap-1.5 ${
                confirmDelete
                  ? 'bg-danger/20 border-danger/55 text-danger'
                  : 'bg-danger/8 border-danger/30 text-danger hover:bg-danger/15'
              }`}
            >
              {confirmDelete ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Підтвердити видалення</span>
                </>
              ) : (
                <>
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Видалити тренування</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <>
            {/* Мета + вкладки у режимі перегляду */}
            <div className="px-4 pt-3 pb-2 bg-surface-card/95 backdrop-blur-md sticky top-0 z-10 border-b border-outline space-y-2.5">
              {(dayDetail?.description || !loading) && (
                <div className="space-y-1">
                  {dayDetail?.description && (
                    <p className="text-xs text-on-surface-muted leading-relaxed whitespace-pre-wrap">
                      {dayDetail.description}
                    </p>
                  )}
                  <p className="font-mono text-[11px] text-on-surface-subtle tabular-nums">
                    {exercises.length} вправ · {loadSummary.totalWorkingSets} роб. підх.
                    {estimatedMinutes > 0 ? ` · ~${estimatedMinutes} хв` : ''}
                  </p>
                </div>
              )}

              <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1">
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
            </div>

            {loading ? (
              <div className="flex justify-center py-12">
                <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            ) : viewTab === 'exercises' ? (
              <div className="p-4 space-y-3 pb-8">
                {exercises.length === 0 ? (
                  <div className="flex flex-col items-center py-12 text-center space-y-3">
                    <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                      <ClipboardList className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                    </div>
                    <p className="text-sm text-on-surface-muted font-medium">
                      У шаблоні ще немає вправ
                    </p>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => setMode('edit')}
                        className="mt-1 px-5 py-2 rounded-xl bg-primary hover:opacity-90 text-xs font-semibold text-on-primary transition inline-flex items-center gap-1.5"
                      >
                        <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Додати вправи</span>
                      </button>
                    )}
                  </div>
                ) : (
                  exercises.map((we) => (
                    <ReadOnlyExerciseCard
                      key={we.id}
                      exercise={we.exercise}
                      note={we.note}
                      sets={we.sets}
                      mode="template"
                      onInfoOpen={(ex) => ex && setInfoExercise(ex)}
                    />
                  ))
                )}
              </div>
            ) : (
              <div className="p-4 pb-8">
                <WorkoutMuscleTab
                  exercises={exercises}
                  muscleGroups={muscleGroups}
                  setsScope="planned"
                  subtitle="Розподіл навантаження за шаблоном"
                />
              </div>
            )}
          </>
        )}
      </BottomSheet>

      <PopupModal
        isOpen={isMenuOpen}
        onClose={() => {
          setIsMenuOpen(false);
          setConfirmDelete(false);
        }}
        title="Дії з тренуванням"
        zIndex={zIndex + 40}
      >
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setIsMenuOpen(false);
              setIsScheduleOpen(true);
            }}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
          >
            <Calendar className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
            <span>Запланувати тренування</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsMenuOpen(false);
              setMode('edit');
            }}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
          >
            <Pencil className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
            <span>Редагувати шаблон</span>
          </button>

          <div className="h-px bg-outline my-1" />

          <button
            type="button"
            onClick={handleDeleteWorkout}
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
            <span>{confirmDelete ? 'Натисніть ще раз — видалити' : 'Видалити тренування'}</span>
          </button>
        </div>
      </PopupModal>

      <ScheduleTemplateModal
        isOpen={isScheduleOpen}
        onClose={() => setIsScheduleOpen(false)}
        workoutDay={dayDetail}
        onScheduled={(sessionId) => {
          onScheduled?.(sessionId);
        }}
        zIndex={zIndex + 50}
      />

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        myUserId={me?.id}
        zIndex={zIndex + 60}
      />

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
      type="button"
      onClick={handleClick}
      className={`text-xs px-3 py-1 rounded-lg transition border inline-flex items-center gap-1 ${
        confirm
          ? 'bg-danger/12 text-danger border-danger/35 font-medium'
          : 'border-transparent text-on-surface-dim hover:text-danger'
      }`}
    >
      {confirm ? (
        <>
          <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
          <span>Підтвердити видалення</span>
        </>
      ) : (
        'Видалити вправу'
      )}
    </button>
  );
};
