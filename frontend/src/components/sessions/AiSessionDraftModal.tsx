import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  Calendar,
  Check,
  Clock,
  GripVertical,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Sparkles,
  User,
  X,
} from 'lucide-react';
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
import { toast } from '../ui/ToastProvider';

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
      toast.error(`Помилка створення тренування: ${e.message}`);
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
            className="w-full bg-transparent text-base font-semibold text-on-surface placeholder:text-on-surface-dim focus:outline-none border-b border-transparent focus:border-primary pb-0.5 transition"
          />
        }
        headerCenter={
          <span className="text-[11px] font-semibold px-2 py-1 rounded-full bg-surface-elevated border border-outline-strong text-on-surface inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3" strokeWidth={1.75} />
            <span>Чернетка</span>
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
                    ? 'bg-surface-card border-outline-strong text-on-surface'
                    : 'bg-surface-card border-outline text-on-surface-muted'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {notifyStudent ? (
                    <Bell className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <BellOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  <span>Сповістити учня в Telegram</span>
                </span>
                <span
                  className={`w-9 h-5 rounded-full flex items-center px-0.5 transition ${
                    notifyStudent ? 'bg-primary justify-end' : 'bg-outline-strong justify-start'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full shadow ${
                      notifyStudent ? 'bg-on-primary' : 'bg-on-surface'
                    }`}
                  />
                </span>
              </button>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleRequestClose}
                disabled={saving}
                className="px-4 py-3 rounded-2xl text-sm font-semibold bg-surface-elevated border border-outline-strong text-on-surface transition disabled:opacity-50"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!title.trim() || saving}
                className="flex-1 py-3 rounded-2xl text-sm font-semibold bg-primary text-on-primary active:opacity-85 disabled:opacity-50 transition inline-flex items-center justify-center gap-1.5"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    <span>Створення...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" strokeWidth={2} />
                    <span>Створити тренування</span>
                  </>
                )}
              </button>
            </div>
          </div>
        }
      >
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 pb-8">
          {/* Контекстні плашки */}
          {isForStudent && (
            <div className="px-3 py-2 rounded-2xl bg-surface-card border border-outline-strong flex items-center gap-2 text-xs text-on-surface font-semibold">
              <User className="h-3.5 w-3.5 text-on-surface-muted flex-shrink-0" strokeWidth={1.75} />
              <span className="truncate">Для учня: {draft.assign_to_student_name}</span>
            </div>
          )}
          {assistantMessage && (
            <div className="px-3 py-2 rounded-2xl bg-surface-card border border-outline text-xs text-on-surface leading-relaxed flex items-start gap-2">
              <Sparkles className="h-3.5 w-3.5 text-on-surface-muted flex-shrink-0 mt-0.5" strokeWidth={1.75} />
              <span>{assistantMessage}</span>
            </div>
          )}

          {/* Мета-дані */}
          <div className="bg-surface-card border border-outline rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsDatePickerOpen(true)}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-surface-elevated hover:border-outline-strong border border-outline text-xs font-semibold font-mono tabular-nums text-on-surface transition"
              >
                <Calendar className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.75} />
                <span>{dateLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowRestPicker((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold font-mono tabular-nums transition inline-flex items-center gap-1.5 ${
                  showRestPicker
                    ? 'bg-surface-elevated border-primary text-on-surface'
                    : 'bg-surface-elevated hover:border-outline-strong border-outline text-on-surface'
                }`}
              >
                <Clock className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.75} />
                <span>{restSeconds} с</span>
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
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono tabular-nums font-semibold transition ${
                      restSeconds === sec
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface text-on-surface-muted border border-outline hover:text-on-surface'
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
                  className="w-16 px-2 py-1 rounded-lg bg-surface border border-outline text-xs font-mono tabular-nums text-on-surface text-center focus:outline-none focus:border-primary"
                />
              </div>
            )}

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Опис або коментар до тренування (необов'язково)..."
              className="w-full px-3 py-2 rounded-xl bg-surface border border-outline text-xs text-on-surface placeholder:text-on-surface-dim resize-none focus:outline-none focus:border-primary transition"
            />
          </div>

          {/* Список вправ */}
          <div className="space-y-3">
            {exercises.length === 0 && (
              <div className="text-center py-8 px-4 rounded-2xl border border-dashed border-outline text-xs text-on-surface-subtle">
                Поки немає вправ у чернетці. Натисни «Додати вправу» нижче.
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
                  className={`bg-surface-card border rounded-2xl overflow-hidden transition ${
                    dragOverId === ex.localId
                      ? 'border-primary ring-1 ring-primary/30'
                      : 'border-outline'
                  }`}
                >
                  {/* Шапка вправи */}
                  <div className="flex items-center gap-2 px-3 py-2.5 border-b border-outline">
                    <span
                      className="text-on-surface-dim cursor-grab active:cursor-grabbing select-none px-0.5 flex items-center"
                      title="Перетягніть для зміни порядку"
                    >
                      <GripVertical className="h-4 w-4" strokeWidth={1.75} />
                    </span>
                    <button
                      type="button"
                      onClick={() => ex.exercise && setInfoExercise(ex.exercise)}
                      disabled={!ex.exercise}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-sm text-on-surface truncate">{exName}</span>
                        {isNew && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-surface-elevated border border-outline-strong text-on-surface flex-shrink-0">
                            <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />
                            <span>Нова</span>
                          </span>
                        )}
                      </div>
                      {isNew && newMuscles && (
                        <p className="text-[11px] text-on-surface-subtle truncate mt-0.5">{newMuscles}</p>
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
                      className="w-7 h-7 rounded-lg bg-surface-elevated border border-outline hover:border-danger/40 hover:bg-danger/10 text-on-surface-dim hover:text-danger flex items-center justify-center transition flex-shrink-0"
                      title="Видалити вправу"
                      aria-label="Видалити вправу"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>

                  {/* Минулий раз */}
                  {lastSummary && (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-surface-elevated border-b border-outline">
                      <span className="text-[11px] text-on-surface-muted truncate">
                        Минулого разу:{' '}
                        <span className="font-mono tabular-nums text-on-surface">{lastSummary}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleApplyLastSets(ex.localId)}
                        className="px-2 py-0.5 rounded-lg bg-surface border border-outline-strong hover:border-primary/40 text-[10px] font-semibold text-on-surface whitespace-nowrap flex-shrink-0 inline-flex items-center gap-1 transition"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        <span>Підставити</span>
                      </button>
                    </div>
                  )}

                  {/* Нотатка до вправи */}
                  <div className="px-3 pt-2">
                    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface border border-outline focus-within:border-primary transition">
                      <MessageSquare className="h-3.5 w-3.5 text-on-surface-dim flex-shrink-0" strokeWidth={1.75} />
                      <input
                        type="text"
                        value={ex.note}
                        onChange={(e) =>
                          updateExercise(ex.localId, (cur) => ({ ...cur, note: e.target.value }))
                        }
                        placeholder="Коментар до вправи (необов'язково)"
                        className="flex-1 min-w-0 bg-transparent text-xs text-on-surface placeholder:text-on-surface-dim focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Заголовки колонок */}
                  <div className="flex items-center gap-1.5 px-4 pt-2 pb-1 text-[11px] text-on-surface-subtle font-medium">
                    <div className="w-7 text-center flex-shrink-0">#</div>
                    {ex.cols.reps && <div className="flex-1 min-w-0 text-center">Повт</div>}
                    {ex.cols.reps && ex.cols.weight && <div className="w-3 flex-shrink-0" />}
                    {ex.cols.weight && <div className="flex-1 min-w-0 text-center">Вага (кг)</div>}
                    {ex.cols.duration && (
                      <div className={`${compactExtraClass} text-center`}>Сек</div>
                    )}
                    {ex.cols.rpe && (
                      <div className={`${compactExtraClass} text-center`}>RPE</div>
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
                          className="flex items-center gap-1.5 px-1.5 py-1 rounded-xl bg-surface/70 border border-outline"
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
                              className="flex-1 min-w-0 px-2 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition"
                            />
                          )}

                          {ex.cols.reps && ex.cols.weight && (
                            <span className="w-3 text-center text-xs text-on-surface-dim flex-shrink-0">×</span>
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
                              className="flex-1 min-w-0 px-2 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition"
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
                              className={`${compactExtraClass} px-1.5 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition`}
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
                              className={`${compactExtraClass} px-1.5 py-1.5 bg-surface border border-outline rounded-lg text-center font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition`}
                            />
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteSet(ex.localId, st.localId)}
                            className="w-7 h-7 rounded-lg text-on-surface-dim hover:text-danger hover:bg-danger/10 flex items-center justify-center transition flex-shrink-0"
                            title="Видалити підхід"
                            aria-label="Видалити підхід"
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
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
              className="w-full py-3 rounded-2xl border border-dashed border-outline-strong bg-surface-card/60 hover:border-primary/50 text-sm font-semibold text-on-surface-muted hover:text-on-surface transition inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              <span>Додати вправу</span>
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
            className="bg-surface-card border border-outline-strong rounded-3xl p-6 w-full max-w-sm shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-center text-on-surface font-semibold text-base mb-1">Скасувати чернетку?</p>
            <p className="text-center text-on-surface-muted text-xs mb-5">
              Незбережене тренування не буде створено.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  onClose();
                }}
                className="w-full py-3 rounded-2xl font-semibold text-sm bg-danger/15 border border-danger/45 text-danger hover:bg-danger/25 transition"
              >
                Так, закрити
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="w-full py-2.5 rounded-2xl font-semibold text-sm bg-surface-elevated border border-outline-strong text-on-surface transition"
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
