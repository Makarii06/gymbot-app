import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { WorkoutDay, WorkoutExercise, WorkoutProgram } from '../../types';
import { getNextDefaultTitle } from '../../utils/naming';
import { BottomSheet } from './BottomSheet';
import { ExerciseSelectorModal } from './ExerciseSelectorModal';
import { InlineSetsEditor } from './InlineSetsEditor';
import { PopupModal } from './PopupModal';

interface ProgramDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  program: WorkoutProgram | null;
  onUpdate?: () => void;
  isNewlyCreated?: boolean;
  initialDefaultTitle?: string;
  zIndex?: number;
}

export const ProgramDetailModal: React.FC<ProgramDetailModalProps> = ({
  isOpen,
  onClose,
  program,
  onUpdate,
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
      loadProgramDays();
    } else {
      setProgramDays([]);
      setAssignedStudentId(null);
      setConfirmDeleteProgram(false);
    }
  }, [isOpen, program?.id]);

  const activeDay = programDays[activeTabIdx];
  const activeDayId = activeDay?.id;
  const exercises = activeDay?.exercises || [];

  useEffect(() => {
    setDayTitle(activeDay?.title || '');
    setDayDesc(activeDay?.description || '');
  }, [activeDay?.id, activeDay?.title, activeDay?.description]);

  const handleAssignStudent = async (nextId: number | null) => {
    if (!program) return;
    setAssignedStudentId(nextId);
    try {
      await api.updateProgram(program.id, { assigned_student_id: nextId });
      queryClient.invalidateQueries({ queryKey: ['programs'] });
      onUpdate?.();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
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
      onUpdate?.();
      alert(`✓ Створено копію: «${cloned.title}»`);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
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
      alert(`Помилка: ${e.message}`);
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
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleClose = async () => {
    if (isExerciseSelectorOpen || isGalleryPickerOpen) return;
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
      onUpdate?.();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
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
      alert(`Помилка: ${e.message}`);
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
      alert(`Помилка: ${e.message}`);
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
      alert(`Помилка: ${e.message}`);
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

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={handleClose}
        fullHeight
        hideCloseButton
        title={programTitle || 'Програма'}
        titleNode={
          <input
            type="text"
            value={programTitle}
            onChange={(e) => setProgramTitle(e.target.value)}
            onBlur={handleSaveProgramMeta}
            placeholder="Назва програми..."
            className="w-full bg-transparent text-base font-bold text-white placeholder-gray-500 focus:outline-none border-b border-transparent focus:border-purple-500 pb-0.5 transition"
          />
        }
        zIndex={zIndex}
      >
        <div className="px-4 pt-3 pb-2 bg-slate-950 space-y-2">
          <textarea
            value={programDesc}
            onChange={(e) => setProgramDesc(e.target.value)}
            onBlur={handleSaveProgramMeta}
            placeholder="Опис програми (необов'язково)..."
            rows={1}
            className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-purple-500 transition resize-none"
          />
          {me?.is_trainer && (
            <div className="flex items-center gap-2">
              <select
                value={assignedStudentId ?? ''}
                onChange={(e) =>
                  handleAssignStudent(e.target.value === '' ? null : Number(e.target.value))
                }
                className="flex-1 min-w-0 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-gray-200 focus:outline-none focus:border-teal-500"
              >
                <option value="">Особиста / загальний шаблон</option>
                {students.map((st) => (
                  <option key={st.student_id} value={st.student_id}>
                    👤 Учень: {st.user_info.full_name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleCloneProgram}
                disabled={isCloning}
                className="flex-shrink-0 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-[11px] font-semibold text-gray-200 transition disabled:opacity-50"
                title="Створити копію програми"
              >
                {isCloning ? '…' : '📑 Копія'}
              </button>
            </div>
          )}
        </div>

        <div className="border-b border-slate-800 bg-slate-950 sticky top-0 z-10">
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
                  className={`flex-shrink-0 flex items-center gap-1 px-3 py-2 rounded-t-xl text-xs font-semibold whitespace-nowrap border-b-2 transition ${
                    isActive
                      ? isConfirm
                        ? 'bg-red-900/30 border-red-500 text-red-400'
                        : 'bg-slate-800 border-blue-500 text-white'
                      : 'bg-transparent border-transparent text-gray-500 hover:text-gray-300'
                  }`}
                >
                  <button onClick={() => setActiveTabIdx(idx)}>
                    {day.title || `Тренування ${idx + 1}`}
                  </button>
                  {isActive && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTabXClick(day.id);
                      }}
                      className={`w-4 h-4 flex items-center justify-center rounded-full text-[10px] transition ${
                        isConfirm
                          ? 'bg-red-500 text-white'
                          : 'text-gray-500 hover:text-red-400 hover:bg-red-900/20'
                      }`}
                    >
                      {isConfirm ? '!' : '×'}
                    </button>
                  )}
                </div>
              );
            })}

            <button
              onClick={handleAddDayInstant}
              disabled={isAddingDay}
              className="flex-shrink-0 px-3 py-2 rounded-t-xl text-xs font-bold whitespace-nowrap border-b-2 border-transparent text-emerald-400 hover:bg-slate-800 transition disabled:opacity-50"
            >
              {isAddingDay ? '…' : '+ Тренування'}
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 pb-10">
          {loading && (
            <div className="flex justify-center py-16">
              <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {!loading && programDays.length === 0 && (
            <div className="flex flex-col items-center py-12 text-center">
              <div className="text-5xl mb-3">📅</div>
              <p className="text-gray-400 font-semibold mb-1">Тренувань ще немає</p>
              <button
                onClick={handleAddDayInstant}
                disabled={isAddingDay}
                className="mt-3 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 rounded-2xl text-sm font-bold transition"
              >
                + Додати тренування
              </button>
            </div>
          )}

          {!loading && activeDay && (
            <>
              {confirmRemoveTabId === activeDay.id && (
                <div className="bg-red-900/20 border border-red-800 rounded-2xl p-3 text-center text-xs text-red-400">
                  ⚠️ Натисніть × ще раз щоб видалити тренування
                </div>
              )}

              {/* Редагована назва/опис дня + кнопка «З галереї» */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={dayTitle}
                    onChange={(e) => setDayTitle(e.target.value)}
                    onBlur={handleSaveDayMeta}
                    placeholder="Назва тренування..."
                    className="flex-1 min-w-0 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 transition"
                  />
                  <button
                    onClick={openGalleryPicker}
                    className="flex-shrink-0 px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-semibold text-blue-300 transition whitespace-nowrap"
                  >
                    📚 З галереї
                  </button>
                </div>
                <textarea
                  value={dayDesc}
                  onChange={(e) => setDayDesc(e.target.value)}
                  onBlur={handleSaveDayMeta}
                  placeholder="Опис дня (необов'язково)..."
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-gray-300 placeholder-gray-600 focus:outline-none focus:border-blue-500 transition resize-none"
                />
              </div>

              {exercises.length === 0 ? (
                <div className="border border-dashed border-slate-700 rounded-2xl p-6 text-center">
                  <p className="text-gray-500 text-sm">Вправ немає — додайте нижче або скопіюйте з галереї</p>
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
                onClick={() => setIsExerciseSelectorOpen(true)}
                className="w-full py-3 rounded-2xl text-sm font-bold text-emerald-400 border border-dashed border-emerald-800 hover:bg-emerald-900/20 transition flex items-center justify-center gap-2"
              >
                <span className="text-lg">+</span>
                Додати вправу
              </button>
            </>
          )}

          <button
            onClick={handleDeleteProgram}
            className={`w-full py-2.5 rounded-2xl font-bold text-xs transition border mt-4 ${
              confirmDeleteProgram
                ? 'bg-red-600 border-red-500 text-white'
                : 'bg-transparent border-slate-800 text-gray-500 hover:border-red-900 hover:text-red-400'
            }`}
          >
            {confirmDeleteProgram ? '⚠️ Підтвердити видалення програми' : '🗑 Видалити програму'}
          </button>
        </div>
      </BottomSheet>

      <PopupModal
        isOpen={isGalleryPickerOpen}
        onClose={() => setIsGalleryPickerOpen(false)}
        title="📚 Копіювати з галереї"
        zIndex={zIndex + 50}
        expandable
      >
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
          <p className="text-xs text-gray-500">
            {exercises.length === 0
              ? 'Дані шаблону (вправи, назва та опис) будуть скопійовані у цю вкладку.'
              : 'Вправи з обраного шаблону буде додано в кінець списку без зміни назви/опису.'}
          </p>
          {loadingGallery && (
            <div className="flex justify-center py-6">
              <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {!loadingGallery && galleryDays.length === 0 && (
            <p className="text-center text-gray-500 text-sm py-4">У галереї немає тренувань</p>
          )}
          {!loadingGallery &&
            galleryDays.map((day) => (
              <button
                key={day.id}
                onClick={() => handleCopyFromGallery(day.id)}
                disabled={isCopying}
                className="w-full flex items-center p-3 bg-slate-900 border border-slate-800 hover:bg-slate-800 rounded-2xl text-left transition disabled:opacity-50"
              >
                <div className="w-9 h-9 bg-slate-800 rounded-xl flex items-center justify-center text-base mr-3">
                  📋
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{day.title}</p>
                  <p className="text-xs text-gray-500 truncate">
                    {day.exercises?.length || 0} вправ
                    {day.description ? ` · ${day.description}` : ''}
                  </p>
                </div>
              </button>
            ))}
        </div>
      </PopupModal>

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
