import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type {
  AiExerciseDraft,
  Exercise,
  ExerciseMedia,
  MuscleGroup,
  MuscleRole,
  Tag,
  TrackingType,
} from '../../types';
import { formatNum } from '../../utils/format';
import { DEFAULT_ROLE_WEIGHTS, ROLE_LABELS } from '../../utils/muscles';
import { BodyMapSvg } from '../muscles/BodyMapSvg';
import { ExerciseMediaGenerator } from '../ai/ExerciseMediaGenerator';
import { toast } from '../ui/ToastProvider';
import { BottomSheet } from './BottomSheet';
import { MediaLightboxModal } from './MediaLightboxModal';
import { MusclePickerModal } from './MusclePickerModal';
import { TagPickerModal } from './TagPickerModal';

interface PendingMediaItem {
  id: string;
  file: File;
  previewUrl: string;
  mediaType: 'image' | 'video';
}

interface AttachedMuscle {
  muscleGroup: MuscleGroup;
  role: MuscleRole;
  activationWeight: number;
}

interface SaveConfirmDialogProps {
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
  isSaving: boolean;
  zIndex?: number;
}

const SaveConfirmDialog: React.FC<SaveConfirmDialogProps> = ({
  onSave,
  onDiscard,
  onCancel,
  isSaving,
  zIndex = 400,
}) => (
  <div
    className="fixed inset-0 bg-black/80 flex items-center justify-center backdrop-blur-sm px-6 pointer-events-auto"
    style={{ zIndex }}
    data-modal-layer=""
    data-modal-z={zIndex}
    onClick={onCancel}
  >
    <div
      className="bg-slate-900 border border-slate-700 rounded-3xl p-6 w-full max-w-sm shadow-2xl"
      style={{ animation: 'fadeInScale 0.18s ease-out' }}
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-center text-white font-bold text-base mb-1">Зберегти зміни?</p>
      <p className="text-center text-gray-500 text-xs mb-5">Незбережені зміни будуть втрачені</p>
      <div className="flex flex-col gap-2">
        <button
          onClick={onSave}
          disabled={isSaving}
          className="w-full py-3 rounded-2xl font-bold text-sm bg-blue-600 hover:bg-blue-500 disabled:opacity-50 transition"
        >
          {isSaving ? '⏳ Збереження...' : '✓ Так, зберегти'}
        </button>
        <button
          onClick={onDiscard}
          className="w-full py-3 rounded-2xl font-bold text-sm bg-slate-800 hover:bg-slate-700 text-gray-300 border border-slate-700 transition"
        >
          Ні, скасувати зміни
        </button>
        <button
          onClick={onCancel}
          className="w-full py-2 text-xs text-gray-600 hover:text-gray-400 transition"
        >
          Повернутись до редагування
        </button>
      </div>
    </div>
  </div>
);

interface ExerciseFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (exercise?: Exercise | null) => void;
  onDelete?: () => void;
  exerciseToEdit?: Exercise | null;
  initialDraft?: AiExerciseDraft | null;
  zIndex?: number;
}

const ROLES: MuscleRole[] = ['primary', 'secondary', 'stabilizer'];

export const ExerciseFormModal: React.FC<ExerciseFormModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onDelete,
  exerciseToEdit,
  initialDraft,
  zIndex = 250,
}) => {
  const queryClient = useQueryClient();
  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
    enabled: isOpen,
  });

  const { data: allMuscleGroups = [] } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });

  const muscleById = useMemo(() => {
    const map = new Map<number, MuscleGroup>();
    for (const g of allMuscleGroups) map.set(g.id, g);
    return map;
  }, [allMuscleGroups]);

  const [activeTab, setActiveTab] = useState<'basic' | 'muscles'>('basic');
  const [name, setName] = useState('');
  const [trackingType, setTrackingType] = useState<TrackingType>('reps');
  const [description, setDescription] = useState('');
  const [details, setDetails] = useState('');
  const [personalNote, setPersonalNote] = useState('');
  const [tags, setTags] = useState<Tag[]>([]);
  const [muscles, setMuscles] = useState<AttachedMuscle[]>([]);
  const [isSystem, setIsSystem] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const [media, setMedia] = useState<ExerciseMedia[]>([]);
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const pendingMediaRef = useRef<PendingMediaItem[]>([]);
  pendingMediaRef.current = pendingMedia;

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [confirmDeleteMedia, setConfirmDeleteMedia] = useState<Set<number>>(new Set());
  const confirmTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [confirmDeleteEx, setConfirmDeleteEx] = useState(false);
  const confirmDeleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isTagPickerOpen, setIsTagPickerOpen] = useState(false);
  const [isMusclePickerOpen, setIsMusclePickerOpen] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);

  const originalRef = useRef<{
    name: string;
    trackingType: TrackingType;
    description: string;
    details: string;
    personalNote: string;
    tagIds: number[];
    musclesSig: string;
    isSystem: boolean;
  } | null>(null);

  const isEdit = !!exerciseToEdit;
  const canMakeSystem = !!me?.is_admin;

  const serializeMuscles = (list: AttachedMuscle[]) =>
    JSON.stringify(
      [...list]
        .map((m) => ({
          id: m.muscleGroup.id,
          role: m.role,
          w: Number(m.activationWeight.toFixed(2)),
        }))
        .sort((a, b) => a.id - b.id)
    );

  const revokeAllPending = () => {
    for (const item of pendingMediaRef.current) {
      URL.revokeObjectURL(item.previewUrl);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      revokeAllPending();
      setPendingMedia([]);
      return;
    }

    setActiveTab('basic');
    if (exerciseToEdit) {
      const nm = exerciseToEdit.name || '';
      const tt: TrackingType = exerciseToEdit.tracking_type === 'duration' ? 'duration' : 'reps';
      const desc = exerciseToEdit.description || '';
      const det = exerciseToEdit.details || '';
      const note = exerciseToEdit.personal_note || '';
      const tgs = exerciseToEdit.tags || [];
      const sys = !!exerciseToEdit.is_system;
      const msc: AttachedMuscle[] = (exerciseToEdit.muscles || [])
        .map((em) => {
          const mg = em.muscle_group || muscleById.get(em.muscle_group_id);
          if (!mg) return null;
          const role: MuscleRole = em.role || 'primary';
          const weight = Number(em.activation_weight);
          return {
            muscleGroup: mg,
            role,
            activationWeight: Number.isFinite(weight) && weight >= 0.05 ? weight : DEFAULT_ROLE_WEIGHTS[role],
          };
        })
        .filter((x): x is AttachedMuscle => x !== null);

      setName(nm);
      setTrackingType(tt);
      setDescription(desc);
      setDetails(det);
      setPersonalNote(note);
      setIsSystem(sys);
      setTags(tgs);
      setMedia(exerciseToEdit.media || []);
      setPendingMedia([]);
      setMuscles(msc);

      originalRef.current = {
        name: nm,
        trackingType: tt,
        description: desc,
        details: det,
        personalNote: note,
        tagIds: tgs.map((t) => t.id).sort(),
        musclesSig: serializeMuscles(msc),
        isSystem: sys,
      };
    } else if (initialDraft) {
      const msc: AttachedMuscle[] = (initialDraft.muscles || [])
        .map((em) => {
          const mg = em.muscle_group || muscleById.get(em.muscle_group_id);
          if (!mg) return null;
          const role: MuscleRole = em.role || 'primary';
          const weight = Number(em.activation_weight);
          return {
            muscleGroup: mg,
            role,
            activationWeight:
              Number.isFinite(weight) && weight >= 0.05 ? weight : DEFAULT_ROLE_WEIGHTS[role],
          };
        })
        .filter((x): x is AttachedMuscle => x !== null);

      const draftTags: Tag[] = [];
      const seenNames = new Set<string>();
      for (const t of initialDraft.tags || []) {
        const key = t.name.toLowerCase();
        if (!seenNames.has(key)) {
          seenNames.add(key);
          draftTags.push(t);
        }
      }
      let tempId = -1;
      for (const tName of initialDraft.tag_names || []) {
        const clean = tName.trim();
        const key = clean.toLowerCase();
        if (clean && !seenNames.has(key)) {
          seenNames.add(key);
          draftTags.push({ id: tempId--, name: clean, is_system: false });
        }
      }

      setName(initialDraft.name || '');
      setTrackingType(initialDraft.tracking_type === 'duration' ? 'duration' : 'reps');
      setDescription(initialDraft.description || '');
      setDetails(initialDraft.details || '');
      setPersonalNote(initialDraft.personal_note || '');
      setTags(draftTags);
      setMedia([]);
      setPendingMedia([]);
      setMuscles(msc);
      setIsSystem(false);
      originalRef.current = null;
    } else {
      setName('');
      setTrackingType('reps');
      setDescription('');
      setDetails('');
      setPersonalNote('');
      setTags([]);
      setMedia([]);
      setPendingMedia([]);
      setMuscles([]);
      setIsSystem(false);
      originalRef.current = null;
    }
    setConfirmDeleteEx(false);
    setConfirmDeleteMedia(new Set());
    setShowSaveConfirm(false);
  }, [isOpen, exerciseToEdit, initialDraft]);

  const liveHighlights = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of muscles) {
      const slug = m.muscleGroup.slug || muscleById.get(m.muscleGroup.id)?.slug;
      if (slug) {
        map[slug] = Math.max(map[slug] || 0, m.activationWeight);
      }
    }
    return map;
  }, [muscles, muscleById]);

  const hasUnsavedChanges = (): boolean => {
    if (isEdit && originalRef.current) {
      const orig = originalRef.current;
      if (name !== orig.name) return true;
      if (trackingType !== orig.trackingType) return true;
      if (description !== orig.description) return true;
      if (details !== orig.details) return true;
      if (personalNote !== orig.personalNote) return true;
      if (isSystem !== orig.isSystem) return true;
      const curTagIds = tags.map((t) => t.id).sort();
      if (JSON.stringify(curTagIds) !== JSON.stringify(orig.tagIds)) return true;
      if (serializeMuscles(muscles) !== orig.musclesSig) return true;
      return false;
    }
    return !!(
      name.trim() ||
      description.trim() ||
      details.trim() ||
      personalNote.trim() ||
      tags.length > 0 ||
      muscles.length > 0 ||
      pendingMedia.length > 0
    );
  };

  const handleCloseRequest = () => {
    if (hasUnsavedChanges()) {
      setShowSaveConfirm(true);
    } else {
      onClose();
    }
  };

  const handleSubmit = async () => {
    if (!name.trim() || isLoading) return;
    setIsLoading(true);

    const payload = {
      name: name.trim(),
      tracking_type: trackingType,
      description: description.trim() || null,
      details: details.trim() || null,
      is_system: canMakeSystem ? isSystem : false,
      muscles: muscles.map((m) => ({
        muscle_group_id: m.muscleGroup.id,
        role: m.role,
        activation_weight: Number(m.activationWeight.toFixed(2)),
      })),
      tag_names: tags.map((t) => t.name),
    };

    try {
      if (isEdit && exerciseToEdit?.id) {
        const updated = await api.updateExercise(exerciseToEdit.id, payload);
        if (personalNote.trim() !== (originalRef.current?.personalNote || '').trim()) {
          await api.updateExerciseNote(exerciseToEdit.id, personalNote);
        }
        queryClient.invalidateQueries({ queryKey: ['exercises'] });
        queryClient.invalidateQueries({ queryKey: ['session'] });
        queryClient.invalidateQueries({ queryKey: ['workout-days'] });
        onSave({ ...updated, personal_note: personalNote.trim() || null });
        setShowSaveConfirm(false);
        onClose();
      } else {
        const created = await api.createExercise(payload);
        if (personalNote.trim()) {
          await api.updateExerciseNote(created.id, personalNote);
        }
        const uploadedMedia: ExerciseMedia[] = [];
        for (const item of pendingMedia) {
          try {
            const m = await api.uploadExerciseMedia(created.id, item.file);
            uploadedMedia.push(m);
          } catch (uploadErr: any) {
            toast.error(`Не вдалося завантажити ${item.file.name}: ${uploadErr.message}`);
          }
        }
        revokeAllPending();
        setPendingMedia([]);
        queryClient.invalidateQueries({ queryKey: ['exercises'] });
        queryClient.invalidateQueries({ queryKey: ['session'] });
        queryClient.invalidateQueries({ queryKey: ['workout-days'] });
        onSave({
          ...created,
          personal_note: personalNote.trim() || null,
          media: [...(created.media || []), ...uploadedMedia],
        });
        setShowSaveConfirm(false);
        onClose();
      }
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleMediaInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (isEdit && exerciseToEdit?.id) {
      setUploadingMedia(true);
      try {
        for (const file of files) {
          const newMedia = await api.uploadExerciseMedia(exerciseToEdit.id, file);
          setMedia((prev) => [...prev, newMedia]);
        }
        queryClient.invalidateQueries({ queryKey: ['exercises'] });
      } catch (ex: any) {
        toast.error(`Помилка завантаження: ${ex.message}`);
      } finally {
        setUploadingMedia(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } else {
      const additions: PendingMediaItem[] = files.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        mediaType: file.type.startsWith('video/') ? 'video' : 'image',
      }));
      setPendingMedia((prev) => [...prev, ...additions]);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemovePendingMedia = (id: string) => {
    setPendingMedia((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleDeleteMediaClick = (mediaId: number) => {
    if (!confirmDeleteMedia.has(mediaId)) {
      setConfirmDeleteMedia((prev) => new Set([...prev, mediaId]));
      const timer = setTimeout(() => {
        setConfirmDeleteMedia((prev) => {
          const next = new Set(prev);
          next.delete(mediaId);
          return next;
        });
      }, 3000);
      confirmTimers.current.set(mediaId, timer);
    } else {
      const timer = confirmTimers.current.get(mediaId);
      if (timer) clearTimeout(timer);
      confirmTimers.current.delete(mediaId);
      setConfirmDeleteMedia((prev) => {
        const next = new Set(prev);
        next.delete(mediaId);
        return next;
      });
      doDeleteMedia(mediaId);
    }
  };

  const doDeleteMedia = async (mediaId: number) => {
    if (!exerciseToEdit?.id) return;
    try {
      await api.deleteExerciseMedia(exerciseToEdit.id, mediaId);
      setMedia((prev) => prev.filter((m) => m.id !== mediaId));
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
    } catch (ex: any) {
      toast.error(`Помилка: ${ex.message}`);
    }
  };

  const handleDeleteExercise = async () => {
    if (!exerciseToEdit?.id) return;
    if (!confirmDeleteEx) {
      setConfirmDeleteEx(true);
      confirmDeleteTimer.current = setTimeout(() => setConfirmDeleteEx(false), 3500);
      return;
    }
    if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
    try {
      await api.deleteExercise(exerciseToEdit.id);
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
      onDelete?.();
      onClose();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const updateMuscleRole = (muscleId: number, role: MuscleRole) => {
    setMuscles((prev) =>
      prev.map((m) =>
        m.muscleGroup.id === muscleId
          ? { ...m, role, activationWeight: DEFAULT_ROLE_WEIGHTS[role] }
          : m
      )
    );
  };

  const updateMuscleWeight = (muscleId: number, weight: number) => {
    const clamped = Math.max(0.05, Math.min(1.0, Math.round(weight * 20) / 20));
    setMuscles((prev) =>
      prev.map((m) =>
        m.muscleGroup.id === muscleId ? { ...m, activationWeight: clamped } : m
      )
    );
  };

  const title = isEdit ? '✏️ Редагування вправи' : '✨ Нова вправа';

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={handleCloseRequest}
        onRequestClose={handleCloseRequest}
        title={title}
        fullHeight
        hideCloseButton
        zIndex={zIndex}
        footer={
          <button
            onClick={handleSubmit}
            disabled={!name.trim() || isLoading}
            className="w-full py-3.5 rounded-2xl font-bold text-sm bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-gray-500 transition"
          >
            {isLoading
              ? '⏳ Збереження...'
              : isEdit
              ? '✓ Зберегти зміни'
              : '✓ Зберегти вправу'}
          </button>
        }
      >
        {/* Вкладки */}
        <div className="px-4 pt-3 pb-2 bg-slate-950 sticky top-0 z-10 border-b border-slate-800/70">
          <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('basic')}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                activeTab === 'basic'
                  ? 'bg-slate-800 text-white'
                  : 'text-gray-500 hover:text-white'
              }`}
            >
              Основне
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('muscles')}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                activeTab === 'muscles'
                  ? 'bg-slate-800 text-white'
                  : 'text-gray-500 hover:text-white'
              }`}
            >
              <span>М'язи</span>
              {muscles.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-teal-500/20 text-teal-300">
                  {muscles.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {activeTab === 'basic' && (
          <div className="p-4 space-y-4 pb-8">
            {/* Назва */}
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Назва вправи <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="напр: Жим гантелей на похилій"
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
              />
            </div>

            {/* Тип обліку (reps / duration) */}
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Тип обліку
              </label>
              <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
                <button
                  type="button"
                  onClick={() => setTrackingType('reps')}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                    trackingType === 'reps'
                      ? 'bg-teal-600 text-white'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  Повтори
                </button>
                <button
                  type="button"
                  onClick={() => setTrackingType('duration')}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                    trackingType === 'duration'
                      ? 'bg-teal-600 text-white'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  ⏱ На час
                </button>
              </div>
            </div>

            {/* Короткий опис */}
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Опис
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Короткий опис вправи..."
                rows={2}
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition resize-none"
              />
            </div>

            {/* Деталі / техніка */}
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Деталі
              </label>
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Детальна техніка виконання, типові помилки, дихання..."
                rows={3}
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition resize-none"
              />
            </div>

            {/* Теги */}
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Теги
              </label>
              <div className="flex flex-wrap gap-2 min-h-[36px] items-center">
                {tags.map((tag) => (
                  <span
                    key={tag.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-500/20 text-blue-400 text-xs rounded-full border border-blue-500/30"
                  >
                    {tag.name}
                    <button
                      onClick={() => setTags((prev) => prev.filter((t) => t.id !== tag.id))}
                      className="text-blue-400/70 hover:text-red-400 transition ml-0.5 leading-none"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  onClick={() => setIsTagPickerOpen(true)}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-full border-2 border-dashed border-slate-700 text-gray-500 hover:border-blue-500 hover:text-blue-400 transition text-lg leading-none"
                >
                  +
                </button>
              </div>
            </div>

            {/* Медіа */}
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-2 uppercase tracking-wider">
                Фото / Відео
              </label>
              <div className="flex gap-2 overflow-x-auto pb-1" data-vaul-no-drag>
                {media.map((m, i) => {
                  const isConfirm = confirmDeleteMedia.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className="relative flex-shrink-0 w-24 h-24 rounded-2xl overflow-hidden"
                    >
                      {m.media_type === 'image' ? (
                        <img
                          src={m.url}
                          alt=""
                          className="w-full h-full object-cover cursor-pointer"
                          onClick={() => setLightboxIdx(i)}
                        />
                      ) : (
                        <div
                          className="w-full h-full bg-slate-800 flex flex-col items-center justify-center text-2xl cursor-pointer"
                          onClick={() => setLightboxIdx(i)}
                        >
                          🎥
                          <span className="text-[9px] text-gray-500 mt-1">Відео</span>
                        </div>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteMediaClick(m.id);
                        }}
                        className={`absolute top-1 right-1 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition ${
                          isConfirm ? 'bg-red-600 text-white scale-110' : 'bg-black/60 text-white'
                        }`}
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}

                {pendingMedia.map((pm) => (
                  <div
                    key={pm.id}
                    className="relative flex-shrink-0 w-24 h-24 rounded-2xl overflow-hidden border border-blue-500/40"
                  >
                    {pm.mediaType === 'image' ? (
                      <img src={pm.previewUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-slate-800 flex flex-col items-center justify-center text-2xl">
                        🎥
                        <span className="text-[9px] text-blue-300 mt-1">Готово</span>
                      </div>
                    )}
                    <button
                      onClick={() => handleRemovePendingMedia(pm.id)}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center text-xs font-bold"
                    >
                      ✕
                    </button>
                  </div>
                ))}

                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingMedia}
                  className="flex-shrink-0 w-24 h-24 rounded-2xl border-2 border-dashed border-slate-700 hover:border-blue-500 flex flex-col items-center justify-center gap-1 text-gray-500 hover:text-blue-400 transition"
                >
                  {uploadingMedia ? (
                    <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span className="text-xl">📷</span>
                      <span className="text-[10px]">Додати</span>
                    </>
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
                  className="hidden"
                  onChange={handleMediaInputChange}
                />
              </div>
              <ExerciseMediaGenerator
                exerciseName={name}
                description={description}
                details={details}
                primaryMuscles={muscles
                  .filter((m) => m.role === 'primary')
                  .map((m) => m.muscleGroup.name)}
                disabled={uploadingMedia || isLoading}
                onAccept={async (file) => {
                  if (isEdit && exerciseToEdit?.id) {
                    setUploadingMedia(true);
                    try {
                      const newMedia = await api.uploadExerciseMedia(exerciseToEdit.id, file);
                      setMedia((prev) => [...prev, newMedia]);
                      queryClient.invalidateQueries({ queryKey: ['exercises'] });
                    } finally {
                      setUploadingMedia(false);
                    }
                  } else {
                    const item: PendingMediaItem = {
                      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
                      file,
                      previewUrl: URL.createObjectURL(file),
                      mediaType: file.type.startsWith('video/') ? 'video' : 'image',
                    };
                    setPendingMedia((prev) => [...prev, item]);
                  }
                }}
              />
            </div>

            {/* Особиста нотатка */}
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
                Особиста нотатка
              </label>
              <textarea
                value={personalNote}
                onChange={(e) => setPersonalNote(e.target.value)}
                placeholder="Налаштування тренажера, хват, власні підказки..."
                rows={2}
                className="w-full px-4 py-3 bg-slate-900 border border-slate-800 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition resize-none"
              />
            </div>

            {/* Системна вправа (тільки для адмінів) */}
            {canMakeSystem && (
              <label className="flex items-center gap-3 p-3 bg-slate-900 rounded-2xl cursor-pointer border border-slate-800 hover:border-slate-700 transition">
                <div
                  className={`w-10 h-6 rounded-full transition-colors flex-shrink-0 relative ${
                    isSystem ? 'bg-amber-500' : 'bg-slate-700'
                  }`}
                  onClick={() => setIsSystem(!isSystem)}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${
                      isSystem ? 'left-[18px]' : 'left-0.5'
                    }`}
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">⭐ Системна вправа</p>
                  <p className="text-xs text-gray-500">
                    Доступна в базовій бібліотеці всім користувачам
                  </p>
                </div>
              </label>
            )}

            {isEdit && (
              <button
                onClick={handleDeleteExercise}
                className={`w-full py-2.5 rounded-2xl font-bold text-xs transition border ${
                  confirmDeleteEx
                    ? 'bg-red-600 border-red-500 text-white'
                    : 'bg-transparent border-slate-800 text-gray-500 hover:border-red-800 hover:text-red-400'
                }`}
              >
                {confirmDeleteEx
                  ? '⚠️ Натисніть ще раз для підтвердження'
                  : '🗑 Видалити вправу'}
              </button>
            )}
          </div>
        )}

        {activeTab === 'muscles' && (
          <div className="p-4 space-y-4 pb-8">
            {/* Жива мапа тіла */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
              <BodyMapSvg
                highlights={liveHighlights}
                accentColor="#14b8a6"
                views="both"
                showLabels
                className="w-full h-auto max-w-[300px] mx-auto"
              />
            </div>

            <button
              type="button"
              onClick={() => setIsMusclePickerOpen(true)}
              className="w-full py-3 rounded-2xl border-2 border-dashed border-slate-700 hover:border-teal-500 text-xs font-bold text-teal-400 transition"
            >
              + Додати м'яз
            </button>

            {muscles.length === 0 ? (
              <p className="text-center text-xs text-gray-500 py-4">
                Додайте конкретні м'язи (з 31 листка), щоб бачити навантаження у статистиці
              </p>
            ) : (
              <div className="space-y-2.5">
                {muscles.map((m) => {
                  const parentName =
                    m.muscleGroup.parent_group_id != null
                      ? muscleById.get(m.muscleGroup.parent_group_id)?.name
                      : undefined;
                  return (
                    <div
                      key={m.muscleGroup.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white leading-tight">
                            {m.muscleGroup.name}
                          </p>
                          {parentName && (
                            <p className="text-[10px] text-gray-500 mt-0.5">{parentName}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setMuscles((prev) =>
                              prev.filter((x) => x.muscleGroup.id !== m.muscleGroup.id)
                            )
                          }
                          className="w-7 h-7 rounded-full bg-slate-800 hover:bg-red-900/30 text-gray-400 hover:text-red-400 flex items-center justify-center text-xs transition flex-shrink-0"
                          aria-label="Прибрати м'яз"
                        >
                          ×
                        </button>
                      </div>

                      {/* Вибір ролі */}
                      <div className="flex bg-slate-950 border border-slate-800 p-0.5 rounded-xl gap-0.5">
                        {ROLES.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => updateMuscleRole(m.muscleGroup.id, r)}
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

                      {/* Коефіцієнт активації */}
                      <div className="flex items-center gap-3" data-vaul-no-drag>
                        <span className="text-[10px] text-gray-500 uppercase tracking-wider flex-shrink-0">
                          Вага
                        </span>
                        <input
                          type="range"
                          min={0.05}
                          max={1.0}
                          step={0.05}
                          value={m.activationWeight}
                          onChange={(e) =>
                            updateMuscleWeight(m.muscleGroup.id, parseFloat(e.target.value))
                          }
                          className="flex-1 accent-teal-500 cursor-pointer"
                        />
                        <span className="w-10 text-right font-mono text-xs font-bold text-teal-400 flex-shrink-0">
                          {formatNum(m.activationWeight.toFixed(2))}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {showSaveConfirm && (
        <SaveConfirmDialog
          onSave={handleSubmit}
          onDiscard={() => {
            setShowSaveConfirm(false);
            onClose();
          }}
          onCancel={() => setShowSaveConfirm(false)}
          isSaving={isLoading}
          zIndex={zIndex + 50}
        />
      )}

      <TagPickerModal
        isOpen={isTagPickerOpen}
        onClose={() => setIsTagPickerOpen(false)}
        selectedTagIds={tags.map((t) => t.id)}
        onConfirm={(newTags) => setTags(newTags)}
        zIndex={zIndex + 50}
      />

      <MusclePickerModal
        isOpen={isMusclePickerOpen}
        onClose={() => setIsMusclePickerOpen(false)}
        excludeIds={muscles.map((m) => m.muscleGroup.id)}
        leafOnly
        onPick={(group) =>
          setMuscles((prev) => [
            ...prev,
            {
              muscleGroup: group,
              role: 'primary',
              activationWeight: DEFAULT_ROLE_WEIGHTS.primary,
            },
          ])
        }
        zIndex={zIndex + 60}
      />

      {lightboxIdx !== null && (
        <MediaLightboxModal
          isOpen={true}
          onClose={() => setLightboxIdx(null)}
          media={media}
          initialIdx={lightboxIdx}
          zIndex={zIndex + 100}
        />
      )}
    </>
  );
};
