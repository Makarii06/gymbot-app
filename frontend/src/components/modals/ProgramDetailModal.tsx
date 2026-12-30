import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  ClipboardList,
  Copy,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../../api';
import { Exercise, WorkoutDay, WorkoutExercise, WorkoutProgram } from '../../types';
import { getNextDefaultTitle } from '../../utils/naming';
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

interface ProgramDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  program: WorkoutProgram | null;
  onUpdate?: () => void;
  onScheduled?: (sessionId: number) => void;
  isNewlyCreated?: boolean;
  initialDefaultTitle?: string;
  zIndex?: number;
}

export const ProgramDetailModal: React.FC<ProgramDetailModalProps> = ({
  isOpen,
  onClose,
  program,
  onUpdate,
  onScheduled,
  isNewlyCreated = false,
  initialDefaultTitle = '',
  zIndex = 120,
}) => {
  const queryClient = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe, enabled: isOpen });
  const { data: students = [] } = useQuery({
    queryKey: ['my-students'],
    queryFn: api.getMyStudents,
    enabled: isOpen && !!me?.is_trainer,
  });
  const { data: muscleGroups = [] } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });

  const [mode, setMode] = useState<'view' | 'edit'>(isNewlyCreated ? 'edit' : 'view');
  const [viewTab, setViewTab] = useState<'days' | 'muscles'>('days');
  const [showDayMuscles, setShowDayMuscles] = useState(false);

  const [programTitle, setProgramTitle] = useState('');
  const [programDesc, setProgramDesc] = useState('');
  const [assignedStudentId, setAssignedStudentId] = useState<number | null>(null);
  const [isCloning, setIsCloning] = useState(false);
  const [programDays, setProgramDays] = useState<WorkoutDay[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const tabScrollRef = useRef<HTMLDivElement>(null);

  const [dayTitle, setDayTitle] = useState('');
  const [dayDesc, setDayDesc] = useState('');

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [scheduleDay, setScheduleDay] = useState<WorkoutDay | null>(null);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);

  const [isGalleryPickerOpen, setIsGalleryPickerOpen] = useState(false);
  const [galleryDays, setGalleryDays] = useState<WorkoutDay[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [isCopying, setIsCopying] = useState(false);
  const [isAddingDay, setIsAddingDay] = useState(false);

  const [confirmRemoveTabId, setConfirmRemoveTabId] = useState<number | null>(null);
  const confirmTabTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [confirmDeleteProgram, setConfirmDeleteProgram] = useState(false);
  const deleteProgramTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isExerciseSelectorOpen, setIsExerciseSelectorOpen] = useState(false);
  const dragSource = useRef<WorkoutExercise | null>(null);
  const [draggingOverId, setDraggingOverId] = useState<number | null>(null);

  const loadProgramDays = async (isBackground = false) => {
    if (!program) return;
    if (!isBackground) setLoading(true);
    try {
      const data = await api.getProgramDays(program.id);
      setProgramDays(data);
    } catch (e) {
      console.error(e);
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && program) {
      setProgramTitle(program.title || '');
      setProgramDesc(program.description || '');
      setAssignedStudentId(program.assigned_student_id ?? null);
      setConfirmDeleteProgram(false);
      setActiveTabIdx(0);
      setMode(isNewlyCreated ? 'edit' : 'view');
      setViewTab('days');
      setShowDayMuscles(false);
      setIsMenuOpen(false);
      setScheduleDay(null);
      setInfoExercise(null);
      loadProgramDays();
    } else {
      setProgramDays([]);
      setAssignedStudentId(null);
      setConfirmDeleteProgram(false);
    }
  }, [isOpen, program?.id, isNewlyCreated]);

  const activeDay = programDays[activeTabIdx];
  const activeDayId = activeDay?.id;
  const exercises = activeDay?.exercises || [];

  useEffect(() => {
    setDayTitle(activeDay?.title || '');
    setDayDesc(activeDay?.description || '');
    setShowDayMuscles(false);
  }, [activeDay?.id, activeDay?.title, activeDay?.description]);

  const allProgramExercises = useMemo(
    () => programDays.flatMap((d) => d.exercises || []),
    [programDays]
  );

  const programLoad = useMemo(
    () =>
      computeWorkoutMuscleLoad(allProgramExercises, muscleGroups, {
        mode: 'weighted',
        setsScope: 'planned',
      }),
    [allProgramExercises, muscleGroups]
  );

  const activeDayLoad = useMemo(
    () =>
      computeWorkoutMuscleLoad(exercises, muscleGroups, {
        mode: 'weighted',
        setsScope: 'planned',
      }),
    [exercises, muscleGroups]
  );

  const activeDayMinutes = useMemo(() => estimateWorkoutMinutes(exercises, 90), [exercises]);

  const assignedStudentName = useMemo(() => {
    if (assignedStudentId == null) return program?.assigned_student_name || null;
    const found = students.find((s) => s.student_id === assignedStudentId);
    return found?.user_info.full_name || program?.assigned_student_name || null;
  }, [assignedStudentId, students, program?.assigned_student_name]);

  const handleAssignStudent = async (nextId: number | null) => {
    if (!program) return;
    setAssignedStudentId(nextId);
    try {
      await api.updateProgram(program.id, { assigned_student_id: nextId });
      queryClient.invalidateQueries({ queryKey: ['programs'] });
      onUpdate?.();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
      setAssignedStudentId(program.assigned_student_id ?? null);
    }
  };

  const handleCloneProgram = async () => {
    if (!program || isCloning) return;
    setIsCloning(true);
    try {
      const cloned = await api.cloneProgram(program.id, {
        title: `${programTitle.trim() || program.title} (копія)`,
        assigned_student_id: assignedStudentId,
      });
      queryClient.invalidateQueries({ queryKey: ['programs'] });
      setIsMenuOpen(false);
      onUpdate?.();
      toast.success(`Створено копію: «${cloned.title}»`);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsCloning(false);
    }
  };

  const handleSaveProgramMeta = async () => {
    if (!program) return;
    const trimmed = programTitle.trim();
    if (!trimmed) {
      setProgramTitle(program.title);
      return;
    }
    const nextDesc = programDesc.trim() || null;
    if (trimmed === program.title && nextDesc === (program.description || null)) return;
    try {
      await api.updateProgram(program.id, { title: trimmed, description: nextDesc });
      onUpdate?.();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleSaveDayMeta = async () => {
    if (!activeDay) return;
    const trimmed = dayTitle.trim();
    if (!trimmed) {
      setDayTitle(activeDay.title);
      return;
    }
    const nextDesc = dayDesc.trim() || null;
    if (trimmed === activeDay.title && nextDesc === (activeDay.description || null)) return;
    try {
      await api.updateWorkoutDay(activeDay.id, { title: trimmed, description: nextDesc });
      setProgramDays((prev) =>
        prev.map((d) =>
          d.id === activeDay.id ? { ...d, title: trimmed, description: nextDesc } : d
        )
      );
      onUpdate?.();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleSwitchToView = async () => {
    await handleSaveProgramMeta();
    await handleSaveDayMeta();
    setMode('view');
  };

  const handleClose = async () => {
    if (
      isExerciseSelectorOpen ||
      isGalleryPickerOpen ||
      isMenuOpen ||
      !!scheduleDay ||
      !!infoExercise
    ) {
      return;
    }
    if (program && isNewlyCreated) {
      const unchangedTitle = programTitle.trim() === (initialDefaultTitle || program.title).trim();
      const emptyDesc = !programDesc.trim();
      if (programDays.length === 0 && unchangedTitle && emptyDesc) {
        try {
          await api.deleteProgram(program.id);
          onUpdate?.();
        } catch {
          /* ignore */
        }
        onClose();
        return;
      }
    }
    await handleSaveProgramMeta();
    await handleSaveDayMeta();
    onClose();
  };

  const handleDeleteProgram = async () => {
    if (!program) return;
    if (!confirmDeleteProgram) {
      setConfirmDeleteProgram(true);
      deleteProgramTimer.current = setTimeout(() => setConfirmDeleteProgram(false), 3500);
      return;
    }
    if (deleteProgramTimer.current) clearTimeout(deleteProgramTimer.current);
    try {
      await api.deleteProgram(program.id);
      setIsMenuOpen(false);
      onUpdate?.();
      onClose();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleAddDayInstant = async () => {
    if (!program || isAddingDay) return;
    setIsAddingDay(true);
    try {
      const defaultTitle = getNextDefaultTitle(
        programDays.map((d) => d.title),
        'Тренування'
      );
      const created = await api.addNewDayToProgram(program.id, { title: defaultTitle });
      setProgramDays((prev) => {
        const next = [...prev, created];
        setActiveTabIdx(next.length - 1);
        return next;
      });
      onUpdate?.();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsAddingDay(false);
    }
  };

  const openGalleryPicker = async () => {
    setIsGalleryPickerOpen(true);
    setLoadingGallery(true);
    try {
      const data = await api.getWorkoutDays(false);
      setGalleryDays(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingGallery(false);
    }
  };

  const handleCopyFromGallery = async (galleryDayId: number) => {
    if (!activeDayId || isCopying) return;
    setIsCopying(true);
    try {
      const updated = await api.copyWorkoutDayFrom(activeDayId, galleryDayId);
      setProgramDays((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setIsGalleryPickerOpen(false);
      onUpdate?.();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsCopying(false);
    }
  };

  const handleTabXClick = async (dayId: number) => {
    if (!program) return;
    if (confirmRemoveTabId !== dayId) {
      if (confirmTabTimer.current) clearTimeout(confirmTabTimer.current);
      setConfirmRemoveTabId(dayId);
      confirmTabTimer.current = setTimeout(() => setConfirmRemoveTabId(null), 3000);
      return;
    }
    if (confirmTabTimer.current) clearTimeout(confirmTabTimer.current);
    setConfirmRemoveTabId(null);
    try {
      await api.removeDayFromProgram(program.id, dayId);
      const remaining = programDays.filter((d) => d.id !== dayId);
      setProgramDays(remaining);
      setActiveTabIdx((prev) => Math.max(0, Math.min(prev, remaining.length - 1)));
      onUpdate?.();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleAddExercises = async (exerciseIds: number[]) => {
    if (!activeDayId) return;
    for (const exId of exerciseIds) {
      await api.addExerciseToDay(activeDayId, { exercise_id: exId, with_initial_set: true });
    }
    await loadProgramDays(true);
    onUpdate?.();
  };

  const handleRemoveExercise = async (weId: number) => {
    if (!activeDayId) return;
    await api.removeExerciseFromDay(activeDayId, weId);
    await loadProgramDays(true);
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
    if (!dragSource.current || !activeDayId) return;
    if (dragSource.current.id === targetWe.id) return;

    const exList = [...exercises];
    const srcIdx = exList.findIndex((e) => e.id === dragSource.current!.id);
    const tgtIdx = exList.findIndex((e) => e.id === targetWe.id);
    if (srcIdx === -1 || tgtIdx === -1) return;

    const [moved] = exList.splice(srcIdx, 1);
    exList.splice(tgtIdx, 0, moved);

    const order = exList.map((e, pos) => ({ we_id: e.id, position: pos + 1 }));
    dragSource.current = null;

    setProgramDays((prev) =>
      prev.map((d, i) => (i === activeTabIdx ? { ...d, exercises: exList } : d))
    );

    try {
      await api.reorderExercisesInDay(activeDayId, order);
      onUpdate?.();
    } catch (err) {
      console.error(err);
      await loadProgramDays(true);
    }
  };

  const isEdit = mode === 'edit';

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
          <button
            type="button"
            onClick={() => setMode('edit')}
            className="h-8 w-8 rounded-lg bg-surface-elevated hover:border-outline-strong border border-outline flex items-center justify-center text-on-surface-muted hover:text-primary transition"
            aria-label="Редагувати програму"
            title="Редагувати"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmDeleteProgram(false);
              setIsMenuOpen(true);
            }}
            className="h-8 w-8 rounded-lg bg-surface-elevated hover:border-outline-strong border border-outline flex items-center justify-center text-on-surface-muted hover:text-primary transition"
            aria-label="Меню дій"
            title="Дії"
          >
            <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </>
      )}
    </div>
  );

  const footer =
    !isEdit && viewTab === 'days' && activeDay && exercises.length > 0 ? (
      <button
        type="button"
        onClick={() => setScheduleDay(activeDay)}
        className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition inline-flex items-center justify-center gap-2"
      >
        <Calendar className="h-4 w-4" strokeWidth={1.75} />
        <span>Запланувати цей день</span>
      </button>
    ) : undefined;

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={handleClose}
        fullHeight
        hideCloseButton
        title={programTitle || 'Програма'}
        titleNode={
          isEdit ? (
            <input
              type="text"
              value={programTitle}
              onChange={(e) => setProgramTitle(e.target.value)}
              onBlur={handleSaveProgramMeta}
              placeholder="Назва програми..."
              className="w-full bg-transparent text-headline-md-mobile font-semibold text-on-surface placeholder:text-on-surface-dim focus:outline-none border-b border-transparent focus:border-primary pb-0.5 transition"
            />
          ) : undefined
        }
        headerCenter={headerCenter}
        footer={footer}
        zIndex={zIndex}
      >
        {isEdit ? (
          <>
            <div className="px-4 pt-3 pb-2 bg-surface-card space-y-2">
              <textarea
                value={programDesc}
                onChange={(e) => setProgramDesc(e.target.value)}
                onBlur={handleSaveProgramMeta}
                placeholder="Опис програми (необов'язково)..."
                rows={1}
                className="w-full px-3.5 py-2 bg-surface border border-outline rounded-xl text-xs text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition resize-none"
              />
              {me?.is_trainer && (
                <div className="flex items-center gap-2">
                  <select
                    value={assignedStudentId ?? ''}
                    onChange={(e) =>
                      handleAssignStudent(e.target.value === '' ? null : Number(e.target.value))
                    }
                    className="flex-1 min-w-0 px-3 py-1.5 bg-surface border border-outline rounded-xl text-xs text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="">Особиста / загальний шаблон</option>
                    {students.map((st) => (
                      <option key={st.student_id} value={st.student_id}>
                        Учень: {st.user_info.full_name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleCloneProgram}
                    disabled={isCloning}
                    className="flex-shrink-0 px-2.5 py-1.5 bg-surface-elevated hover:border-outline-strong border border-outline rounded-xl text-[11px] font-medium text-on-surface transition disabled:opacity-50 inline-flex items-center gap-1"
                    title="Створити копію програми"
                  >
                    {isCloning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-on-surface-muted" strokeWidth={1.5} />
                        <span>Копія</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            <div className="border-b border-outline bg-surface-card sticky top-0 z-10">
              <div
                ref={tabScrollRef}
                data-vaul-no-drag
                className="flex overflow-x-auto scrollbar-none px-4 pt-1 pb-0 gap-1"
              >
                {programDays.map((day, idx) => {
                  const isActive = activeTabIdx === idx;
                  const isConfirm = confirmRemoveTabId === day.id;

                  return (
                    <div
                      key={day.id}
                      className={`flex-shrink-0 flex items-center gap-1 px-3 py-2 rounded-t-xl text-xs font-medium whitespace-nowrap border-b-2 transition ${
                        isActive
                          ? isConfirm
                            ? 'bg-danger/12 border-danger text-danger'
                            : 'bg-surface border-primary text-on-surface font-semibold'
                          : 'bg-transparent border-transparent text-on-surface-subtle hover:text-on-surface'
                      }`}
                    >
                      <button type="button" onClick={() => setActiveTabIdx(idx)}>
                        {day.title || `Тренування ${idx + 1}`}
                      </button>
                      {isActive && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTabXClick(day.id);
                          }}
                          className={`w-4 h-4 flex items-center justify-center rounded-full text-[10px] transition ${
                            isConfirm
                              ? 'bg-danger text-on-surface'
                              : 'text-on-surface-subtle hover:text-danger hover:bg-danger/15'
                          }`}
                          aria-label={isConfirm ? 'Підтвердити видалення дня' : 'Видалити день'}
                        >
                          {isConfirm ? '!' : <X className="h-3 w-3" strokeWidth={2} />}
                        </button>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={handleAddDayInstant}
                  disabled={isAddingDay}
                  className="flex-shrink-0 px-3 py-2 rounded-t-xl text-xs font-medium whitespace-nowrap border-b-2 border-transparent text-on-surface-muted hover:text-primary hover:bg-surface-elevated/50 transition disabled:opacity-50 inline-flex items-center gap-1"
                >
                  {isAddingDay ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Тренування</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3 pb-10">
              {loading && (
                <div className="flex justify-center py-16">
                  <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                </div>
              )}

              {!loading && programDays.length === 0 && (
                <div className="flex flex-col items-center py-12 text-center space-y-3">
                  <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                    <Calendar className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                  </div>
                  <p className="text-on-surface-muted font-medium text-sm">Тренувань ще немає</p>
                  <button
                    type="button"
                    onClick={handleAddDayInstant}
                    disabled={isAddingDay}
                    className="px-5 py-2.5 bg-primary hover:opacity-90 text-on-primary rounded-xl text-sm font-semibold transition inline-flex items-center gap-1.5"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2} />
                    <span>Додати тренування</span>
                  </button>
                </div>
              )}

              {!loading && activeDay && (
                <>
                  {confirmRemoveTabId === activeDay.id && (
                    <div className="bg-danger/10 border border-danger/35 rounded-xl p-3 text-center text-xs text-danger inline-flex items-center justify-center gap-1.5 w-full">
                      <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" strokeWidth={1.75} />
                      <span>Натисніть ще раз щоб видалити тренування</span>
                    </div>
                  )}

                  <div className="bg-surface border border-outline rounded-2xl p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={dayTitle}
                        onChange={(e) => setDayTitle(e.target.value)}
                        onBlur={handleSaveDayMeta}
                        placeholder="Назва тренування..."
                        className="flex-1 min-w-0 px-3 py-2 bg-surface-card border border-outline rounded-xl text-sm font-semibold text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition"
                      />
                      <button
                        type="button"
                        onClick={openGalleryPicker}
                        className="flex-shrink-0 px-3 py-2 bg-surface-elevated hover:border-outline-strong border border-outline rounded-xl text-xs font-medium text-on-surface transition whitespace-nowrap inline-flex items-center gap-1.5"
                      >
                        <BookOpen className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
                        <span>З галереї</span>
                      </button>
                    </div>
                    <textarea
                      value={dayDesc}
                      onChange={(e) => setDayDesc(e.target.value)}
                      onBlur={handleSaveDayMeta}
                      placeholder="Опис дня (необов'язково)..."
                      rows={2}
                      className="w-full px-3 py-2 bg-surface-card border border-outline rounded-xl text-xs text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition resize-none"
                    />
                  </div>

                  {exercises.length === 0 ? (
                    <div className="border border-dashed border-outline-strong rounded-2xl p-6 text-center">
                      <p className="text-on-surface-subtle text-sm">
                        Вправ немає — додайте нижче або скопіюйте з галереї
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {exercises.map((we) => (
                        <div key={we.id}>
                          <InlineSetsEditor
                            workoutExercise={we}
                            dayId={activeDayId!}
                            onUpdate={() => loadProgramDays(true)}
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
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsExerciseSelectorOpen(true)}
                    className="w-full py-3 rounded-xl text-sm font-semibold text-on-surface border border-dashed border-outline-strong bg-surface hover:border-primary/50 hover:text-primary transition flex items-center justify-center gap-1.5"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2} />
                    <span>Додати вправу</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleDeleteProgram}
                className={`w-full py-2.5 rounded-xl font-semibold text-xs transition border mt-4 inline-flex items-center justify-center gap-1.5 ${
                  confirmDeleteProgram
                    ? 'bg-danger/20 border-danger/55 text-danger'
                    : 'bg-danger/8 border-danger/30 text-danger hover:bg-danger/15'
                }`}
              >
                {confirmDeleteProgram ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Підтвердити видалення програми</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Видалити програму</span>
                  </>
                )}
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Шапка мета-інфо + 2 верхні вкладки перегляду програми */}
            <div className="px-4 pt-3 pb-2 bg-surface-card/95 backdrop-blur-md sticky top-0 z-10 border-b border-outline space-y-2.5">
              <div className="space-y-1">
                {assignedStudentName && (
                  <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface border border-outline-strong font-medium">
                    <User className="h-3 w-3 text-on-surface-muted" strokeWidth={1.5} />
                    Учень: {assignedStudentName}
                  </span>
                )}
                {programDesc && (
                  <p className="text-xs text-on-surface-muted leading-relaxed whitespace-pre-wrap">
                    {programDesc}
                  </p>
                )}
                <p className="font-mono text-[11px] text-on-surface-subtle tabular-nums">
                  {programDays.length} дн. · {allProgramExercises.length} вправ ·{' '}
                  {programLoad.totalWorkingSets} роб. підх.
                </p>
              </div>

              <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => setViewTab('days')}
                  className={`flex-1 py-2 rounded-lg text-label-sm transition ${
                    viewTab === 'days'
                      ? 'bg-primary text-on-primary font-semibold'
                      : 'text-on-surface-subtle hover:text-on-surface'
                  }`}
                >
                  Дні програми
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
                  М&apos;язи (уся програма)
                </button>
              </div>
            </div>

            {loading ? (
              <div className="flex justify-center py-16">
                <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            ) : viewTab === 'muscles' ? (
              <div className="p-4 pb-8">
                <WorkoutMuscleTab
                  exercises={allProgramExercises}
                  muscleGroups={muscleGroups}
                  setsScope="planned"
                  subtitle="Сумарне навантаження за весь цикл програми"
                />
              </div>
            ) : programDays.length === 0 ? (
              <div className="flex flex-col items-center py-12 text-center space-y-3 p-4">
                <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                  <Calendar className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <p className="text-sm text-on-surface-muted font-medium">У програмі ще немає днів</p>
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className="px-5 py-2 rounded-xl bg-primary hover:opacity-90 text-xs font-semibold text-on-primary transition inline-flex items-center gap-1.5"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Додати тренування</span>
                </button>
              </div>
            ) : (
              <div className="p-4 space-y-3 pb-8">
                {/* Горизонтальні пілюлі днів */}
                <div
                  data-vaul-no-drag
                  className="flex gap-1.5 overflow-x-auto scrollbar-none pb-1"
                >
                  {programDays.map((day, idx) => {
                    const isActive = activeTabIdx === idx;
                    return (
                      <button
                        key={day.id}
                        type="button"
                        onClick={() => setActiveTabIdx(idx)}
                        className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs border transition whitespace-nowrap ${
                          isActive
                            ? 'bg-primary border-primary text-on-primary font-semibold'
                            : 'bg-surface border-outline text-on-surface-muted hover:text-on-surface hover:border-outline-strong'
                        }`}
                      >
                        {day.title || `День ${idx + 1}`}
                      </button>
                    );
                  })}
                </div>

                {activeDay && (
                  <>
                    <div className="bg-surface border border-outline rounded-2xl p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-on-surface truncate">
                            {activeDay.title}
                          </h3>
                          <p className="font-mono text-[11px] text-on-surface-subtle tabular-nums mt-0.5">
                            {exercises.length} вправ · {activeDayLoad.totalWorkingSets} роб. підх.
                            {activeDayMinutes > 0 ? ` · ~${activeDayMinutes} хв` : ''}
                          </p>
                        </div>
                        <div className="flex bg-surface-card border border-outline p-0.5 rounded-lg flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowDayMuscles(false)}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-semibold transition ${
                              !showDayMuscles ? 'bg-primary text-on-primary' : 'text-on-surface-subtle'
                            }`}
                          >
                            Вправи
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowDayMuscles(true)}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-semibold transition ${
                              showDayMuscles ? 'bg-primary text-on-primary' : 'text-on-surface-subtle'
                            }`}
                          >
                            М&apos;язи дня
                          </button>
                        </div>
                      </div>
                      {activeDay.description && (
                        <p className="text-xs text-on-surface-muted leading-relaxed whitespace-pre-wrap">
                          {activeDay.description}
                        </p>
                      )}
                    </div>

                    {showDayMuscles ? (
                      <WorkoutMuscleTab
                        exercises={exercises}
                        muscleGroups={muscleGroups}
                        setsScope="planned"
                        subtitle={`Навантаження: ${activeDay.title}`}
                      />
                    ) : exercises.length === 0 ? (
                      <div className="border border-dashed border-outline-strong rounded-2xl p-6 text-center">
                        <p className="text-xs text-on-surface-subtle">У цьому дні ще немає вправ</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {exercises.map((we) => (
                          <ReadOnlyExerciseCard
                            key={we.id}
                            exercise={we.exercise}
                            note={we.note}
                            sets={we.sets}
                            mode="template"
                            onInfoOpen={(ex) => ex && setInfoExercise(ex)}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </BottomSheet>

      <PopupModal
        isOpen={isMenuOpen}
        onClose={() => {
          setIsMenuOpen(false);
          setConfirmDeleteProgram(false);
        }}
        title="Дії з програмою"
        zIndex={zIndex + 40}
      >
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setIsMenuOpen(false);
              setMode('edit');
            }}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition"
          >
            <Pencil className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
            <span>Редагувати програму</span>
          </button>

          <button
            type="button"
            onClick={handleCloneProgram}
            disabled={isCloning}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-surface hover:border-outline-strong border border-outline text-sm font-medium text-on-surface text-left transition disabled:opacity-50"
          >
            <Copy className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
            <span>{isCloning ? 'Клонування...' : 'Клонувати програму'}</span>
          </button>

          <div className="h-px bg-outline my-1" />

          <button
            type="button"
            onClick={handleDeleteProgram}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-left border transition ${
              confirmDeleteProgram
                ? 'bg-danger/20 border-danger/55 text-danger'
                : 'bg-danger/8 border-danger/30 text-danger hover:bg-danger/15'
            }`}
          >
            {confirmDeleteProgram ? (
              <AlertTriangle className="h-4 w-4 flex-shrink-0" strokeWidth={1.75} />
            ) : (
              <Trash2 className="h-4 w-4 flex-shrink-0" strokeWidth={1.5} />
            )}
            <span>
              {confirmDeleteProgram ? 'Натисніть ще раз — видалити' : 'Видалити програму'}
            </span>
          </button>
        </div>
      </PopupModal>

      <PopupModal
        isOpen={isGalleryPickerOpen}
        onClose={() => setIsGalleryPickerOpen(false)}
        title="Копіювати з галереї"
        zIndex={zIndex + 50}
        expandable
      >
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
          <p className="text-xs text-on-surface-subtle">
            {exercises.length === 0
              ? 'Дані шаблону (вправи, назва та опис) будуть скопійовані у цю вкладку.'
              : 'Вправи з обраного шаблону буде додано в кінець списку без зміни назви/опису.'}
          </p>
          {loadingGallery && (
            <div className="flex justify-center py-6">
              <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {!loadingGallery && galleryDays.length === 0 && (
            <p className="text-center text-on-surface-subtle text-sm py-4">У галереї немає тренувань</p>
          )}
          {!loadingGallery &&
            galleryDays.map((day) => (
              <button
                key={day.id}
                type="button"
                onClick={() => handleCopyFromGallery(day.id)}
                disabled={isCopying}
                className="w-full flex items-center p-3 bg-surface border border-outline hover:border-outline-strong rounded-xl text-left transition disabled:opacity-50"
              >
                <div className="w-9 h-9 bg-surface-elevated border border-outline rounded-lg flex items-center justify-center mr-3 flex-shrink-0">
                  <ClipboardList className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-on-surface truncate">{day.title}</p>
                  <p className="font-mono text-xs text-on-surface-subtle truncate tabular-nums">
                    {day.exercises?.length || 0} вправ
                    {day.description ? ` · ${day.description}` : ''}
                  </p>
                </div>
              </button>
            ))}
        </div>
      </PopupModal>

      <ScheduleTemplateModal
        isOpen={!!scheduleDay}
        onClose={() => setScheduleDay(null)}
        workoutDay={scheduleDay}
        defaultStudentId={assignedStudentId}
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
        isOpen={isExerciseSelectorOpen}
        onClose={() => setIsExerciseSelectorOpen(false)}
        onAddExercises={handleAddExercises}
        zIndex={zIndex + 60}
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
