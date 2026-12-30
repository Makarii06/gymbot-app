import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Film,
  Loader2,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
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
    className="fixed inset-0 bg-black/80 flex items-center justify-center backdrop-blur-[2px] px-6 pointer-events-auto"
    style={{ zIndex }}
    data-modal-layer=""
    data-modal-z={zIndex}
    onClick={onCancel}
  >
    <div
      className="bg-surface-card border border-outline rounded-2xl p-6 w-full max-w-sm shadow-2xl"
      style={{ animation: 'fadeInScale 0.18s ease-out' }}
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-center text-on-surface font-semibold text-base mb-1">Зберегти зміни?</p>
      <p className="text-center text-on-surface-subtle text-xs mb-5">Незбережені зміни будуть втрачені</p>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={onSave}
          disabled={isSaving}
          className="w-full py-3 rounded-xl font-semibold text-sm bg-primary text-on-primary hover:opacity-90 disabled:opacity-50 transition inline-flex items-center justify-center gap-1.5"
        >
          {isSaving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              <span>Збереження...</span>
            </>
          ) : (
            <>
              <Check className="h-4 w-4" strokeWidth={2.25} />
              <span>Так, зберегти</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="w-full py-3 rounded-xl font-medium text-sm bg-surface-elevated hover:border-outline-strong text-on-surface border border-outline transition"
        >
          Ні, скасувати зміни
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="w-full py-2 text-xs text-on-surface-subtle hover:text-on-surface transition"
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

  const title = isEdit ? 'Редагування вправи' : 'Нова вправа';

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
            type="button"
            onClick={handleSubmit}
            disabled={!name.trim() || isLoading}
            className="w-full py-3.5 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary disabled:bg-surface-elevated disabled:text-on-surface-dim transition inline-flex items-center justify-center gap-1.5"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                <span>Збереження...</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4" strokeWidth={2.25} />
                <span>{isEdit ? 'Зберегти зміни' : 'Зберегти вправу'}</span>
              </>
            )}
          </button>
        }
      >
        {/* Вкладки */}
        <div className="px-4 pt-3 pb-2 bg-surface-card/95 backdrop-blur-md sticky top-0 z-10 border-b border-outline">
          <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('basic')}
              className={`flex-1 py-2 rounded-lg text-label-sm transition ${
                activeTab === 'basic'
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-subtle hover:text-on-surface'
              }`}
            >
              Основне
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('muscles')}
              className={`flex-1 py-2 rounded-lg text-label-sm transition flex items-center justify-center gap-1.5 ${
                activeTab === 'muscles'
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-subtle hover:text-on-surface'
              }`}
            >
              <span>М&apos;язи</span>
              {muscles.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] font-semibold tabular-nums ${
                    activeTab === 'muscles'
                      ? 'bg-on-primary/15 text-on-primary'
                      : 'bg-surface-elevated border border-outline-strong text-on-surface'
                  }`}
                >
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
              <label className="block text-xs font-medium text-on-surface-muted mb-1.5">
                Назва вправи <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="напр: Жим гантелей на похилій"
                className="w-full px-3.5 py-3 bg-surface border border-outline rounded-xl text-on-surface text-sm placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition"
              />
            </div>

            {/* Тип обліку (reps / duration) */}
            <div>
              <label className="block text-xs font-medium text-on-surface-muted mb-1.5">
                Тип обліку
              </label>
              <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => setTrackingType('reps')}
                  className={`flex-1 py-2 rounded-lg text-label-sm transition ${
                    trackingType === 'reps'
                      ? 'bg-primary text-on-primary font-semibold'
                      : 'text-on-surface-subtle hover:text-on-surface'
                  }`}
                >
                  Повтори
                </button>
                <button
                  type="button"
                  onClick={() => setTrackingType('duration')}
                  className={`flex-1 py-2 rounded-lg text-label-sm transition inline-flex items-center justify-center gap-1.5 ${
                    trackingType === 'duration'
                      ? 'bg-primary text-on-primary font-semibold'
                      : 'text-on-surface-subtle hover:text-on-surface'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>На час</span>
                </button>
              </div>
            </div>

            {/* Короткий опис */}
            <div>
              <label className="block text-xs font-medium text-on-surface-muted mb-1.5">
                Опис
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Короткий опис вправи..."
                rows={2}
                className="w-full px-3.5 py-3 bg-surface border border-outline rounded-xl text-on-surface text-sm placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition resize-none"
              />
            </div>

            {/* Деталі / техніка */}
            <div>
              <label className="block text-xs font-medium text-on-surface-muted mb-1.5">
                Деталі
              </label>
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Детальна техніка виконання, типові помилки, дихання..."
                rows={3}
                className="w-full px-3.5 py-3 bg-surface border border-outline rounded-xl text-on-surface text-sm placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition resize-none"
              />
            </div>

            {/* Теги */}
            <div>
              <label className="block text-xs font-medium text-on-surface-muted mb-1.5">
                Теги
              </label>
              <div className="flex flex-wrap gap-2 min-h-[36px] items-center">
                {tags.map((tag) => (
                  <span
                    key={tag.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-surface-elevated text-on-surface text-xs rounded-full border border-outline-strong"
                  >
                    {tag.name}
                    <button
                      type="button"
                      onClick={() => setTags((prev) => prev.filter((t) => t.id !== tag.id))}
                      className="text-on-surface-muted hover:text-danger transition ml-0.5 leading-none"
                      aria-label={`Видалити тег ${tag.name}`}
                    >
                      <X className="h-3 w-3" strokeWidth={2} />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setIsTagPickerOpen(true)}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-dashed border-outline-strong text-on-surface-muted hover:border-primary hover:text-primary transition"
                  aria-label="Додати тег"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </div>
            </div>

            {/* Медіа */}
            <div>
              <label className="block text-xs font-medium text-on-surface-muted mb-2">
                Фото / Відео
              </label>
              <div className="flex gap-2 overflow-x-auto pb-1" data-vaul-no-drag>
                {media.map((m, i) => {
                  const isConfirm = confirmDeleteMedia.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className="relative flex-shrink-0 w-24 h-24 rounded-xl overflow-hidden border border-outline"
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
                          className="w-full h-full bg-surface-elevated flex flex-col items-center justify-center gap-1 cursor-pointer"
                          onClick={() => setLightboxIdx(i)}
                        >
                          <Film className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                          <span className="text-[10px] text-on-surface-subtle">Відео</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteMediaClick(m.id);
                        }}
                        className={`absolute top-1 right-1 w-6 h-6 rounded-full flex items-center justify-center transition ${
                          isConfirm
                            ? 'bg-danger text-on-surface scale-110'
                            : 'bg-black/65 border border-white/15 text-white'
                        }`}
                        aria-label="Видалити медіа"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                    </div>
                  );
                })}

                {pendingMedia.map((pm) => (
                  <div
                    key={pm.id}
                    className="relative flex-shrink-0 w-24 h-24 rounded-xl overflow-hidden border border-outline-strong"
                  >
                    {pm.mediaType === 'image' ? (
                      <img src={pm.previewUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-surface-elevated flex flex-col items-center justify-center gap-1">
                        <Film className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                        <span className="text-[10px] text-on-surface-muted">Готово</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemovePendingMedia(pm.id)}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center"
                      aria-label="Прибрати медіа"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingMedia}
                  className="flex-shrink-0 w-24 h-24 rounded-xl border border-dashed border-outline-strong bg-surface hover:border-primary/50 flex flex-col items-center justify-center gap-1.5 text-on-surface-muted hover:text-primary transition"
                >
                  {uploadingMedia ? (
                    <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <Camera className="h-5 w-5" strokeWidth={1.5} />
                      <span className="text-[10px] font-medium">Додати</span>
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
              <label className="block text-xs font-medium text-on-surface-muted mb-1.5">
                Особиста нотатка
              </label>
              <textarea
                value={personalNote}
                onChange={(e) => setPersonalNote(e.target.value)}
                placeholder="Налаштування тренажера, хват, власні підказки..."
                rows={2}
                className="w-full px-3.5 py-3 bg-surface border border-outline rounded-xl text-on-surface text-sm placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition resize-none"
              />
            </div>

            {/* Системна вправа (тільки для адмінів) */}
            {canMakeSystem && (
              <label className="flex items-center gap-3 p-3 bg-surface rounded-xl cursor-pointer border border-outline hover:border-outline-strong transition">
                <div
                  className={`w-10 h-6 rounded-full transition-colors flex-shrink-0 relative ${
                    isSystem ? 'bg-primary' : 'bg-outline-strong'
                  }`}
                  onClick={() => setIsSystem(!isSystem)}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full shadow transition-[left,background-color] ${
                      isSystem ? 'bg-on-primary left-[18px]' : 'bg-on-surface left-0.5'
                    }`}
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-on-surface inline-flex items-center gap-1.5">
                    <Star className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
                    <span>Системна вправа</span>
                  </p>
                  <p className="text-xs text-on-surface-subtle">
                    Доступна в базовій бібліотеці всім користувачам
                  </p>
                </div>
              </label>
            )}

            {isEdit && (
              <button
                type="button"
                onClick={handleDeleteExercise}
                className={`w-full py-2.5 rounded-xl font-semibold text-xs transition border inline-flex items-center justify-center gap-1.5 ${
                  confirmDeleteEx
                    ? 'bg-danger/20 border-danger/55 text-danger'
                    : 'bg-danger/8 border-danger/30 text-danger hover:bg-danger/15'
                }`}
              >
                {confirmDeleteEx ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Натисніть ще раз для підтвердження</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Видалити вправу</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {activeTab === 'muscles' && (
          <div className="p-4 space-y-4 pb-8">
            {/* Жива мапа тіла */}
            <div className="bg-surface border border-outline rounded-2xl p-3">
              <BodyMapSvg
                highlights={liveHighlights}
                accentColor="#FAFAFA"
                views="both"
                showLabels
                className="w-full h-auto max-w-[300px] mx-auto"
              />
            </div>

            <button
              type="button"
              onClick={() => setIsMusclePickerOpen(true)}
              className="w-full py-3 rounded-xl border border-dashed border-outline-strong bg-surface hover:border-primary/50 text-xs font-semibold text-on-surface transition inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Додати м&apos;яз</span>
            </button>

            {muscles.length === 0 ? (
              <p className="text-center text-xs text-on-surface-subtle py-4">
                Додайте конкретні м&apos;язи (з 31 листка), щоб бачити навантаження у статистиці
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
                      className="bg-surface border border-outline rounded-2xl p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-on-surface leading-tight">
                            {m.muscleGroup.name}
                          </p>
                          {parentName && (
                            <p className="text-[11px] text-on-surface-subtle mt-0.5">{parentName}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setMuscles((prev) =>
                              prev.filter((x) => x.muscleGroup.id !== m.muscleGroup.id)
                            )
                          }
                          className="w-7 h-7 rounded-lg border border-outline bg-surface-elevated hover:border-danger/35 text-on-surface-muted hover:text-danger flex items-center justify-center transition flex-shrink-0"
                          aria-label="Прибрати м'яз"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>

                      {/* Вибір ролі */}
                      <div className="flex bg-surface-card border border-outline p-0.5 rounded-xl gap-0.5">
                        {ROLES.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => updateMuscleRole(m.muscleGroup.id, r)}
                            className={`flex-1 py-1.5 rounded-lg text-[11px] transition ${
                              m.role === r
                                ? 'bg-primary text-on-primary font-semibold'
                                : 'text-on-surface-subtle hover:text-on-surface'
                            }`}
                          >
                            {ROLE_LABELS[r]}
                          </button>
                        ))}
                      </div>

                      {/* Коефіцієнт активації */}
                      <div className="flex items-center gap-3" data-vaul-no-drag>
                        <span className="text-[11px] text-on-surface-subtle flex-shrink-0">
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
                          className="flex-1 accent-white cursor-pointer"
                        />
                        <span className="w-10 text-right font-mono text-xs font-semibold text-on-surface tabular-nums flex-shrink-0">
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
