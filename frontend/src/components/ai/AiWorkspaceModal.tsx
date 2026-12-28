import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { haptic } from '../../hooks/useTelegram';
import type {
  AiExerciseDraft,
  AiModelName,
  AiProgramDraft,
  AiSessionDraft,
  AiTemplateExerciseDraft,
  AiWorkoutDayDraft,
  AiWorkspaceDraftItem,
  Exercise,
  MuscleGroup,
  MuscleRole,
  Tag,
  TrackingType,
  TrainingSession,
} from '../../types';
import { formatNum } from '../../utils/format';
import { DEFAULT_ROLE_WEIGHTS, ROLE_LABELS } from '../../utils/muscles';
import { BodyMapSvg } from '../muscles/BodyMapSvg';
import { CalendarPickerModal, toDateStr } from '../modals/CalendarPickerModal';
import { ExerciseInfoModal } from '../modals/ExerciseInfoModal';
import { ExerciseSelectorModal } from '../modals/ExerciseSelectorModal';
import { FullscreenModal } from '../modals/FullscreenModal';
import { MusclePickerModal } from '../modals/MusclePickerModal';
import { TagPickerModal } from '../modals/TagPickerModal';
import { DraftExerciseCard } from './DraftExerciseCard';
import { ExerciseMediaGenerator } from './ExerciseMediaGenerator';

const MODEL_LABELS: Record<AiModelName, string> = {
  'gemini-3.5-flash-lite': '⚡ Flash-Lite',
  'gemini-helium': '🚀 Helium',
};

const KIND_META: Record<AiWorkspaceDraftItem['kind'], { icon: string; badge: string; color: string }> = {
  exercise_create: { icon: '✨', badge: 'Нова вправа', color: 'text-teal-300 border-teal-500/40 bg-teal-950/30' },
  exercise_update: { icon: '✏️', badge: 'Оновлення вправи', color: 'text-amber-300 border-amber-500/40 bg-amber-950/30' },
  workout_day_create: { icon: '📝', badge: 'Новий шаблон', color: 'text-blue-300 border-blue-500/40 bg-blue-950/30' },
  workout_day_update: { icon: '✏️', badge: 'Оновлення шаблону', color: 'text-amber-300 border-amber-500/40 bg-amber-950/30' },
  program_create: { icon: '📋', badge: 'Нова програма', color: 'text-indigo-300 border-indigo-500/40 bg-indigo-950/30' },
  program_update: { icon: '✏️', badge: 'Оновлення програми', color: 'text-amber-300 border-amber-500/40 bg-amber-950/30' },
  session_plan: { icon: '📅', badge: 'Тренування', color: 'text-fuchsia-300 border-fuchsia-500/40 bg-fuchsia-950/30' },
};

const ROLES: MuscleRole[] = ['primary', 'secondary', 'stabilizer'];
const REST_PRESETS = [30, 60, 90, 120, 180];
const PICK_MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];

function getSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of PICK_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* ignore */
    }
  }
  return '';
}

function extFromMime(mime: string): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (base.includes('mp4') || base.includes('m4a')) return 'm4a';
  if (base.includes('ogg')) return 'ogg';
  if (base.includes('wav')) return 'wav';
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3';
  return 'webm';
}

function refToTempId(ref?: string | null): string | null {
  if (!ref) return null;
  const s = ref.trim();
  if (!s) return null;
  return s.startsWith('draft:') ? s.slice(6) || null : s;
}

function parseIsoDate(iso?: string | null): Date {
  const parts = (iso || '').split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

interface AiWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAnswer: string;
  initialItems: AiWorkspaceDraftItem[];
  model: AiModelName;
  onModelChange: (next: AiModelName) => void;
  onOpenSession?: (sessionId: number) => void;
  zIndex?: number;
}

export const AiWorkspaceModal: React.FC<AiWorkspaceModalProps> = ({
  isOpen,
  onClose,
  initialAnswer,
  initialItems,
  model,
  onModelChange,
  onOpenSession,
  zIndex = 160,
}) => {
  const queryClient = useQueryClient();
  const { data: allMuscleGroups = [] } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });

  const { data: allTags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: api.getTags,
    enabled: isOpen,
  });

  const [answerText, setAnswerText] = useState(initialAnswer);
  const [modelUsed, setModelUsed] = useState<string>(model);
  const [items, setItems] = useState<AiWorkspaceDraftItem[]>(initialItems);
  const [activeTempId, setActiveTempId] = useState<string | null>(initialItems[0]?.temp_id ?? null);

  // Реальні ID вже збережених чернеток
  const [savedExerciseIds, setSavedExerciseIds] = useState<Record<string, number>>({});
  const [savedWorkoutDayIds, setSavedWorkoutDayIds] = useState<Record<string, number>>({});
  const [savedProgramIds, setSavedProgramIds] = useState<Record<string, number>>({});
  const [savedSessionIds, setSavedSessionIds] = useState<Record<string, number>>({});
  const [pendingMediaByTempId, setPendingMediaByTempId] = useState<Record<string, File[]>>({});

  // Локальні UI стани
  const [exSubTabByTempId, setExSubTabByTempId] = useState<Record<string, 'basic' | 'muscles'>>({});
  const [activeProgramDayIdx, setActiveProgramDayIdx] = useState<Record<string, number>>({});
  const [notifyByTempId, setNotifyByTempId] = useState<Record<string, boolean>>({});
  const [showRestPickerFor, setShowRestPickerFor] = useState<string | null>(null);
  const [savingTempId, setSavingTempId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  // Drag-and-drop порядок вправ
  const [dragSrcIdx, setDragSrcIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Вторинні пікери
  const [musclePickerOpen, setMusclePickerOpen] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [exSelectorTarget, setExSelectorTarget] = useState<{ kind: 'tpl' | 'prog' | 'sess'; dayIdx?: number } | null>(null);

  // Нижнє поле уточнення / запитання
  const [followUpText, setFollowUpText] = useState('');
  const [isSendingFollowUp, setIsSendingFollowUp] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setAnswerText(initialAnswer);
    setModelUsed(model);
    setItems(initialItems);
    setActiveTempId(initialItems[0]?.temp_id ?? null);
    setSavedExerciseIds({});
    setSavedWorkoutDayIds({});
    setSavedProgramIds({});
    setSavedSessionIds({});
    setPendingMediaByTempId({});
    setExSubTabByTempId({});
    setActiveProgramDayIdx({});
    setShowRestPickerFor(null);
    const notifyInit: Record<string, boolean> = {};
    for (const it of initialItems) {
      if (it.kind === 'session_plan' && it.session_draft?.assign_to_student_id) {
        notifyInit[it.temp_id] = true;
      }
    }
    setNotifyByTempId(notifyInit);
    setErrorMsg(null);
    setToastMsg(null);
    setConfirmClose(false);
    setFollowUpText('');
  }, [isOpen, initialAnswer, initialItems]);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          /* ignore */
        }
      });
      streamRef.current = null;
    }
    setIsRecording(false);
  }, []);

  useEffect(() => () => stopStream(), [stopStream]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2500);
  };

  const muscleById = useMemo(
    () => new Map<number, MuscleGroup>(allMuscleGroups.map((g) => [g.id, g])),
    [allMuscleGroups]
  );

  const isItemSaved = useCallback(
    (item: AiWorkspaceDraftItem) =>
      savedExerciseIds[item.temp_id] !== undefined ||
      savedWorkoutDayIds[item.temp_id] !== undefined ||
      savedProgramIds[item.temp_id] !== undefined ||
      savedSessionIds[item.temp_id] !== undefined,
    [savedExerciseIds, savedWorkoutDayIds, savedProgramIds, savedSessionIds]
  );

  const unsavedItems = useMemo(() => items.filter((it) => !isItemSaved(it)), [items, isItemSaved]);
  const activeItem = items.find((it) => it.temp_id === activeTempId) || items[0] || null;

  const updateItem = (tempId: string, updater: (cur: AiWorkspaceDraftItem) => AiWorkspaceDraftItem) => {
    setItems((prev) => prev.map((it) => (it.temp_id === tempId ? updater(it) : it)));
  };

  const resolveDraftExercise = (ref?: string | null): AiWorkspaceDraftItem | undefined => {
    const tid = refToTempId(ref);
    if (!tid) return undefined;
    return items.find((x) => x.temp_id === tid);
  };

  const persistSingleItem = async (
    tempId: string,
    ctx: {
      exMap: Record<string, number>;
      wdMap: Record<string, number>;
      progMap: Record<string, number>;
      sessMap: Record<string, number>;
      listSnapshot: AiWorkspaceDraftItem[];
    },
    stack: Set<string> = new Set()
  ): Promise<void> => {
    if (stack.has(tempId)) return;
    stack.add(tempId);

    const item = ctx.listSnapshot.find((x) => x.temp_id === tempId);
    if (!item) return;

    if (
      ctx.exMap[tempId] !== undefined ||
      ctx.wdMap[tempId] !== undefined ||
      ctx.progMap[tempId] !== undefined ||
      ctx.sessMap[tempId] !== undefined
    ) {
      return;
    }

    for (const depId of item.depends_on || []) {
      await persistSingleItem(depId, ctx, stack);
    }

    if ((item.kind === 'exercise_create' || item.kind === 'exercise_update') && item.exercise_draft) {
      const ed = item.exercise_draft;
      const payload = {
        name: ed.name.trim() || 'Нова вправа',
        tracking_type: ed.tracking_type,
        description: ed.description || null,
        details: ed.details || null,
        is_system: false,
        muscles: (ed.muscles || []).map((m) => ({
          muscle_group_id: m.muscle_group_id,
          role: m.role,
          activation_weight: Number(Number(m.activation_weight).toFixed(2)),
        })),
        tag_names: ed.tag_names || [],
      };
      const saved =
        item.kind === 'exercise_update' && item.exercise_id
          ? await api.updateExercise(item.exercise_id, payload)
          : await api.createExercise(payload);

      if (ed.personal_note && ed.personal_note.trim()) {
        await api.updateExerciseNote(saved.id, ed.personal_note.trim());
      }
      const mediaFiles = pendingMediaByTempId[tempId] || [];
      for (const file of mediaFiles) {
        await api.uploadExerciseMedia(saved.id, file);
      }
      ctx.exMap[tempId] = saved.id;
      setSavedExerciseIds((prev) => ({ ...prev, [tempId]: saved.id }));
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
      return;
    }

    if ((item.kind === 'workout_day_create' || item.kind === 'workout_day_update') && item.workout_day_draft) {
      const wd = item.workout_day_draft;
      const exercisesPayload = (wd.exercises || [])
        .map((ex) => {
          const refTid = refToTempId(ex.exercise_ref);
          const resolvedId = ex.exercise_id ?? (refTid ? ctx.exMap[refTid] : undefined);
          if (!resolvedId) return null;
          return { exercise_id: resolvedId, note: ex.note || null, sets: ex.sets || [] };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const savedDay = await api.saveWorkoutDayFromDraft({
        workout_day_id: item.kind === 'workout_day_update' ? item.workout_day_id : null,
        title: wd.title.trim() || 'Шаблон',
        description: wd.description || null,
        exercises: exercisesPayload,
      });
      ctx.wdMap[tempId] = savedDay.id;
      setSavedWorkoutDayIds((prev) => ({ ...prev, [tempId]: savedDay.id }));
      queryClient.invalidateQueries({ queryKey: ['workout-days'] });
      return;
    }

    if ((item.kind === 'program_create' || item.kind === 'program_update') && item.program_draft) {
      const pg = item.program_draft;
      const daysPayload = (pg.days || []).map((d) => ({
        temp_id: d.temp_id || null,
        day_id: item.kind === 'program_update' ? d.day_id || null : null,
        title: d.title.trim() || 'День',
        description: d.description || null,
        exercises: (d.exercises || [])
          .map((ex) => {
            const refTid = refToTempId(ex.exercise_ref);
            const resolvedId = ex.exercise_id ?? (refTid ? ctx.exMap[refTid] : undefined);
            if (!resolvedId) return null;
            return { exercise_id: resolvedId, note: ex.note || null, sets: ex.sets || [] };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null),
      }));

      const res = await api.saveProgramFromDraft({
        program_id: item.kind === 'program_update' ? item.program_id : null,
        title: pg.title.trim() || 'Програма',
        description: pg.description || null,
        assigned_student_id: pg.assign_to_student_id ?? null,
        days: daysPayload,
      });
      ctx.progMap[tempId] = res.program.id;
      for (const [dTid, realDayId] of Object.entries(res.day_id_map || {})) {
        ctx.wdMap[dTid] = realDayId;
      }
      setSavedProgramIds((prev) => ({ ...prev, [tempId]: res.program.id }));
      if (res.day_id_map && Object.keys(res.day_id_map).length > 0) {
        setSavedWorkoutDayIds((prev) => ({ ...prev, ...res.day_id_map }));
      }
      queryClient.invalidateQueries({ queryKey: ['programs'] });
      queryClient.invalidateQueries({ queryKey: ['workout-days'] });
      return;
    }

    if (item.kind === 'session_plan' && item.session_draft) {
      const sd = item.session_draft;
      const srcRefTid = refToTempId(sd.source_workout_day_ref);
      const resolvedSourceDayId = sd.source_workout_day_id ?? (srcRefTid ? ctx.wdMap[srcRefTid] ?? null : null);

      const exPayload = (sd.exercises || [])
        .map((ex) => {
          const refTid = refToTempId(ex.exercise_ref);
          const resolvedId = ex.exercise_id ?? (refTid ? ctx.exMap[refTid] : undefined);
          if (resolvedId) {
            return { exercise_id: resolvedId, note: ex.note || null, sets: ex.sets || [] };
          }
          if (ex.new_exercise) {
            return {
              new_exercise: {
                name: ex.new_exercise.name,
                description: ex.new_exercise.description || null,
                details: ex.new_exercise.details || null,
                tracking_type: ex.new_exercise.tracking_type,
                is_system: false,
                muscles: (ex.new_exercise.muscles || []).map((m) => ({
                  muscle_group_id: m.muscle_group_id,
                  role: m.role,
                  activation_weight: Number(Number(m.activation_weight).toFixed(2)),
                })),
                tag_names: ex.new_exercise.tag_names || [],
              },
              note: ex.note || null,
              sets: ex.sets || [],
            };
          }
          return null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const created: TrainingSession = await api.createSessionFromDraft({
        title: sd.title.trim() || 'Тренування',
        description: sd.description || null,
        planned_date: sd.planned_date,
        rest_duration_seconds: Math.max(10, Math.min(600, sd.rest_duration_seconds || 90)),
        assign_to_student_id: sd.assign_to_student_id ?? null,
        source_workout_day_id: resolvedSourceDayId,
        notify_student: sd.assign_to_student_id ? !!notifyByTempId[tempId] : false,
        exercises: exPayload,
      });

      ctx.sessMap[tempId] = created.id;
      setSavedSessionIds((prev) => ({ ...prev, [tempId]: created.id }));
      queryClient.setQueryData(['session', created.id], created);
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      queryClient.invalidateQueries({ queryKey: ['coaching'] });
      queryClient.invalidateQueries({ queryKey: ['my-students'] });
    }
  };

  const handleSaveOne = async (item: AiWorkspaceDraftItem) => {
    if (savingTempId || savingAll || isItemSaved(item)) return;
    setErrorMsg(null);
    setSavingTempId(item.temp_id);
    try {
      const ctx = {
        exMap: { ...savedExerciseIds },
        wdMap: { ...savedWorkoutDayIds },
        progMap: { ...savedProgramIds },
        sessMap: { ...savedSessionIds },
        listSnapshot: items,
      };
      await persistSingleItem(item.temp_id, ctx);
      haptic.success();
      showToast(`✓ Збережено: ${item.title}`);
    } catch (e: any) {
      setErrorMsg(e.message || 'Помилка збереження чернетки.');
    } finally {
      setSavingTempId(null);
    }
  };

  const handleSaveAll = async () => {
    if (savingAll || savingTempId || unsavedItems.length === 0) return;
    setErrorMsg(null);
    setSavingAll(true);
    try {
      const ctx = {
        exMap: { ...savedExerciseIds },
        wdMap: { ...savedWorkoutDayIds },
        progMap: { ...savedProgramIds },
        sessMap: { ...savedSessionIds },
        listSnapshot: items,
      };
      for (const it of unsavedItems) {
        await persistSingleItem(it.temp_id, ctx);
      }
      haptic.success();
      showToast(`✓ Збережено все (${unsavedItems.length})`);
    } catch (e: any) {
      setErrorMsg(e.message || 'Помилка пакетного збереження.');
    } finally {
      setSavingAll(false);
    }
  };

  const handleFollowUpSend = async () => {
    const trimmed = followUpText.trim();
    if (!trimmed || isSendingFollowUp || isRecording || isTranscribing) return;
    setIsSendingFollowUp(true);
    setErrorMsg(null);
    try {
      const res = await api.aiWorkspace({
        text: trimmed,
        model,
        today: toDateStr(new Date()),
        current_drafts: unsavedItems,
      });
      setAnswerText(res.answer_text);
      setModelUsed(res.model_used);
      setItems((prev) => {
        const keptSaved = prev.filter((it) => isItemSaved(it));
        const nextIds = new Set(res.items.map((x) => x.temp_id));
        return [...keptSaved.filter((it) => !nextIds.has(it.temp_id)), ...res.items];
      });
      if (res.items.length > 0 && (!activeTempId || !res.items.some((x) => x.temp_id === activeTempId))) {
        setActiveTempId(res.items[0].temp_id);
      }
      setFollowUpText('');
      haptic.success();
    } catch (e: any) {
      setErrorMsg(e.message || 'Помилка уточнення.');
    } finally {
      setIsSendingFollowUp(false);
    }
  };

  const handleToggleMic = async () => {
    if (isTranscribing || isSendingFollowUp) return;
    if (isRecording) {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Запис голосу не підтримується.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = getSupportedAudioMime();
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || mimeType || 'audio/webm' });
        chunksRef.current = [];
        stopStream();
        if (blob.size < 200) return;
        setIsTranscribing(true);
        try {
          const out = await api.aiTranscribe(blob, `voice.${extFromMime(rec.mimeType || mimeType)}`);
          if (out.text.trim()) {
            setFollowUpText((prev) => (prev.trim() ? `${prev.trim()} ${out.text.trim()}` : out.text.trim()));
          }
        } catch (err: any) {
          setErrorMsg(err.message || 'Помилка розпізнавання.');
        } finally {
          setIsTranscribing(false);
        }
      };
      rec.start();
      setIsRecording(true);
      haptic.medium();
    } catch {
      stopStream();
      setErrorMsg('Немає доступу до мікрофона.');
    }
  };

  const handleAddExercisesSelected = async (exerciseIds: number[]) => {
    if (!activeItem || !exSelectorTarget || exerciseIds.length === 0) return;
    let allEx = queryClient.getQueryData<Exercise[]>(['exercises']);
    if (!allEx || allEx.length === 0) {
      allEx = await api.getExercises();
      queryClient.setQueryData(['exercises'], allEx);
    }
    const byId = new Map(allEx.map((e) => [e.id, e]));
    const tplAdds: AiTemplateExerciseDraft[] = exerciseIds
      .map((id) => byId.get(id))
      .filter((e): e is Exercise => !!e)
      .map((ex) => ({
        exercise_id: ex.id,
        exercise: ex,
        note: '',
        sets: [
          ex.tracking_type === 'duration'
            ? { planned_duration_sec: 45, planned_rpe: 7.5, is_warmup: false }
            : { planned_reps: 10, planned_rpe: 7.5, is_warmup: false },
        ],
      }));

    if (exSelectorTarget.kind === 'tpl' && activeItem.workout_day_draft) {
      updateItem(activeItem.temp_id, (cur) => ({
        ...cur,
        workout_day_draft: {
          ...cur.workout_day_draft!,
          exercises: [...(cur.workout_day_draft!.exercises || []), ...tplAdds],
        },
      }));
    } else if (exSelectorTarget.kind === 'prog' && activeItem.program_draft && exSelectorTarget.dayIdx !== undefined) {
      const targetIdx = exSelectorTarget.dayIdx;
      updateItem(activeItem.temp_id, (cur) => ({
        ...cur,
        program_draft: {
          ...cur.program_draft!,
          days: cur.program_draft!.days.map((d, i) =>
            i === targetIdx ? { ...d, exercises: [...(d.exercises || []), ...tplAdds] } : d
          ),
        },
      }));
    } else if (exSelectorTarget.kind === 'sess' && activeItem.session_draft) {
      updateItem(activeItem.temp_id, (cur) => ({
        ...cur,
        session_draft: {
          ...cur.session_draft!,
          exercises: [
            ...(cur.session_draft!.exercises || []),
            ...tplAdds.map((t) => ({ ...t, last_sets: [] })),
          ],
        },
      }));
    }
    setExSelectorTarget(null);
  };

  const reorderArray = <T,>(arr: T[], from: number, to: number): T[] => {
    const next = [...arr];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
  };

  const handleRequestClose = () => {
    if (savingAll || savingTempId) return;
    if (unsavedItems.length > 0) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  if (!isOpen) return null;

  const renderExerciseEditor = (item: AiWorkspaceDraftItem, ed: AiExerciseDraft) => {
    const saved = isItemSaved(item);
    const subTab = exSubTabByTempId[item.temp_id] || 'basic';
    const liveHighlights: Record<string, number> = {};
    for (const m of ed.muscles || []) {
      const slug = m.muscle_group?.slug || muscleById.get(m.muscle_group_id)?.slug;
      if (slug) {
        liveHighlights[slug] = Math.max(liveHighlights[slug] || 0, Number(m.activation_weight) || 0.5);
      }
    }
    const pendingFiles = pendingMediaByTempId[item.temp_id] || [];

    const patchEd = (patch: Partial<AiExerciseDraft>) =>
      updateItem(item.temp_id, (cur) => ({
        ...cur,
        title: patch.name !== undefined ? patch.name : cur.title,
        exercise_draft: { ...cur.exercise_draft!, ...patch },
      }));

    return (
      <div className="space-y-3">
        {/* Вкладки як у ExerciseFormModal */}
        <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
          <button
            type="button"
            onClick={() => setExSubTabByTempId((p) => ({ ...p, [item.temp_id]: 'basic' }))}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
              subTab === 'basic' ? 'bg-slate-800 text-white' : 'text-gray-500 hover:text-white'
            }`}
          >
            Основне
          </button>
          <button
            type="button"
            onClick={() => setExSubTabByTempId((p) => ({ ...p, [item.temp_id]: 'muscles' }))}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              subTab === 'muscles' ? 'bg-slate-800 text-white' : 'text-gray-500 hover:text-white'
            }`}
          >
            <span>М'язи</span>
            {ed.muscles.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-teal-500/20 text-teal-300">
                {ed.muscles.length}
              </span>
            )}
          </button>
        </div>

        {subTab === 'basic' && (
          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Назва вправи <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                disabled={saved}
                value={ed.name}
                onChange={(e) => patchEd({ name: e.target.value })}
                placeholder="напр: Жим гантелей на похилій"
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Тип обліку
              </label>
              <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
                {(['reps', 'duration'] as TrackingType[]).map((tt) => (
                  <button
                    key={tt}
                    type="button"
                    disabled={saved}
                    onClick={() => patchEd({ tracking_type: tt })}
                    className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                      ed.tracking_type === tt ? 'bg-teal-600 text-white' : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {tt === 'reps' ? 'Повтори' : '⏱ На час'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Опис
              </label>
              <textarea
                rows={2}
                disabled={saved}
                value={ed.description || ''}
                onChange={(e) => patchEd({ description: e.target.value })}
                placeholder="Короткий опис вправи (3–7 слів)..."
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition resize-none disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Деталі
              </label>
              <textarea
                rows={3}
                disabled={saved}
                value={ed.details || ''}
                onChange={(e) => patchEd({ details: e.target.value })}
                placeholder="Детальна техніка виконання, типові помилки, дихання..."
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition resize-none disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Теги
              </label>
              <div className="flex flex-wrap gap-2 min-h-[32px] items-center">
                {(ed.tag_names || []).map((tn) => (
                  <span
                    key={tn}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-500/20 text-blue-400 text-xs rounded-full border border-blue-500/30"
                  >
                    {tn}
                    {!saved && (
                      <button
                        type="button"
                        onClick={() => patchEd({ tag_names: ed.tag_names.filter((x) => x !== tn) })}
                        className="text-blue-400/70 hover:text-red-400 transition ml-0.5 leading-none"
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
                {!saved && (
                  <button
                    type="button"
                    onClick={() => setTagPickerOpen(true)}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-full border-2 border-dashed border-slate-700 text-gray-500 hover:border-blue-500 hover:text-blue-400 transition text-lg leading-none"
                  >
                    +
                  </button>
                )}
                {(ed.tag_names || []).length === 0 && saved && (
                  <span className="text-xs text-gray-600">Без тегів</span>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-2 uppercase tracking-wider">
                Фото / Відео ({pendingFiles.length})
              </label>
              {pendingFiles.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {pendingFiles.map((f, idx) => (
                    <div
                      key={idx}
                      className="relative px-2.5 py-1.5 rounded-xl bg-slate-900 border border-violet-500/40 text-[11px] text-violet-200 flex items-center gap-1.5"
                    >
                      <span>{f.type.startsWith('video/') ? '🎬' : '🎞'}</span>
                      <span className="truncate max-w-[140px]">{f.name}</span>
                      {!saved && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingMediaByTempId((prev) => ({
                              ...prev,
                              [item.temp_id]: (prev[item.temp_id] || []).filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-gray-400 hover:text-red-400"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {!saved && (
                <ExerciseMediaGenerator
                  exerciseName={ed.name}
                  description={ed.description || undefined}
                  details={ed.details || undefined}
                  primaryMuscles={ed.muscles
                    .filter((m) => m.role === 'primary')
                    .map((m) => m.muscle_group?.name || muscleById.get(m.muscle_group_id)?.name || '')
                    .filter(Boolean)}
                  onAccept={(file) => {
                    setPendingMediaByTempId((prev) => ({
                      ...prev,
                      [item.temp_id]: [...(prev[item.temp_id] || []), file],
                    }));
                  }}
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Особиста нотатка
              </label>
              <textarea
                rows={2}
                disabled={saved}
                value={ed.personal_note || ''}
                onChange={(e) => patchEd({ personal_note: e.target.value })}
                placeholder="Налаштування тренажера, хват, власні підказки..."
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition resize-none disabled:opacity-60"
              />
            </div>
          </div>
        )}

        {subTab === 'muscles' && (
          <div className="space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
              <BodyMapSvg
                highlights={liveHighlights}
                accentColor="#14b8a6"
                views="both"
                showLabels
                className="w-full h-auto max-w-[300px] mx-auto"
              />
            </div>

            {!saved && (
              <button
                type="button"
                onClick={() => setMusclePickerOpen(true)}
                className="w-full py-3 rounded-2xl border-2 border-dashed border-slate-700 hover:border-teal-500 text-xs font-bold text-teal-400 transition"
              >
                + Додати м'яз
              </button>
            )}

            {ed.muscles.length === 0 ? (
              <p className="text-center text-xs text-gray-500 py-4">
                Додайте конкретні м'язи (з 31 листка), щоб бачити навантаження у статистиці
              </p>
            ) : (
              <div className="space-y-2.5">
                {ed.muscles.map((m) => {
                  const mg = m.muscle_group || muscleById.get(m.muscle_group_id);
                  const parentName =
                    mg?.parent_group_id != null
                      ? muscleById.get(mg.parent_group_id)?.name
                      : undefined;
                  const weightNum = Number(m.activation_weight);
                  const safeWeight = Number.isFinite(weightNum) ? weightNum : DEFAULT_ROLE_WEIGHTS[m.role];
                  return (
                    <div
                      key={m.muscle_group_id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white leading-tight">
                            {mg?.name || `#${m.muscle_group_id}`}
                          </p>
                          {parentName && (
                            <p className="text-[10px] text-gray-500 mt-0.5">{parentName}</p>
                          )}
                        </div>
                        {!saved && (
                          <button
                            type="button"
                            onClick={() =>
                              patchEd({
                                muscles: ed.muscles.filter((x) => x.muscle_group_id !== m.muscle_group_id),
                              })
                            }
                            className="w-7 h-7 rounded-full bg-slate-800 hover:bg-red-900/30 text-gray-400 hover:text-red-400 flex items-center justify-center text-xs transition flex-shrink-0"
                            aria-label="Прибрати м'яз"
                          >
                            ×
                          </button>
                        )}
                      </div>

                      <div className="flex bg-slate-950 border border-slate-800 p-0.5 rounded-xl gap-0.5">
                        {ROLES.map((r) => (
                          <button
                            key={r}
                            type="button"
                            disabled={saved}
                            onClick={() =>
                              patchEd({
                                muscles: ed.muscles.map((x) =>
                                  x.muscle_group_id === m.muscle_group_id
                                    ? { ...x, role: r, activation_weight: DEFAULT_ROLE_WEIGHTS[r] }
                                    : x
                                ),
                              })
                            }
                            className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                              m.role === r
                                ? r === 'primary'
                                  ? 'bg-teal-500/25 text-teal-300'
                                  : r === 'secondary'
                                  ? 'bg-teal-500/15 text-teal-200'
                                  : 'bg-slate-700 text-slate-200'
                                : 'text-gray-500 hover:text-gray-300'
                            }`}
                          >
                            {ROLE_LABELS[r]}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-[10px] text-gray-500 uppercase tracking-wider flex-shrink-0">
                          Вага
                        </span>
                        <input
                          type="range"
                          disabled={saved}
                          min={0.05}
                          max={1.0}
                          step={0.05}
                          value={safeWeight}
                          onChange={(e) => {
                            const val = Math.max(
                              0.05,
                              Math.min(1.0, Math.round(parseFloat(e.target.value) * 20) / 20)
                            );
                            patchEd({
                              muscles: ed.muscles.map((x) =>
                                x.muscle_group_id === m.muscle_group_id
                                  ? { ...x, activation_weight: val }
                                  : x
                              ),
                            });
                          }}
                          className="flex-1 accent-teal-500 cursor-pointer disabled:opacity-60"
                        />
                        <span className="w-10 text-right font-mono text-xs font-bold text-teal-400 flex-shrink-0">
                          {formatNum(safeWeight.toFixed(2))}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderWorkoutDayEditor = (
    item: AiWorkspaceDraftItem,
    wd: AiWorkoutDayDraft,
    target: { kind: 'tpl' | 'prog'; dayIdx?: number }
  ) => {
    const saved = isItemSaved(item);

    const patchDay = (updater: (cur: AiWorkoutDayDraft) => AiWorkoutDayDraft) => {
      if (target.kind === 'tpl') {
        updateItem(item.temp_id, (cur) => {
          const next = updater(cur.workout_day_draft!);
          return { ...cur, title: next.title, workout_day_draft: next };
        });
      } else if (target.dayIdx !== undefined) {
        const dIdx = target.dayIdx;
        updateItem(item.temp_id, (cur) => ({
          ...cur,
          program_draft: {
            ...cur.program_draft!,
            days: cur.program_draft!.days.map((d, i) => (i === dIdx ? updater(d) : d)),
          },
        }));
      }
    };

    return (
      <div className="space-y-3">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
          <input
            type="text"
            disabled={saved}
            value={wd.title}
            onChange={(e) => patchDay((cur) => ({ ...cur, title: e.target.value }))}
            placeholder="Назва тренування..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-sm font-bold text-white focus:outline-none focus:border-blue-500 disabled:opacity-60"
          />
          <textarea
            rows={2}
            disabled={saved}
            value={wd.description || ''}
            onChange={(e) => patchDay((cur) => ({ ...cur, description: e.target.value }))}
            placeholder="Опис блоку (необов'язково)..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-blue-500 disabled:opacity-60"
          />
        </div>

        {(wd.exercises || []).map((ex, eIdx) => {
          const isDraftRef = !ex.exercise_id && !!ex.exercise_ref;
          const draftTarget = isDraftRef ? resolveDraftExercise(ex.exercise_ref) : undefined;
          const exName =
            ex.exercise?.name ||
            draftTarget?.exercise_draft?.name ||
            draftTarget?.title ||
            'Вправа з чернетки';
          const exDesc = ex.exercise?.description || draftTarget?.exercise_draft?.description;
          const tType: TrackingType =
            ex.exercise?.tracking_type || draftTarget?.exercise_draft?.tracking_type || 'reps';

          return (
            <DraftExerciseCard
              key={`${eIdx}-${ex.exercise_id ?? ex.exercise_ref ?? ''}`}
              name={exName}
              description={exDesc}
              trackingType={tType}
              isDraftRef={isDraftRef}
              exercise={ex.exercise}
              note={ex.note}
              sets={ex.sets || []}
              disabled={saved}
              isDragOver={dragOverIdx === eIdx}
              onDragStart={() => setDragSrcIdx(eIdx)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragSrcIdx !== eIdx) setDragOverIdx(eIdx);
              }}
              onDrop={() => {
                if (dragSrcIdx !== null && dragSrcIdx !== eIdx) {
                  patchDay((cur) => ({ ...cur, exercises: reorderArray(cur.exercises, dragSrcIdx, eIdx) }));
                }
                setDragSrcIdx(null);
                setDragOverIdx(null);
              }}
              onDragEnd={() => {
                setDragSrcIdx(null);
                setDragOverIdx(null);
              }}
              onOpenExerciseInfo={(eObj) => setInfoExercise(eObj)}
              onJumpToDraft={draftTarget ? () => setActiveTempId(draftTarget.temp_id) : undefined}
              onNoteChange={(val) =>
                patchDay((cur) => ({
                  ...cur,
                  exercises: cur.exercises.map((x, i) => (i === eIdx ? { ...x, note: val } : x)),
                }))
              }
              onSetsChange={(nextSets) =>
                patchDay((cur) => ({
                  ...cur,
                  exercises: cur.exercises.map((x, i) => (i === eIdx ? { ...x, sets: nextSets } : x)),
                }))
              }
              onRemove={() =>
                patchDay((cur) => ({ ...cur, exercises: cur.exercises.filter((_, i) => i !== eIdx) }))
              }
            />
          );
        })}

        {!saved && (
          <button
            type="button"
            onClick={() => setExSelectorTarget(target)}
            className="w-full py-3 rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 hover:bg-slate-900 text-sm font-semibold text-gray-300 hover:text-white transition"
          >
            + Додати вправу
          </button>
        )}
      </div>
    );
  };

  const renderProgramEditor = (item: AiWorkspaceDraftItem, pg: AiProgramDraft) => {
    const saved = isItemSaved(item);
    const dayIdx = Math.min(activeProgramDayIdx[item.temp_id] || 0, Math.max(0, pg.days.length - 1));
    const currentDay = pg.days[dayIdx];

    return (
      <div className="space-y-3">
        {pg.assign_to_student_id ? (
          <div className="px-3 py-2 rounded-2xl bg-fuchsia-950/30 border border-fuchsia-700/40 text-xs font-semibold text-fuchsia-200 flex items-center gap-2">
            <span>👤</span>
            <span>Персональна програма для учня: {pg.assign_to_student_name}</span>
          </div>
        ) : (
          <div className="px-3 py-2 rounded-2xl bg-slate-900 border border-slate-800 text-xs font-semibold text-gray-300 flex items-center gap-2">
            <span>👤</span>
            <span>Особиста програма (для мене)</span>
          </div>
        )}

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
          <input
            type="text"
            disabled={saved}
            value={pg.title}
            onChange={(e) =>
              updateItem(item.temp_id, (cur) => ({
                ...cur,
                title: e.target.value,
                program_draft: { ...cur.program_draft!, title: e.target.value },
              }))
            }
            placeholder="Назва програми..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-sm font-bold text-white focus:outline-none focus:border-indigo-500 disabled:opacity-60"
          />
          <textarea
            rows={2}
            disabled={saved}
            value={pg.description || ''}
            onChange={(e) =>
              updateItem(item.temp_id, (cur) => ({
                ...cur,
                program_draft: { ...cur.program_draft!, description: e.target.value },
              }))
            }
            placeholder="Опис програми..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-indigo-500 disabled:opacity-60"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {pg.days.map((d, i) => (
            <button
              key={d.temp_id || i}
              type="button"
              onClick={() => setActiveProgramDayIdx((prev) => ({ ...prev, [item.temp_id]: i }))}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
                i === dayIdx
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-slate-900 text-gray-400 border-slate-800 hover:text-white'
              }`}
            >
              {d.title || `День ${i + 1}`}
            </button>
          ))}
          {!saved && (
            <button
              type="button"
              onClick={() => {
                const newIdx = pg.days.length;
                updateItem(item.temp_id, (cur) => ({
                  ...cur,
                  program_draft: {
                    ...cur.program_draft!,
                    days: [
                      ...cur.program_draft!.days,
                      { temp_id: `${item.temp_id}_d${newIdx + 1}`, title: `День ${newIdx + 1}`, exercises: [] },
                    ],
                  },
                }));
                setActiveProgramDayIdx((prev) => ({ ...prev, [item.temp_id]: newIdx }));
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-dashed border-slate-700 text-gray-400 hover:text-white whitespace-nowrap"
            >
              + День
            </button>
          )}
        </div>

        {currentDay && renderWorkoutDayEditor(item, currentDay, { kind: 'prog', dayIdx })}
      </div>
    );
  };

  const renderSessionEditor = (item: AiWorkspaceDraftItem, sd: AiSessionDraft) => {
    const saved = isItemSaved(item);
    const createdSessId = savedSessionIds[item.temp_id];
    const showRest = showRestPickerFor === item.temp_id;
    const patchSession = (patch: Partial<AiSessionDraft>) =>
      updateItem(item.temp_id, (cur) => ({
        ...cur,
        title: patch.title !== undefined ? patch.title : cur.title,
        session_draft: { ...cur.session_draft!, ...patch },
      }));

    return (
      <div className="space-y-3">
        {/* Плашка отримувача */}
        {sd.assign_to_student_id ? (
          <div className="px-3 py-2 rounded-2xl bg-fuchsia-950/30 border border-fuchsia-700/40 text-xs font-semibold text-fuchsia-200 flex items-center justify-between gap-2">
            <span className="truncate">👤 Для учня: {sd.assign_to_student_name}</span>
            {!saved && (
              <button
                type="button"
                onClick={() => setNotifyByTempId((p) => ({ ...p, [item.temp_id]: !p[item.temp_id] }))}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border flex-shrink-0 ${
                  notifyByTempId[item.temp_id]
                    ? 'bg-fuchsia-600 text-white border-fuchsia-500'
                    : 'bg-slate-900 text-gray-400 border-slate-700'
                }`}
              >
                {notifyByTempId[item.temp_id] ? '🔔 Сповістити' : '🔕 Тихо'}
              </button>
            )}
          </div>
        ) : (
          <div className="px-3 py-2 rounded-2xl bg-sky-950/30 border border-sky-700/40 text-xs font-semibold text-sky-200 flex items-center gap-2">
            <span>👤</span>
            <span>Для мене</span>
          </div>
        )}

        {saved && createdSessId && onOpenSession && (
          <button
            type="button"
            onClick={() => {
              onOpenSession(createdSessId);
              onClose();
            }}
            className="w-full py-2.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold hover:bg-emerald-600/30 transition"
          >
            ↗ Відкрити створене тренування
          </button>
        )}

        {/* Мета-дані сесії як у SessionDetailModal */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
          <input
            type="text"
            disabled={saved}
            value={sd.title}
            onChange={(e) => patchSession({ title: e.target.value })}
            placeholder="Назва тренування..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-sm font-bold text-white focus:outline-none focus:border-fuchsia-500 disabled:opacity-60"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saved}
              onClick={() => setDatePickerOpen(true)}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-gray-200 transition disabled:opacity-60"
            >
              <span>📅</span>
              <span>{sd.planned_date}</span>
            </button>
            <button
              type="button"
              disabled={saved}
              onClick={() => setShowRestPickerFor(showRest ? null : item.temp_id)}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold transition disabled:opacity-60 ${
                showRest
                  ? 'bg-amber-900/30 border-amber-600/60 text-amber-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-gray-200'
              }`}
            >
              ⏱ {sd.rest_duration_seconds} с
            </button>
          </div>

          {showRest && !saved && (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              {REST_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    patchSession({ rest_duration_seconds: sec });
                    setShowRestPickerFor(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                    sd.rest_duration_seconds === sec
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
                value={sd.rest_duration_seconds}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    patchSession({ rest_duration_seconds: Math.max(10, Math.min(600, v)) });
                  }
                }}
                className="w-16 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white text-center focus:outline-none focus:border-amber-500"
              />
            </div>
          )}

          <textarea
            rows={2}
            disabled={saved}
            value={sd.description || ''}
            onChange={(e) => patchSession({ description: e.target.value })}
            placeholder="Опис або коментар до тренування (необов'язково)..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-gray-200 placeholder-gray-600 resize-none focus:outline-none focus:border-fuchsia-500 transition disabled:opacity-60"
          />

          {(sd.source_workout_day_ref || sd.source_workout_day_id) && (
            <div className="px-2.5 py-1.5 rounded-xl bg-indigo-950/30 border border-indigo-700/30 text-[11px] text-indigo-200">
              На основі: {sd.source_workout_day_ref ? `чернетка дня (${sd.source_workout_day_ref})` : `шаблон #${sd.source_workout_day_id}`}
            </div>
          )}
        </div>

        {(sd.exercises || []).map((ex, eIdx) => {
          const isDraftRef = !ex.exercise_id && !!ex.exercise_ref;
          const isNewInline = !ex.exercise_id && !ex.exercise_ref && !!ex.new_exercise;
          const draftTarget = isDraftRef ? resolveDraftExercise(ex.exercise_ref) : undefined;
          const exName =
            ex.exercise?.name ||
            ex.new_exercise?.name ||
            draftTarget?.exercise_draft?.name ||
            draftTarget?.title ||
            'Вправа з чернетки';
          const exDesc =
            ex.exercise?.description ||
            ex.new_exercise?.description ||
            draftTarget?.exercise_draft?.description;
          const tType: TrackingType =
            ex.exercise?.tracking_type ||
            ex.new_exercise?.tracking_type ||
            draftTarget?.exercise_draft?.tracking_type ||
            'reps';

          return (
            <DraftExerciseCard
              key={`${eIdx}-${ex.exercise_id ?? ex.exercise_ref ?? ''}`}
              name={exName}
              description={exDesc}
              trackingType={tType}
              isDraftRef={isDraftRef}
              isNewInline={isNewInline}
              exercise={ex.exercise}
              note={ex.note}
              sets={ex.sets || []}
              lastSets={ex.last_sets || []}
              disabled={saved}
              isDragOver={dragOverIdx === eIdx}
              onDragStart={() => setDragSrcIdx(eIdx)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragSrcIdx !== eIdx) setDragOverIdx(eIdx);
              }}
              onDrop={() => {
                if (dragSrcIdx !== null && dragSrcIdx !== eIdx) {
                  patchSession({ exercises: reorderArray(sd.exercises, dragSrcIdx, eIdx) });
                }
                setDragSrcIdx(null);
                setDragOverIdx(null);
              }}
              onDragEnd={() => {
                setDragSrcIdx(null);
                setDragOverIdx(null);
              }}
              onOpenExerciseInfo={(eObj) => setInfoExercise(eObj)}
              onJumpToDraft={draftTarget ? () => setActiveTempId(draftTarget.temp_id) : undefined}
              onNoteChange={(val) =>
                patchSession({
                  exercises: sd.exercises.map((x, i) => (i === eIdx ? { ...x, note: val } : x)),
                })
              }
              onSetsChange={(nextSets) =>
                patchSession({
                  exercises: sd.exercises.map((x, i) => (i === eIdx ? { ...x, sets: nextSets } : x)),
                })
              }
              onRemove={() =>
                patchSession({ exercises: sd.exercises.filter((_, i) => i !== eIdx) })
              }
            />
          );
        })}

        {!saved && (
          <button
            type="button"
            onClick={() => setExSelectorTarget({ kind: 'sess' })}
            className="w-full py-3 rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 hover:bg-slate-900 text-sm font-semibold text-gray-300 hover:text-white transition"
          >
            + Додати вправу
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <FullscreenModal
        isOpen={isOpen}
        onClose={handleRequestClose}
        zIndex={zIndex}
        titleNode={
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-white truncate">✨ ШІ-середовище</span>
          </div>
        }
        headerCenter={
          <button
            type="button"
            onClick={() => onModelChange(model === 'gemini-3.5-flash-lite' ? 'gemini-helium' : 'gemini-3.5-flash-lite')}
            className="px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-[11px] font-bold text-violet-200 hover:border-violet-500 transition"
            title="Перемкнути модель ШІ"
          >
            {MODEL_LABELS[model]}
          </button>
        }
        footer={
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                value={followUpText}
                onChange={(e) => setFollowUpText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleFollowUpSend();
                  }
                }}
                disabled={isSendingFollowUp || isTranscribing}
                placeholder="Уточнити чернетки або поставити питання..."
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-gray-500 resize-none focus:outline-none focus:border-violet-500 max-h-24"
              />
              <button
                type="button"
                onClick={handleToggleMic}
                disabled={isSendingFollowUp || isTranscribing}
                className={`w-9 h-9 rounded-xl flex items-center justify-center text-base flex-shrink-0 transition ${
                  isRecording ? 'bg-red-600 text-white animate-pulse' : 'bg-slate-800 border border-slate-700 text-gray-200'
                }`}
              >
                {isRecording ? '⏹' : '🎙'}
              </button>
              <button
                type="button"
                onClick={handleFollowUpSend}
                disabled={!followUpText.trim() || isSendingFollowUp || isRecording || isTranscribing}
                className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-600 disabled:opacity-40 text-white flex items-center justify-center text-sm font-bold flex-shrink-0"
              >
                {isSendingFollowUp ? '…' : '➤'}
              </button>
            </div>
          </div>
        }
      >
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 pb-6">
          {toastMsg && (
            <div className="px-3 py-2 rounded-xl bg-emerald-950/60 border border-emerald-700/50 text-xs font-semibold text-emerald-200">
              {toastMsg}
            </div>
          )}
          {errorMsg && (
            <div className="px-3 py-2 rounded-xl bg-red-950/60 border border-red-800/60 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Відповідь ШІ */}
          <div className="p-3 rounded-2xl bg-violet-950/30 border border-violet-700/40 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-violet-300/80 font-semibold uppercase tracking-wider">
              <span>✨ Відповідь</span>
              <span>{modelUsed}</span>
            </div>
            <p className="text-xs text-violet-100 leading-relaxed whitespace-pre-wrap">{answerText}</p>
          </div>

          {/* Стрічка вкладок чернеток + «Зберегти все» */}
          {items.length > 0 && (
            <>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {items.map((it, idx) => {
                  const meta = KIND_META[it.kind];
                  const saved = isItemSaved(it);
                  const active = activeItem?.temp_id === it.temp_id;
                  return (
                    <button
                      key={it.temp_id}
                      type="button"
                      onClick={() => setActiveTempId(it.temp_id)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap border flex items-center gap-1.5 transition ${
                        active
                          ? 'bg-slate-800 border-violet-500 text-white'
                          : 'bg-slate-900 border-slate-800 text-gray-400 hover:text-white'
                      }`}
                    >
                      <span>{saved ? '✓' : meta.icon}</span>
                      <span>
                        {idx + 1}. {it.title}
                      </span>
                    </button>
                  );
                })}
              </div>

              {unsavedItems.length > 1 && (
                <button
                  type="button"
                  onClick={handleSaveAll}
                  disabled={savingAll || !!savingTempId}
                  className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-xs font-bold text-white shadow transition"
                >
                  {savingAll ? '⏳ Зберігаю ланцюжок...' : `✓ Зберегти все (${unsavedItems.length})`}
                </button>
              )}

              {/* Активна чернетка */}
              {activeItem && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${KIND_META[activeItem.kind].color}`}>
                      {isItemSaved(activeItem) ? '✓ Збережено' : KIND_META[activeItem.kind].badge}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {!isItemSaved(activeItem) && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveOne(activeItem)}
                            disabled={!!savingTempId || savingAll}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-bold text-white transition"
                          >
                            {savingTempId === activeItem.temp_id ? '⏳...' : '✓ Зберегти'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = items.filter((x) => x.temp_id !== activeItem.temp_id);
                              setItems(next);
                              setActiveTempId(next[0]?.temp_id ?? null);
                            }}
                            disabled={!!savingTempId || savingAll}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-red-900/40 text-gray-400 hover:text-red-300 text-xs transition"
                            title="Прибрати чернетку"
                          >
                            ✕
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {activeItem.exercise_draft && renderExerciseEditor(activeItem, activeItem.exercise_draft)}
                  {activeItem.workout_day_draft &&
                    renderWorkoutDayEditor(activeItem, activeItem.workout_day_draft, { kind: 'tpl' })}
                  {activeItem.program_draft && renderProgramEditor(activeItem, activeItem.program_draft)}
                  {activeItem.session_draft && renderSessionEditor(activeItem, activeItem.session_draft)}
                </div>
              )}
            </>
          )}
        </div>
      </FullscreenModal>

      {/* Вторинні пікери */}
      <MusclePickerModal
        isOpen={musclePickerOpen && !!activeItem?.exercise_draft}
        onClose={() => setMusclePickerOpen(false)}
        leafOnly
        excludeIds={(activeItem?.exercise_draft?.muscles || []).map((m) => m.muscle_group_id)}
        onPick={(mg: MuscleGroup) => {
          if (!activeItem?.exercise_draft) return;
          updateItem(activeItem.temp_id, (cur) => {
            const list = cur.exercise_draft!.muscles || [];
            if (list.some((m) => m.muscle_group_id === mg.id)) return cur;
            return {
              ...cur,
              exercise_draft: {
                ...cur.exercise_draft!,
                muscles: [
                  ...list,
                  { muscle_group_id: mg.id, role: 'primary', activation_weight: 1.0, muscle_group: mg },
                ],
              },
            };
          });
          setMusclePickerOpen(false);
        }}
        zIndex={zIndex + 80}
      />

      <TagPickerModal
        isOpen={tagPickerOpen && !!activeItem?.exercise_draft}
        onClose={() => setTagPickerOpen(false)}
        selectedTagIds={(activeItem?.exercise_draft?.tag_names || [])
          .map((n) => allTags.find((t) => t.name.toLowerCase() === n.toLowerCase())?.id)
          .filter((id): id is number => id !== undefined)}
        onConfirm={(selectedTags: Tag[]) => {
          if (!activeItem?.exercise_draft) return;
          const knownNames = new Set(allTags.map((t) => t.name.toLowerCase()));
          updateItem(activeItem.temp_id, (cur) => {
            const customNames = (cur.exercise_draft!.tag_names || []).filter(
              (n) => !knownNames.has(n.toLowerCase())
            );
            return {
              ...cur,
              exercise_draft: {
                ...cur.exercise_draft!,
                tags: selectedTags,
                tag_names: [...customNames, ...selectedTags.map((t) => t.name)],
              },
            };
          });
          queryClient.invalidateQueries({ queryKey: ['tags'] });
        }}
        zIndex={zIndex + 80}
      />

      <CalendarPickerModal
        isOpen={datePickerOpen && !!activeItem?.session_draft}
        onClose={() => setDatePickerOpen(false)}
        selected={parseIsoDate(activeItem?.session_draft?.planned_date)}
        studentId={activeItem?.session_draft?.assign_to_student_id ?? undefined}
        onSelect={(d) => {
          if (activeItem?.session_draft) {
            updateItem(activeItem.temp_id, (cur) => ({
              ...cur,
              session_draft: { ...cur.session_draft!, planned_date: toDateStr(d) },
            }));
          }
          setDatePickerOpen(false);
        }}
        zIndex={zIndex + 90}
      />

      <ExerciseSelectorModal
        isOpen={!!exSelectorTarget}
        onClose={() => setExSelectorTarget(null)}
        onAddExercises={handleAddExercisesSelected}
        zIndex={zIndex + 85}
      />

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        zIndex={zIndex + 95}
      />

      {confirmClose && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center px-6 pointer-events-auto"
          style={{ zIndex: zIndex + 150 }}
          data-modal-layer=""
          data-modal-z={zIndex + 150}
          onClick={() => setConfirmClose(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-3xl p-6 w-full max-w-sm shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-center text-white font-bold text-base mb-1">Закрити ШІ-середовище?</p>
            <p className="text-center text-gray-400 text-xs mb-5">
              Лишилось незбережених чернеток: {unsavedItems.length}.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmClose(false);
                  onClose();
                }}
                className="w-full py-3 rounded-2xl text-sm font-bold bg-red-600 hover:bg-red-500 text-white transition"
              >
                Так, закрити
              </button>
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="w-full py-2.5 rounded-2xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-gray-300 border border-slate-700 transition"
              >
                Повернутись
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
