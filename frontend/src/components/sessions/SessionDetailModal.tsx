import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { useSessionRealtime } from '../../hooks/useSessionRealtime';
import { haptic } from '../../hooks/useTelegram';
import { Exercise, SessionExercise, SessionExerciseSet } from '../../types';
import { ExerciseInfoModal } from '../modals/ExerciseInfoModal';
import { ExerciseSelectorModal } from '../modals/ExerciseSelectorModal';
import { FullscreenModal } from '../modals/FullscreenModal';
import { StepByStepModal } from './StepByStepModal';

const fmt2 = (n: number) => String(n).padStart(2, '0');

const formatElapsed = (startedAt: string | null | undefined): string => {
  if (!startedAt) return '00:00:00';
  const startMs = new Date(startedAt.endsWith('Z') ? startedAt : startedAt + 'Z').getTime();
  const ms = Math.max(0, Date.now() - startMs);
  const s = Math.floor(ms / 1000);
  return `${fmt2(Math.floor(s / 3600))}:${fmt2(Math.floor((s % 3600) / 60))}:${fmt2(s % 60)}`;
};

const formatDuration = (startedAt?: string | null, finishedAt?: string | null): string => {
  if (!startedAt) return '—';
  const endMs = finishedAt
    ? new Date(finishedAt.endsWith('Z') ? finishedAt : finishedAt + 'Z').getTime()
    : Date.now();
  const ms = endMs - new Date(startedAt.endsWith('Z') ? startedAt : startedAt + 'Z').getTime();
  const s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} год ${fmt2(m)} хв`;
  return `${m} хв`;
};

const getTodayStr = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const fmtVal = (v: number | string | null | undefined) =>
  v != null ? String(parseFloat(String(v))) : '';

// ─── SessionSetRow ─────────────────────────────────────────

interface SessionSetRowProps {
  canEditPlan: boolean;
  showDuration: boolean;
  set: SessionExerciseSet;
  idx: number;
  sessionId: number;
  seId: number;
  sessionStatus: string;
  onUpdated: (updatedSet: SessionExerciseSet) => void;
  onDelete: (setId: number) => void;
}

const SessionSetRow: React.FC<SessionSetRowProps> = ({
  canEditPlan,
  showDuration,
  set,
  idx,
  sessionId,
  seId,
  sessionStatus,
  onUpdated,
  onDelete,
}) => {
  const isPlanned = sessionStatus === 'PLANNED';
  const isActive = sessionStatus === 'IN_PROGRESS';
  const isDone = sessionStatus === 'DONE';

  const initReps = isPlanned
    ? fmtVal(set.planned_reps)
    : fmtVal(set.actual_reps ?? set.planned_reps);
  const initWeight = isPlanned
    ? fmtVal(set.planned_weight)
    : fmtVal(set.actual_weight ?? set.planned_weight);
  const initDur = isPlanned
    ? fmtVal(set.planned_duration_sec)
    : fmtVal(set.actual_duration_sec ?? set.planned_duration_sec);

  const [reps, setReps] = useState(initReps);
  const [weight, setWeight] = useState(initWeight);
  const [dur, setDur] = useState(initDur);
  const [saving, setSaving] = useState(false);
  const [warmupSaving, setWarmupSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const confirmDelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setReps(isPlanned ? fmtVal(set.planned_reps) : fmtVal(set.actual_reps ?? set.planned_reps));
    setWeight(isPlanned ? fmtVal(set.planned_weight) : fmtVal(set.actual_weight ?? set.planned_weight));
    setDur(isPlanned ? fmtVal(set.planned_duration_sec) : fmtVal(set.actual_duration_sec ?? set.planned_duration_sec));
  }, [
    set.id,
    set.planned_reps,
    set.planned_weight,
    set.planned_duration_sec,
    set.actual_reps,
    set.actual_weight,
    set.actual_duration_sec,
    isPlanned,
  ]);

  const buildPayload = () =>
    isPlanned
      ? {
          planned_reps: reps !== '' ? parseInt(reps, 10) : undefined,
          planned_weight: weight !== '' ? parseFloat(weight) : undefined,
          planned_duration_sec: dur !== '' ? parseInt(dur, 10) : undefined,
        }
      : {
          actual_reps: reps !== '' ? parseInt(reps, 10) : undefined,
          actual_weight: weight !== '' ? parseFloat(weight) : undefined,
          actual_duration_sec: dur !== '' ? parseInt(dur, 10) : undefined,
        };

  const handleComplete = async () => {
    if (isPlanned) return;
    setSaving(true);
    try {
      const updated = await api.updateSessionSet(sessionId, seId, set.id, {
        ...buildPayload(),
        completed: !set.completed,
      });
      haptic.success();
      onUpdated(updated);
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  const handleBlurSave = async () => {
    if (isPlanned && !canEditPlan) return;
    if (set.completed && !isPlanned) return;
    try {
      const updated = await api.updateSessionSet(sessionId, seId, set.id, buildPayload());
      onUpdated(updated);
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleWarmup = async () => {
    if (!canEditPlan) return;
    setWarmupSaving(true);
    try {
      const updated = await api.updateSessionSet(sessionId, seId, set.id, {
        is_warmup: !set.is_warmup,
      });
      onUpdated(updated);
    } catch (e) {
      console.error(e);
    } finally {
      setWarmupSaving(false);
    }
  };

  const handleDeleteClick = () => {
    if (!canEditPlan) return;
    if (!confirmDel) {
      setConfirmDel(true);
      confirmDelTimer.current = setTimeout(() => setConfirmDel(false), 3000);
    } else {
      if (confirmDelTimer.current) clearTimeout(confirmDelTimer.current);
      onDelete(set.id);
    }
  };

  const isWarmup = set.is_warmup;
  const isCompleted = set.completed;
  const showComplete = isActive || isDone;
  const inputDisabled = (isCompleted && !isPlanned) || (isPlanned && !canEditPlan);

  return (
    <div
      className={`flex items-center gap-1.5 px-2 py-2 rounded-xl transition-all ${
        isCompleted
          ? 'bg-emerald-900/20 border border-emerald-800/30'
          : isWarmup
          ? 'bg-amber-900/10 border border-amber-800/20'
          : 'bg-slate-800/60 border border-slate-700/50'
      }`}
    >
      <button
        onClick={handleToggleWarmup}
        disabled={warmupSaving || !canEditPlan}
        title={isWarmup ? 'Розминочний' : 'Звичайний підхід'}
        className="w-6 h-6 flex-shrink-0 flex items-center justify-center rounded hover:bg-slate-700 transition disabled:opacity-60"
      >
        {warmupSaving ? (
          <div className="w-3 h-3 border border-amber-400 border-t-transparent rounded-full animate-spin" />
        ) : isWarmup ? (
          <span className="text-sm">🔥</span>
        ) : (
          <span className="text-xs text-gray-500 font-mono">{idx + 1}</span>
        )}
      </button>

      <input
        type="number"
        inputMode="numeric"
        min="0"
        placeholder="повт"
        value={reps}
        onChange={(e) => setReps(e.target.value)}
        onBlur={handleBlurSave}
        disabled={inputDisabled}
        className="flex-1 min-w-0 text-center text-sm py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 disabled:opacity-40 transition"
      />

      <span className="text-gray-500 text-xs flex-shrink-0 select-none">×</span>

      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="0.5"
        placeholder="кг"
        value={weight}
        onChange={(e) => setWeight(e.target.value)}
        onBlur={handleBlurSave}
        disabled={inputDisabled}
        className="flex-1 min-w-0 text-center text-sm py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 disabled:opacity-40 transition"
      />

      {showDuration && (
        <input
          type="number"
          inputMode="numeric"
          min="0"
          placeholder="с"
          value={dur}
          onChange={(e) => setDur(e.target.value)}
          onBlur={handleBlurSave}
          disabled={inputDisabled}
          className="w-12 text-center text-sm py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-cyan-300 placeholder-gray-600 focus:outline-none focus:border-cyan-500 disabled:opacity-40 transition"
        />
      )}

      {showComplete && (
        <button
          onClick={handleComplete}
          disabled={saving}
          className={`w-8 h-8 flex-shrink-0 rounded-lg flex items-center justify-center text-sm transition ${
            isCompleted
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-700 text-gray-400 hover:bg-emerald-700/50 hover:text-emerald-400'
          }`}
        >
          {saving ? (
            <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
          ) : (
            '✓'
          )}
        </button>
      )}

      {canEditPlan && (
        <button
          onClick={handleDeleteClick}
          className={`w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center text-xs transition ${
            confirmDel
              ? 'bg-red-600 text-white'
              : 'text-gray-600 hover:text-red-400 hover:bg-red-900/20'
          }`}
        >
          {confirmDel ? '!' : '✕'}
        </button>
      )}
    </div>
  );
};

// ─── SessionExerciseBlock ──────────────────────────────────

interface SessionExerciseBlockProps {
  canEditPlan: boolean;
  se: SessionExercise;
  sessionId: number;
  sessionStatus: string;
  onSetUpdated: (updatedSet: SessionExerciseSet) => void;
  onSetDeleted: (setId: number) => void;
  onAddSet: () => void;
  onRemove: () => void;
  onInfoOpen: (ex: Exercise | null | undefined) => void;
  isDragging: boolean;
  isDragOver: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

const SessionExerciseBlock: React.FC<SessionExerciseBlockProps> = ({
  canEditPlan,
  se,
  sessionId,
  sessionStatus,
  onSetUpdated,
  onSetDeleted,
  onAddSet,
  onRemove,
  onInfoOpen,
  isDragging,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}) => {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const removeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ex = se.exercise;
  const firstImg = (ex?.media || []).find((m) => m.media_type === 'image');
  const isActive = sessionStatus === 'IN_PROGRESS';

  const [showDuration, setShowDuration] = useState(() =>
    (se.sets || []).some((s) => (s.planned_duration_sec || 0) > 0 || (s.actual_duration_sec || 0) > 0)
  );

  const handleRemoveClick = () => {
    if (!canEditPlan) return;
    if (!confirmRemove) {
      setConfirmRemove(true);
      removeTimer.current = setTimeout(() => setConfirmRemove(false), 3000);
    } else {
      if (removeTimer.current) clearTimeout(removeTimer.current);
      onRemove();
    }
  };

  const [editingNote, setEditingNote] = useState(false);
  const [noteValue, setNoteValue] = useState(se.note || '');
  const noteInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setNoteValue(se.note || '');
  }, [se.note]);

  const handleNoteBlur = async () => {
    setEditingNote(false);
    if (!canEditPlan) return;
    if (noteValue !== (se.note || '')) {
      try {
        await api.updateSessionExercise(sessionId, se.id, { note: noteValue || null });
      } catch (e) {
        console.error(e);
      }
    }
  };

  const openNoteEdit = () => {
    if (!canEditPlan) return;
    setEditingNote(true);
    setTimeout(() => noteInputRef.current?.focus(), 50);
  };

  const lastSetsSummary =
    se.last_sets && se.last_sets.length > 0
      ? se.last_sets
          .slice(0, 4)
          .map((ls) => {
            if (ls.duration_sec && !ls.reps) return `${ls.duration_sec}с`;
            if (ls.weight != null && ls.reps != null) return `${ls.weight}×${ls.reps}`;
            if (ls.reps != null) return `${ls.reps} повт`;
            return '';
          })
          .filter(Boolean)
          .join(', ')
      : null;

  return (
    <div
      draggable={canEditPlan}
      onDragStart={canEditPlan ? onDragStart : undefined}
      onDragOver={canEditPlan ? onDragOver : undefined}
      onDrop={canEditPlan ? onDrop : undefined}
      onDragEnd={canEditPlan ? onDragEnd : undefined}
      className={`bg-slate-900 border rounded-2xl overflow-hidden transition-all ${
        isDragOver
          ? 'border-blue-500 bg-slate-800/80 scale-[1.01]'
          : isDragging
          ? 'border-slate-700 opacity-40'
          : 'border-slate-800'
      }`}
    >
      <div className="flex items-center gap-2.5 p-3">
        {canEditPlan && (
          <div className="text-gray-600 text-base cursor-grab active:cursor-grabbing select-none flex-shrink-0">
            ⠿
          </div>
        )}

        <div
          className="w-10 h-10 rounded-xl overflow-hidden bg-slate-800 flex items-center justify-center flex-shrink-0 cursor-pointer"
          onClick={() => onInfoOpen(ex)}
        >
          {firstImg ? (
            <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
          ) : (
            <span className="text-lg">💪</span>
          )}
        </div>

        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onInfoOpen(ex)}>
          <p className="text-sm font-bold text-white truncate">{ex?.name || '—'}</p>
          {lastSetsSummary && (
            <p className="text-[11px] text-cyan-400/85 truncate mt-0.5">
              ↺ Минулого разу: {lastSetsSummary}
            </p>
          )}
          {ex?.personal_note && (
            <p className="text-[11px] text-amber-400/85 truncate mt-0.5">
              📌 {ex.personal_note}
            </p>
          )}
        </div>

        <button
          onClick={() => setShowDuration((v) => !v)}
          className={`text-[11px] px-2 py-1 rounded-lg border transition flex-shrink-0 ${
            showDuration
              ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
              : 'text-gray-500 border-slate-700 hover:text-gray-300'
          }`}
          title="Показати/приховати секунди"
        >
          ⏱
        </button>

        {canEditPlan && (
          <button
            onClick={openNoteEdit}
            className="text-gray-500 hover:text-blue-400 text-sm px-1 flex-shrink-0 transition"
            title="Нотатка тренування"
          >
            ✏️
          </button>
        )}

        {canEditPlan && (
          <button
            onClick={handleRemoveClick}
            className={`text-xs px-2 py-1 rounded-lg transition flex-shrink-0 border ${
              confirmRemove
                ? 'bg-red-600/20 text-red-400 border-red-800'
                : 'text-gray-600 border-slate-700 hover:text-red-400 hover:border-red-900'
            }`}
          >
            {confirmRemove ? 'Видалити?' : '✕'}
          </button>
        )}
      </div>

      {/* Коментар сесії */}
      {editingNote && canEditPlan ? (
        <div className="px-3 pb-2 flex items-start gap-2">
          <textarea
            ref={noteInputRef}
            value={noteValue}
            onChange={(e) => setNoteValue(e.target.value)}
            onBlur={handleNoteBlur}
            placeholder="Коментар на це тренування..."
            rows={2}
            className="flex-1 text-xs bg-slate-800 border border-blue-700/60 rounded-xl px-3 py-2 text-gray-300 placeholder-gray-600 focus:outline-none resize-none"
          />
          <button
            onMouseDown={(e) => {
              e.preventDefault();
              handleNoteBlur();
            }}
            className="w-9 h-9 flex items-center justify-center bg-blue-600 hover:bg-blue-500 rounded-xl text-white transition flex-shrink-0"
          >
            ✓
          </button>
        </div>
      ) : noteValue ? (
        <div
          className={`mx-3 mb-2 px-2.5 py-1.5 bg-slate-800/60 border border-slate-700/50 rounded-lg ${
            canEditPlan ? 'cursor-pointer hover:border-slate-600' : ''
          } transition`}
          onClick={openNoteEdit}
        >
          <p className="text-xs text-gray-400">💬 {noteValue}</p>
        </div>
      ) : null}

      <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] text-gray-600 uppercase tracking-wider">
        <div className="w-6" />
        <div className="flex-1 text-center">Повт</div>
        <div className="w-3" />
        <div className="flex-1 text-center">Вага (кг)</div>
        {showDuration && <div className="w-12 text-center">Сек</div>}
        {(isActive || sessionStatus === 'DONE') && <div className="w-8" />}
        {canEditPlan && <div className="w-7" />}
      </div>

      <div className="px-2 pb-2 space-y-1">
        {se.sets.map((set, i) => (
          <SessionSetRow
            key={set.id}
            canEditPlan={canEditPlan}
            showDuration={showDuration}
            set={set}
            idx={i}
            sessionId={sessionId}
            seId={se.id}
            sessionStatus={sessionStatus}
            onUpdated={onSetUpdated}
            onDelete={onSetDeleted}
          />
        ))}

        {canEditPlan && (
          <button
            onClick={onAddSet}
            className="w-full text-xs text-gray-500 hover:text-blue-400 py-1.5 flex items-center justify-center gap-1 transition rounded-lg hover:bg-blue-900/10"
          >
            <span className="text-base leading-none">+</span> підхід
          </button>
        )}
      </div>
    </div>
  );
};

// ─── SessionDetailModal ────────────────────────────────────

interface SessionDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId: number | null;
  onUpdate: () => void;
  zIndex?: number;
}

export const SessionDetailModal: React.FC<SessionDetailModalProps> = ({
  isOpen,
  onClose,
  sessionId,
  onUpdate,
  zIndex = 150,
}) => {
  const queryClient = useQueryClient();
  const { data: user } = useQuery({ queryKey: ['me'], queryFn: api.getMe, enabled: isOpen });
  const {
    data: session,
    isLoading: loading,
    refetch,
  } = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => api.getSession(sessionId!),
    enabled: isOpen && !!sessionId,
  });

  const { isConnected } = useSessionRealtime(sessionId, isOpen);

  const [timer, setTimer] = useState('00:00:00');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateSaved, setTemplateSaved] = useState(false);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isExerciseSelectorOpen, setIsExerciseSelectorOpen] = useState(false);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [isStepByStepOpen, setIsStepByStepOpen] = useState(false);
  const [showStepHint, setShowStepHint] = useState(false);
  const progressBarRef = useRef<HTMLButtonElement>(null);

  const [dragSrcId, setDragSrcId] = useState<number | null>(null);
  const [dragOverId, setDragOverId] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setConfirmFinish(false);
      setConfirmDelete(false);
      setTemplateSaved(false);
      setDragSrcId(null);
      setDragOverId(null);
    }
  }, [isOpen, sessionId]);

  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (session?.status === 'IN_PROGRESS' && session.started_at) {
      setTimer(formatElapsed(session.started_at));
      timerRef.current = setInterval(() => setTimer(formatElapsed(session.started_at)), 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [session?.status, session?.started_at]);

  const todayStr = getTodayStr();
  const isPlanned = session?.status === 'PLANNED';
  const isActive = session?.status === 'IN_PROGRESS';
  const isDone = session?.status === 'DONE';

  const isOwner = !!(session && user && session.owner_id === user.id);
  const isViewingAsTrainer = !!(session && user && session.owner_id !== user.id);
  const canEditPlan = session
    ? isOwner
      ? session.trainer_id == null || session.is_editable_by_student !== false
      : true
    : true;

  const canStart = isPlanned && (session?.planned_date || '') <= todayStr;
  const canResume = isDone;

  const exercises = session?.exercises || [];
  const completedSets = exercises.flatMap((se) => se.sets).filter((s) => s.completed).length;
  const totalSets = exercises.flatMap((se) => se.sets).length;

  const statusLabel = isActive ? `⏱ ${timer}` : isDone ? '✓ Виконано' : '📅 Заплановано';

  const patchLocalSession = (updater: (prev: any) => any) => {
    queryClient.setQueryData(['session', sessionId], (old: any) => (old ? updater(old) : old));
  };

  const handleToggleLock = async () => {
    if (!session) return;
    try {
      const updated = await api.updateSession(session.id, {
        is_editable_by_student: !session.is_editable_by_student,
      });
      patchLocalSession((prev) => ({ ...prev, is_editable_by_student: updated.is_editable_by_student }));
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleStart = async () => {
    if (!session) return;
    try {
      const updated = await api.startSession(session.id);
      haptic.medium();
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      onUpdate();
      setShowStepHint(true);
      setTimeout(() => {
        progressBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
      setTimeout(() => setShowStepHint(false), 5000);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleResume = async () => {
    if (!session) return;
    try {
      const updated = await api.resumeSession(session.id);
      patchLocalSession((prev) => ({ ...prev, ...updated }));
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleFinish = async () => {
    if (!session) return;
    if (!confirmFinish) {
      setConfirmFinish(true);
      finishTimerRef.current = setTimeout(() => setConfirmFinish(false), 4000);
      return;
    }
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    try {
      await api.finishSession(session.id);
      haptic.success();
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      onUpdate();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleCompleteAll = async () => {
    if (!session) return;
    try {
      const updated = await api.completeAllSessionSets(session.id);
      haptic.success();
      queryClient.setQueryData(['session', session.id], updated);
      onUpdate();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!session || savingTemplate) return;
    setSavingTemplate(true);
    try {
      await api.saveSessionAsTemplate(session.id);
      haptic.success();
      setTemplateSaved(true);
      queryClient.invalidateQueries({ queryKey: ['workout-days'] });
      setTimeout(() => setTemplateSaved(false), 3000);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDelete = async () => {
    if (!session || !canEditPlan) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      deleteTimerRef.current = setTimeout(() => setConfirmDelete(false), 3500);
      return;
    }
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    try {
      await api.deleteSession(session.id);
      onUpdate();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleAddExercises = async (exerciseIds: number[]) => {
    if (!session || !canEditPlan) return;
    for (const id of exerciseIds) {
      await api.addExerciseToSession(session.id, { exercise_id: id });
    }
    await refetch();
    onUpdate();
  };

  const handleRemoveExercise = async (seId: number) => {
    if (!session || !canEditPlan) return;
    await api.removeExerciseFromSession(session.id, seId);
    await refetch();
    onUpdate();
  };

  const handleSetUpdated = (seId: number, updatedSet: SessionExerciseSet) => {
    patchLocalSession((prev) => ({
      ...prev,
      exercises: (prev.exercises || []).map((se: SessionExercise) =>
        se.id === seId
          ? { ...se, sets: se.sets.map((s) => (s.id === updatedSet.id ? updatedSet : s)) }
          : se
      ),
    }));
  };

  const handleSetDeleted = async (seId: number, setId: number) => {
    if (!session || !canEditPlan) return;
    try {
      await api.deleteSessionSet(session.id, seId, setId);
      patchLocalSession((prev) => ({
        ...prev,
        exercises: (prev.exercises || []).map((se: SessionExercise) =>
          se.id === seId ? { ...se, sets: se.sets.filter((s) => s.id !== setId) } : se
        ),
      }));
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleAddSet = async (se: SessionExercise) => {
    if (!session || !canEditPlan) return;
    const lastSet = se.sets[se.sets.length - 1];
    try {
      let newSet = await api.addSetToSessionExercise(session.id, se.id, {
        planned_reps: lastSet?.planned_reps ?? undefined,
        planned_weight: lastSet?.planned_weight
          ? parseFloat(String(lastSet.planned_weight))
          : undefined,
        planned_duration_sec: lastSet?.planned_duration_sec ?? undefined,
        is_warmup: false,
      });

      if (isDone) {
        newSet = await api.updateSessionSet(session.id, se.id, newSet.id, {
          actual_reps: newSet.planned_reps,
          actual_weight: newSet.planned_weight,
          actual_duration_sec: newSet.planned_duration_sec,
          completed: true,
        });
      }

      patchLocalSession((prev) => ({
        ...prev,
        exercises: (prev.exercises || []).map((s: SessionExercise) =>
          s.id === se.id ? { ...s, sets: [...s.sets, newSet] } : s
        ),
      }));
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const handleDragStart = (seId: number) => setDragSrcId(seId);
  const handleDragOver = (e: React.DragEvent, seId: number) => {
    e.preventDefault();
    if (seId !== dragSrcId) setDragOverId(seId);
  };
  const handleDrop = async (targetId: number) => {
    if (!session || !canEditPlan || dragSrcId === null || dragSrcId === targetId) {
      setDragSrcId(null);
      setDragOverId(null);
      return;
    }
    const list = [...exercises];
    const srcIdx = list.findIndex((se) => se.id === dragSrcId);
    const tgtIdx = list.findIndex((se) => se.id === targetId);
    if (srcIdx === -1 || tgtIdx === -1) return;
    const [moved] = list.splice(srcIdx, 1);
    list.splice(tgtIdx, 0, moved);
    const reordered = list.map((se, i) => ({ ...se, position: i + 1 }));
    patchLocalSession((prev) => ({ ...prev, exercises: reordered }));
    setDragSrcId(null);
    setDragOverId(null);
    try {
      await api.reorderSessionExercises(
        session.id,
        reordered.map((se) => ({ se_id: se.id, position: se.position }))
      );
      onUpdate();
    } catch (e) {
      console.error(e);
      refetch();
    }
  };
  const handleDragEnd = () => {
    setDragSrcId(null);
    setDragOverId(null);
  };

  return (
    <>
      <FullscreenModal
        isOpen={isOpen}
        onClose={onClose}
        title={session?.title || '…'}
        zIndex={zIndex}
        headerCenter={
          session ? (
            <div className="flex items-center gap-1.5">
              {isConnected && (
                <span
                  className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"
                  title="Live-синхронізація активна"
                />
              )}
              <span
                className={`text-xs font-mono px-2 py-1 rounded-full border ${
                  isActive
                    ? 'bg-amber-900/30 border-amber-700 text-amber-400'
                    : isDone
                    ? 'bg-emerald-900/20 border-emerald-800 text-emerald-400'
                    : 'bg-slate-800 border-slate-700 text-gray-400'
                }`}
              >
                {statusLabel}
              </span>
            </div>
          ) : undefined
        }
      >
        {loading && (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && session && (
          <div className="p-4 space-y-3">
            {/* Статус блокування для учня / перемикач для тренера */}
            {isViewingAsTrainer && (
              <button
                onClick={handleToggleLock}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl border text-xs font-semibold transition ${
                  session.is_editable_by_student
                    ? 'bg-slate-900 border-slate-800 text-gray-300'
                    : 'bg-amber-900/20 border-amber-800/40 text-amber-300'
                }`}
              >
                <span>
                  {session.is_editable_by_student
                    ? '🔓 Учень може редагувати план'
                    : '🔒 Редагування плану учнем заблоковано'}
                </span>
                <span className="text-blue-400">Змінити</span>
              </button>
            )}

            {!canEditPlan && (
              <div className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-gray-400 flex items-center gap-2">
                <span>🔒</span>
                <span>План закріплено тренером. Ви можете записувати фактичні результати й завершувати підходи.</span>
              </div>
            )}

            {session.description && (
              <div className="px-1">
                <p className="text-xs text-gray-400 leading-relaxed">{session.description}</p>
              </div>
            )}

            {isActive && totalSets > 0 && (
              <button
                ref={progressBarRef}
                onClick={() => setIsStepByStepOpen(true)}
                className={`w-full border rounded-2xl p-3 transition-all duration-500 group ${
                  showStepHint
                    ? 'border-blue-400 bg-blue-900/20 shadow-lg shadow-blue-500/20 animate-pulse'
                    : 'bg-slate-900 border-slate-700 hover:border-blue-600 hover:bg-blue-900/10'
                }`}
              >
                <div className="flex justify-between text-xs text-gray-400 mb-1.5">
                  <span className="flex items-center gap-1.5">
                    <span className="text-blue-500 text-base">📋</span>
                    <span>Підходів виконано</span>
                    {showStepHint ? (
                      <span className="text-[10px] text-blue-400 font-bold ml-1">
                        Натисніть для покрокового режиму!
                      </span>
                    ) : (
                      <span className="text-[10px] text-blue-500 opacity-0 group-hover:opacity-100 transition">
                        → покроковий режим
                      </span>
                    )}
                  </span>
                  <span className="font-bold text-white">
                    {completedSets} / {totalSets}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{
                      width: totalSets > 0 ? `${(completedSets / totalSets) * 100}%` : '0%',
                    }}
                  />
                </div>
              </button>
            )}

            {isDone && session.started_at && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex items-center gap-4">
                <span className="text-2xl">⏱</span>
                <div>
                  <p className="text-xs text-gray-400">Тривалість</p>
                  <p className="text-sm font-bold text-white">
                    {formatDuration(session.started_at, session.finished_at)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Підходів</p>
                  <p className="text-sm font-bold text-emerald-400">
                    {completedSets} / {totalSets}
                  </p>
                </div>
              </div>
            )}

            {exercises.length === 0 && (
              <div className="border border-dashed border-slate-700 rounded-2xl p-8 text-center">
                <div className="text-4xl mb-3">💪</div>
                <p className="text-gray-500 text-sm">Вправ ще немає</p>
              </div>
            )}

            {exercises.map((se) => (
              <SessionExerciseBlock
                key={se.id}
                canEditPlan={canEditPlan}
                se={se}
                sessionId={session.id}
                sessionStatus={session.status}
                onSetUpdated={(updatedSet) => handleSetUpdated(se.id, updatedSet)}
                onSetDeleted={(setId) => handleSetDeleted(se.id, setId)}
                onAddSet={() => handleAddSet(se)}
                onRemove={() => handleRemoveExercise(se.id)}
                onInfoOpen={(ex) => ex && setInfoExercise(ex)}
                isDragging={dragSrcId === se.id}
                isDragOver={dragOverId === se.id}
                onDragStart={() => handleDragStart(se.id)}
                onDragOver={(e) => handleDragOver(e, se.id)}
                onDrop={() => handleDrop(se.id)}
                onDragEnd={handleDragEnd}
              />
            ))}

            {canEditPlan && (
              <button
                onClick={() => setIsExerciseSelectorOpen(true)}
                className="w-full py-3 rounded-2xl text-sm font-bold text-emerald-400 border border-dashed border-emerald-800 hover:bg-emerald-900/20 transition flex items-center justify-center gap-2"
              >
                <span className="text-lg">+</span> Додати вправу
              </button>
            )}

            <div className="space-y-2 pt-1">
              {canStart && (
                <button
                  onClick={handleStart}
                  className="w-full py-3.5 rounded-2xl font-bold text-sm bg-amber-600 hover:bg-amber-500 transition"
                >
                  ▶ Почати тренування
                </button>
              )}

              {isPlanned && !canStart && (
                <div className="w-full py-3 rounded-2xl text-center text-sm text-gray-500 border border-slate-800">
                  📅 Заплановано на{' '}
                  {new Date(session.planned_date + 'T00:00:00').toLocaleDateString('uk-UA', {
                    day: 'numeric',
                    month: 'long',
                  })}
                </div>
              )}

              {isActive && totalSets > completedSets && (
                <button
                  onClick={handleCompleteAll}
                  className="w-full py-2.5 rounded-2xl font-bold text-xs bg-slate-900 border border-slate-800 text-blue-400 hover:bg-slate-800 transition"
                >
                  ✓ Позначити всі підходи виконаними
                </button>
              )}

              {isActive && (
                <button
                  onClick={handleFinish}
                  className={`w-full py-3.5 rounded-2xl font-bold text-sm transition ${
                    confirmFinish
                      ? 'bg-emerald-600 animate-pulse'
                      : 'bg-slate-800 border border-slate-700 text-emerald-400 hover:bg-emerald-900/20'
                  }`}
                >
                  {confirmFinish ? '⚠️ Натисніть ще раз — завершити' : '✓ Завершити тренування'}
                </button>
              )}

              {canResume && (
                <button
                  onClick={handleResume}
                  className="w-full py-3 rounded-2xl font-bold text-sm bg-slate-800 border border-amber-800/50 text-amber-400 hover:bg-amber-900/20 transition"
                >
                  ↩ Продовжити тренування
                </button>
              )}

              <button
                onClick={handleSaveAsTemplate}
                disabled={savingTemplate}
                className={`w-full py-2.5 rounded-2xl font-bold text-xs border transition ${
                  templateSaved
                    ? 'bg-emerald-900/30 border-emerald-700 text-emerald-400'
                    : 'bg-slate-900 border-slate-800 text-gray-300 hover:border-blue-700 hover:text-blue-400'
                }`}
              >
                {savingTemplate
                  ? '⏳ Збереження...'
                  : templateSaved
                  ? '✓ Збережено в Галерею як шаблон'
                  : '📋 Зберегти як шаблон тренування'}
              </button>

              {canEditPlan && (
                <button
                  onClick={handleDelete}
                  className={`w-full py-2.5 rounded-2xl font-bold text-xs transition border ${
                    confirmDelete
                      ? 'bg-red-600 border-red-500 text-white'
                      : 'bg-transparent border-slate-800 text-gray-500 hover:border-red-900 hover:text-red-400'
                  }`}
                >
                  {confirmDelete ? '⚠️ Підтвердити видалення' : '🗑 Видалити тренування'}
                </button>
              )}
            </div>

            <div className="h-8" />
          </div>
        )}
      </FullscreenModal>

      <ExerciseSelectorModal
        isOpen={isExerciseSelectorOpen}
        onClose={() => setIsExerciseSelectorOpen(false)}
        onAddExercises={handleAddExercises}
        zIndex={zIndex + 50}
      />

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        myUserId={user?.id}
        zIndex={zIndex + 60}
      />

      {session && (
        <StepByStepModal
          isOpen={isStepByStepOpen}
          onClose={() => setIsStepByStepOpen(false)}
          session={session}
          myUserId={user?.id}
          onSetUpdated={(seId, updatedSet) => handleSetUpdated(seId, updatedSet)}
          zIndex={zIndex + 70}
        />
      )}
    </>
  );
};
