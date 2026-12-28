import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { haptic } from '../../hooks/useTelegram';
import type {
  AiExerciseDraft,
  AiSessionDraft,
  AiSessionSetDraft,
  Exercise,
  LastSetInfo,
  SessionFromDraftExerciseInput,
  TrackingType,
  TrainingSession,
} from '../../types';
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
import { CalendarPickerModal, toDateStr } from '../modals/CalendarPickerModal';
import { ExerciseInfoModal } from '../modals/ExerciseInfoModal';
import { ExerciseSelectorModal } from '../modals/ExerciseSelectorModal';
import { FullscreenModal } from '../modals/FullscreenModal';
import { AddSetDragBar } from '../sets/AddSetDragBar';
import { ColumnConfigButton } from '../sets/ColumnConfigButton';
import { SetIndexBadge } from '../sets/SetIndexBadge';

interface LocalSetDraft {
  localId: string;
  reps: string;
  weight: string;
  dur: string;
  rpe: string;
  isWarmup: boolean;
}

interface LocalExerciseDraft {
  localId: string;
  exerciseId?: number | null;
  exercise?: Exercise | null;
  newExercise?: AiExerciseDraft | null;
  note: string;
  sets: LocalSetDraft[];
  lastSets: LastSetInfo[];
  cols: SetColumns;
}

let seq = 1;
const nextId = (prefix: string) => `${prefix}_${Date.now()}_${seq++}`;

function toLocalSet(st: AiSessionSetDraft): LocalSetDraft {
  return {
    localId: nextId('s'),
    reps: formatRepsRange(st.planned_reps, st.planned_reps_max),
    weight: formatNum(st.planned_weight),
    dur: formatNum(st.planned_duration_sec),
    rpe: formatNum(st.planned_rpe),
    isWarmup: !!st.is_warmup,
  };
}

function parseIsoToLocalDate(iso: string): Date {
  const parts = (iso || '').split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function buildInitialExercises(draft: AiSessionDraft): LocalExerciseDraft[] {
  return (draft.exercises || []).map((ex) => {
    const trackingType: TrackingType =
      ex.exercise?.tracking_type || ex.new_exercise?.tracking_type || 'reps';
    const fakeSets = (ex.sets || []).map((s, idx) => ({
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
    return {
      localId: nextId('ex'),
      exerciseId: ex.exercise_id ?? ex.exercise?.id ?? null,
      exercise: ex.exercise ?? null,
      newExercise: ex.new_exercise ?? null,
      note: ex.note || '',
      sets: (ex.sets || []).map(toLocalSet),
      lastSets: ex.last_sets || [],
      cols: detectSessionColumns(fakeSets, ex.last_sets || [], trackingType),
    };
  });
}

const REST_PRESETS = [30, 60, 90, 120, 180];

interface AiSessionDraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  draft: AiSessionDraft | null;
  assistantMessage?: string | null;
  onCreated: (session: TrainingSession) => void;
  zIndex?: number;
}

export const AiSessionDraftModal: React.FC<AiSessionDraftModalProps> = ({
  isOpen,
  onClose,
  draft,
  assistantMessage,
  onCreated,
  zIndex = 160,
}) => {
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [plannedDate, setPlannedDate] = useState<Date>(() => new Date());
  const [restSeconds, setRestSeconds] = useState(90);
  const [showRestPicker, setShowRestPicker] = useState(false);
  const [notifyStudent, setNotifyStudent] = useState(true);
  const [exercises, setExercises] = useState<LocalExerciseDraft[]>([]);

  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isExerciseSelectorOpen, setIsExerciseSelectorOpen] = useState(false);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);

  const [dragSrcId, setDragSrcId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen || !draft) return;
    setTitle(draft.title || 'Нове тренування');
    setDescription(draft.description || '');
    setPlannedDate(parseIsoToLocalDate(draft.planned_date));
    setRestSeconds(draft.rest_duration_seconds || 90);
    setNotifyStudent(!!draft.assign_to_student_id);
    setExercises(buildInitialExercises(draft));
    setShowRestPicker(false);
    setConfirmDiscard(false);
  }, [isOpen, draft]);

  const dateLabel = useMemo(() => {
    return plannedDate.toLocaleDateString('uk-UA', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [plannedDate]);

  if (!isOpen || !draft) return null;

  const isForStudent = !!draft.assign_to_student_id;

  const handleRequestClose = () => {
    if (saving) return;
    setConfirmDiscard(true);
  };

  const updateExercise = (localId: string, updater: (ex: LocalExerciseDraft) => LocalExerciseDraft) => {
    setExercises((prev) => prev.map((ex) => (ex.localId === localId ? updater(ex) : ex)));
  };

  const handleRemoveExercise = (localId: string) => {
    haptic.light();
    setExercises((prev) => prev.filter((ex) => ex.localId !== localId));
  };

  const handleUpdateSet = (exLocalId: string, setLocalId: string, patch: Partial<LocalSetDraft>) => {
    updateExercise(exLocalId, (ex) => ({
      ...ex,
      sets: ex.sets.map((s) => (s.localId === setLocalId ? { ...s, ...patch } : s)),
    }));
  };

  const handleDeleteSet = (exLocalId: string, setLocalId: string) => {
    haptic.light();
    updateExercise(exLocalId, (ex) => ({
      ...ex,
      sets: ex.sets.filter((s) => s.localId !== setLocalId),
    }));
  };

  const handleDuplicateSet = (exLocalId: string, src: LocalSetDraft) => {
    updateExercise(exLocalId, (ex) => ({
      ...ex,
      sets: [
        ...ex.sets,
        { ...src, localId: nextId('s') },
      ],
    }));
  };

  const handleAddSets = (exLocalId: string, count: number) => {
    if (count <= 0) return;
    updateExercise(exLocalId, (ex) => {
      const last = ex.sets[ex.sets.length - 1];
      const added: LocalSetDraft[] = Array.from({ length: count }, () => ({
        localId: nextId('s'),
        reps: last?.reps ?? '',
        weight: last?.weight ?? '',
        dur: last?.dur ?? '',
        rpe: last?.rpe ?? '',
        isWarmup: false,
      }));
      return { ...ex, sets: [...ex.sets, ...added] };
    });
  };

  const handleApplyLastSets = (exLocalId: string) => {
    haptic.light();
    updateExercise(exLocalId, (ex) => {
      if (!ex.lastSets || ex.lastSets.length === 0) return ex;
      const workIndices = computeWorkIndices(ex.sets.map((s) => ({ is_warmup: s.isWarmup })));
      return {
        ...ex,
        sets: ex.sets.map((s, idx) => {
          if (s.isWarmup) return s;
          const wi = workIndices[idx];
          if (wi <= 0) return s;
          const ref = ex.lastSets[Math.min(wi - 1, ex.lastSets.length - 1)];
          if (!ref) return s;
          return {
            ...s,
            reps: s.reps.trim() === '' && ref.reps != null ? String(ref.reps) : s.reps,
            weight: s.weight.trim() === '' && ref.weight != null ? formatNum(ref.weight) : s.weight,
            dur: s.dur.trim() === '' && ref.duration_sec != null ? String(ref.duration_sec) : s.dur,
            rpe: s.rpe.trim() === '' && ref.rpe != null ? formatNum(ref.rpe) : s.rpe,
          };
        }),
      };
    });
  };

  const handleAddExercisesFromSelector = async (exerciseIds: number[]) => {
    if (exerciseIds.length === 0) return;
    let allExercises = queryClient.getQueryData<Exercise[]>(['exercises']);
    if (!allExercises || allExercises.length === 0) {
      allExercises = await api.getExercises();
      queryClient.setQueryData(['exercises'], allExercises);
    }
    const byId = new Map(allExercises.map((e) => [e.id, e]));
    const additions: LocalExerciseDraft[] = exerciseIds
      .map((id) => byId.get(id))
      .filter((e): e is Exercise => !!e)
      .map((ex) => ({
        localId: nextId('ex'),
        exerciseId: ex.id,
        exercise: ex,
        newExercise: null,
        note: '',
        sets: [
          {
            localId: nextId('s'),
            reps: '',
            weight: '',
            dur: '',
            rpe: '',
            isWarmup: false,
          },
        ],
        lastSets: [],
        cols:
          ex.tracking_type === 'duration'
            ? { reps: false, weight: false, duration: true, rpe: false }
            : { reps: true, weight: true, duration: false, rpe: false },
      }));
    setExercises((prev) => [...prev, ...additions]);
  };

  const handleDragDrop = (targetId: string) => {
    if (!dragSrcId || dragSrcId === targetId) {
      setDragSrcId(null);
      setDragOverId(null);
      return;
    }
    setExercises((prev) => {
      const list = [...prev];
      const srcIdx = list.findIndex((e) => e.localId === dragSrcId);
      const tgtIdx = list.findIndex((e) => e.localId === targetId);
      if (srcIdx === -1 || tgtIdx === -1) return prev;
      const [moved] = list.splice(srcIdx, 1);
      list.splice(tgtIdx, 0, moved);
      return list;
    });
    setDragSrcId(null);
    setDragOverId(null);
  };

  const handleSubmit = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle || saving) return;
    setSaving(true);
    try {
      const payloadExercises: SessionFromDraftExerciseInput[] = exercises.map((ex) => {
        const sets: AiSessionSetDraft[] = ex.sets.map((s) => {
          const parsedReps = parseRepsRange(s.reps);
          const parsedWeight = s.weight.trim() !== '' ? parseFloat(s.weight.replace(',', '.')) : null;
          const parsedDur = s.dur.trim() !== '' ? parseInt(s.dur, 10) : null;
          const parsedRpe = parseRpe(s.rpe);
          return {
            planned_reps: parsedReps.min,
            planned_reps_max: parsedReps.max,
            planned_weight: parsedWeight != null && Number.isFinite(parsedWeight) ? parsedWeight : null,
            planned_duration_sec: parsedDur != null && Number.isFinite(parsedDur) ? parsedDur : null,
            planned_rpe: parsedRpe,
            is_warmup: s.isWarmup,
          };
        });

        if (ex.exerciseId) {
          return {
            exercise_id: ex.exerciseId,
            note: ex.note.trim() || null,
            sets,
          };
        }
        const ne = ex.newExercise!;
        return {
          new_exercise: {
            name: ne.name,
            description: ne.description ?? null,
            details: ne.details ?? null,
            tracking_type: ne.tracking_type,
            is_system: false,
            muscles: (ne.muscles || []).map((m) => ({
              muscle_group_id: m.muscle_group_id,
              role: m.role,
              activation_weight: Number(Number(m.activation_weight).toFixed(2)),
            })),
            tag_names: ne.tag_names || [],
          },
          note: ex.note.trim() || null,
          sets,
        };
      });

      const created = await api.createSessionFromDraft({
        title: cleanTitle,
        description: description.trim() || null,
        planned_date: toDateStr(plannedDate),
        rest_duration_seconds: Math.max(10, Math.min(600, restSeconds || 90)),
        assign_to_student_id: draft.assign_to_student_id ?? null,
        source_workout_day_id: draft.source_workout_day_id ?? null,
        notify_student: isForStudent ? notifyStudent : false,
        exercises: payloadExercises,
      });

      haptic.success();
      queryClient.setQueryData(['session', created.id], created);
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      queryClient.invalidateQueries({ queryKey: ['my-students'] });
      onCreated(created);
    } catch (e: any) {
      alert(`Помилка створення тренування: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <FullscreenModal
        isOpen={isOpen}
        onClose={handleRequestClose}
        zIndex={zIndex}
        titleNode={
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Назва тренування..."
            className="w-full bg-transparent text-base font-bold text-white placeholder-gray-500 focus:outline-none border-b border-transparent focus:border-violet-500 pb-0.5 transition"
          />
        }
        headerCenter={
          <span className="text-[11px] font-semibold px-2 py-1 rounded-full bg-violet-500/20 border border-violet-500/40 text-violet-300">
            ✨ Чернетка
          </span>
        }
        footer={
          <div className="space-y-2.5">
            {isForStudent && (
              <button
                type="button"
                onClick={() => setNotifyStudent((v) => !v)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                  notifyStudent
                    ? 'bg-fuchsia-950/30 border-fuchsia-700/50 text-fuchsia-200'
                    : 'bg-slate-900 border-slate-800 text-gray-400'
                }`}
              >
                <span>🔔 Сповістити учня в Telegram</span>
                <span
                  className={`w-8 h-4.5 rounded-full flex items-center px-0.5 transition ${
                    notifyStudent ? 'bg-fuchsia-600 justify-end' : 'bg-slate-700 justify-start'
                  }`}
                >
                  <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                </span>
              </button>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleRequestClose}
                disabled={saving}
                className="px-4 py-3 rounded-2xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-gray-300 border border-slate-700 transition disabled:opacity-50"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!title.trim() || saving}
                className="flex-1 py-3 rounded-2xl text-sm font-bold bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-50 text-white shadow-lg transition"
              >
                {saving ? '⏳ Створення...' : '✓ Створити тренування'}
              </button>
            </div>
          </div>
        }
      >
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 pb-8">
          {/* Контекстні плашки */}
          {isForStudent && (
            <div className="px-3 py-2 rounded-2xl bg-fuchsia-950/30 border border-fuchsia-700/40 flex items-center gap-2 text-xs text-fuchsia-200 font-semibold">
              <span>👤</span>
              <span className="truncate">Для учня: {draft.assign_to_student_name}</span>
            </div>
          )}
          {assistantMessage && (
            <div className="px-3 py-2 rounded-2xl bg-violet-950/30 border border-violet-700/40 text-xs text-violet-200 leading-relaxed">
              <span className="mr-1.5">✨</span>
              {assistantMessage}
            </div>
          )}

          {/* Мета-дані */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsDatePickerOpen(true)}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-gray-200 transition"
              >
                <span>📅</span>
                <span>{dateLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowRestPicker((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                  showRestPicker
                    ? 'bg-amber-900/30 border-amber-600/60 text-amber-300'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-gray-200'
                }`}
              >
                ⏱ {restSeconds} с
              </button>
            </div>

            {showRestPicker && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {REST_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      setRestSeconds(sec);
                      setShowRestPicker(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                      restSeconds === sec
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-gray-300 border border-slate-700'
                    }`}
                  >
                    {sec}с
                  </button>
                ))}
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={restSeconds}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) setRestSeconds(Math.max(10, Math.min(600, v)));
                  }}
                  className="w-16 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white text-center focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Опис або коментар до тренування (необов'язково)..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-violet-500 transition"
            />
          </div>

          {/* Список вправ */}
          <div className="space-y-3">
            {exercises.length === 0 && (
              <div className="text-center py-8 px-4 rounded-2xl border border-dashed border-slate-800 text-xs text-gray-500">
                Поки немає вправ у чернетці. Натисни «+ Додати вправу» нижче.
              </div>
            )}

            {exercises.map((ex) => {
              const exName = ex.exercise?.name || ex.newExercise?.name || 'Вправа';
              const isNew = !ex.exerciseId && !!ex.newExercise;
              const activeColCount = countActiveColumns(ex.cols);
              const compactExtraClass = activeColCount >= 3 ? 'w-12 flex-shrink-0' : 'flex-1 min-w-0';
              const workIndices = computeWorkIndices(ex.sets.map((s) => ({ is_warmup: s.isWarmup })));
              const nextWorkIndex = workIndices.filter((n) => n > 0).length + 1;
              const lastSet = ex.sets[ex.sets.length - 1];
              const lastSummary = formatLastSetsSummary(ex.lastSets);
              const newMuscles = isNew
                ? (ex.newExercise?.muscles || [])
                    .map((m) => m.muscle_group?.name)
                    .filter(Boolean)
                    .join(', ')
                : '';

              return (
                <div
                  key={ex.localId}
                  draggable
                  onDragStart={() => setDragSrcId(ex.localId)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (ex.localId !== dragSrcId) setDragOverId(ex.localId);
                  }}
                  onDrop={() => handleDragDrop(ex.localId)}
                  onDragEnd={() => {
                    setDragSrcId(null);
                    setDragOverId(null);
                  }}
                  className={`bg-slate-900 border rounded-2xl overflow-hidden transition ${
                    dragOverId === ex.localId
                      ? 'border-violet-500 ring-1 ring-violet-500/40'
                      : 'border-slate-800'
                  }`}
                >
                  {/* Шапка вправи */}
                  <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-800/70">
                    <span
                      className="text-gray-600 cursor-grab active:cursor-grabbing text-sm select-none px-0.5"
                      title="Перетягніть для зміни порядку"
                    >
                      ⋮⋮
                    </span>
                    <button
                      type="button"
                      onClick={() => ex.exercise && setInfoExercise(ex.exercise)}
                      disabled={!ex.exercise}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-sm text-white truncate">{exName}</span>
                        {isNew && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-violet-500/20 border border-violet-500/40 text-violet-300 flex-shrink-0">
                            ✨ Нова
                          </span>
                        )}
                      </div>
                      {isNew && newMuscles && (
                        <p className="text-[10px] text-teal-400/90 truncate mt-0.5">{newMuscles}</p>
                      )}
                    </button>
                    <ColumnConfigButton
                      cols={ex.cols}
                      onChange={(nextCols) =>
                        updateExercise(ex.localId, (cur) => ({ ...cur, cols: nextCols }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveExercise(ex.localId)}
                      className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-red-900/40 text-gray-500 hover:text-red-400 flex items-center justify-center text-xs transition flex-shrink-0"
                      title="Видалити вправу"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Минулий раз */}
                  {lastSummary && (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-950/40 border-b border-slate-800/60">
                      <span className="text-[11px] text-gray-400 truncate">
                        Минулого разу: <span className="text-gray-300">{lastSummary}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleApplyLastSets(ex.localId)}
                        className="text-[10px] font-semibold text-blue-400 hover:text-blue-300 whitespace-nowrap flex-shrink-0"
                      >
                        ↺ Підставити
                      </button>
                    </div>
                  )}

                  {/* Нотатка до вправи */}
                  <div className="px-3 pt-2">
                    <input
                      type="text"
                      value={ex.note}
                      onChange={(e) =>
                        updateExercise(ex.localId, (cur) => ({ ...cur, note: e.target.value }))
                      }
                      placeholder="💬 Коментар до вправи (необов'язково)"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950/50 border border-slate-800/80 text-xs text-gray-300 placeholder-gray-600 focus:outline-none focus:border-violet-500 transition"
                    />
                  </div>

                  {/* Заголовки колонок */}
                  <div className="flex items-center gap-1.5 px-4 pt-2 pb-1 text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
                    <div className="w-7 text-center flex-shrink-0">#</div>
                    {ex.cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
                    {ex.cols.reps && ex.cols.weight && <div className="w-3 flex-shrink-0" />}
                    {ex.cols.weight && <div className="flex-1 min-w-0 text-center">Вага (кг)</div>}
                    {ex.cols.duration && (
                      <div className={`${compactExtraClass} text-center text-cyan-400/80`}>Сек</div>
                    )}
                    {ex.cols.rpe && (
                      <div className={`${compactExtraClass} text-center text-violet-400/80`}>RPE</div>
                    )}
                    <div className="w-7 flex-shrink-0" />
                  </div>

                  {/* Підходи */}
                  <div className="px-2 pb-2.5 space-y-1">
                    {ex.sets.map((st, idx) => {
                      const ref =
                        !st.isWarmup && ex.lastSets.length > 0 && workIndices[idx] > 0
                          ? ex.lastSets[Math.min(workIndices[idx] - 1, ex.lastSets.length - 1)]
                          : undefined;
                      return (
                        <div
                          key={st.localId}
                          className="flex items-center gap-1.5 px-1.5 py-1 rounded-xl bg-slate-950/40"
                        >
                          <div className="w-7 flex justify-center flex-shrink-0">
                            <SetIndexBadge
                              isWarmup={st.isWarmup}
                              workIndex={workIndices[idx]}
                              onSetWarmup={(nextW) =>
                                handleUpdateSet(ex.localId, st.localId, { isWarmup: nextW })
                              }
                              onDuplicate={() => handleDuplicateSet(ex.localId, st)}
                            />
                          </div>

                          {ex.cols.reps && (
                            <input
                              type="text"
                              inputMode="text"
                              value={st.reps}
                              onChange={(e) =>
                                handleUpdateSet(ex.localId, st.localId, { reps: e.target.value })
                              }
                              placeholder={ref?.reps != null ? String(ref.reps) : '8-12'}
                              className="flex-1 min-w-0 px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500"
                            />
                          )}

                          {ex.cols.reps && ex.cols.weight && (
                            <span className="w-3 text-center text-xs text-gray-600 flex-shrink-0">×</span>
                          )}

                          {ex.cols.weight && (
                            <input
                              type="text"
                              inputMode="decimal"
                              value={st.weight}
                              onChange={(e) =>
                                handleUpdateSet(ex.localId, st.localId, { weight: e.target.value })
                              }
                              placeholder={ref?.weight != null ? formatNum(ref.weight) : '0'}
                              className="flex-1 min-w-0 px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-white placeholder-gray-600 focus:outline-none focus:border-emerald-500"
                            />
                          )}

                          {ex.cols.duration && (
                            <input
                              type="number"
                              inputMode="numeric"
                              value={st.dur}
                              onChange={(e) =>
                                handleUpdateSet(ex.localId, st.localId, { dur: e.target.value })
                              }
                              placeholder={ref?.duration_sec != null ? String(ref.duration_sec) : '60'}
                              className={`${compactExtraClass} px-1.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-cyan-200 placeholder-gray-600 focus:outline-none focus:border-cyan-500`}
                            />
                          )}

                          {ex.cols.rpe && (
                            <input
                              type="text"
                              inputMode="decimal"
                              value={st.rpe}
                              onChange={(e) =>
                                handleUpdateSet(ex.localId, st.localId, { rpe: e.target.value })
                              }
                              placeholder={ref?.rpe != null ? formatNum(ref.rpe) : '8'}
                              className={`${compactExtraClass} px-1.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-center text-sm text-violet-200 placeholder-gray-600 focus:outline-none focus:border-violet-500`}
                            />
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteSet(ex.localId, st.localId)}
                            className="w-7 h-7 rounded-lg text-gray-600 hover:text-red-400 hover:bg-red-900/20 flex items-center justify-center text-xs transition flex-shrink-0"
                            title="Видалити підхід"
                          >
                            ✕
                          </button>
                        </div>
                      );
                    })}

                    <AddSetDragBar
                      onAddSets={(count) => handleAddSets(ex.localId, count)}
                      previewReps={lastSet?.reps}
                      previewWeight={lastSet?.weight}
                      previewDur={lastSet?.dur}
                      previewRpe={lastSet?.rpe}
                      cols={ex.cols}
                      nextWorkIndex={nextWorkIndex}
                      hasExistingSets={ex.sets.length > 0}
                    />
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setIsExerciseSelectorOpen(true)}
              className="w-full py-3 rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 hover:bg-slate-900 text-sm font-semibold text-gray-300 hover:text-white transition"
            >
              + Додати вправу
            </button>
          </div>
        </div>
      </FullscreenModal>

      <CalendarPickerModal
        isOpen={isDatePickerOpen}
        onClose={() => setIsDatePickerOpen(false)}
        selected={plannedDate}
        onSelect={(d) => {
          setPlannedDate(d);
          setIsDatePickerOpen(false);
        }}
        studentId={draft.assign_to_student_id ?? undefined}
        zIndex={zIndex + 100}
      />

      <ExerciseSelectorModal
        isOpen={isExerciseSelectorOpen}
        onClose={() => setIsExerciseSelectorOpen(false)}
        onAddExercises={handleAddExercisesFromSelector}
        zIndex={zIndex + 80}
      />

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        zIndex={zIndex + 90}
      />

      {confirmDiscard && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center px-6 pointer-events-auto"
          style={{ zIndex: zIndex + 150 }}
          data-modal-layer=""
          data-modal-z={zIndex + 150}
          onClick={() => setConfirmDiscard(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-3xl p-6 w-full max-w-sm shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-center text-white font-bold text-base mb-1">Скасувати чернетку?</p>
            <p className="text-center text-gray-400 text-xs mb-5">
              Незбережене тренування не буде створено.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  onClose();
                }}
                className="w-full py-3 rounded-2xl font-bold text-sm bg-red-600 hover:bg-red-500 text-white transition"
              >
                Так, закрити
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="w-full py-2.5 rounded-2xl font-semibold text-sm bg-slate-800 hover:bg-slate-700 text-gray-300 border border-slate-700 transition"
              >
                Повернутись до чернетки
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
