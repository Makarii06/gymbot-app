import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { Exercise, ExerciseMedia, MuscleGroup, Tag } from '../../types';
import { MediaLightboxModal } from './MediaLightboxModal';
import { MusclePickerModal } from './MusclePickerModal';
import { PopupModal } from './PopupModal';
import { TagPickerModal } from './TagPickerModal';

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
    className="fixed inset-0 bg-black/80 flex items-center justify-center backdrop-blur-sm px-6"
    style={{ zIndex }}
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
  zIndex?: number;
}

export const ExerciseFormModal: React.FC<ExerciseFormModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onDelete,
  exerciseToEdit,
  zIndex = 250,
}) => {
  const queryClient = useQueryClient();
  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
    enabled: isOpen,
  });

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<Tag[]>([]);
  const [muscles, setMuscles] = useState<MuscleGroup[]>([]);
  const [isSystem, setIsSystem] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const [media, setMedia] = useState<ExerciseMedia[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [confirmDeleteMedia, setConfirmDeleteMedia] = useState<Set<number>>(new Set());
  const confirmTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [localExercise, setLocalExercise] = useState<Exercise | null>(null);
  const [confirmDeleteEx, setConfirmDeleteEx] = useState(false);
  const confirmDeleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isTagPickerOpen, setIsTagPickerOpen] = useState(false);
  const [isMusclePickerOpen, setIsMusclePickerOpen] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);

  const originalRef = useRef<{
    name: string;
    description: string;
    tagIds: number[];
    muscleIds: number[];
    isSystem: boolean;
  } | null>(null);

  const isEdit = !!(exerciseToEdit || localExercise);
  const activeExercise = localExercise || exerciseToEdit;
  const isPostCreate = !!localExercise && !exerciseToEdit;
  const canMakeSystem = !!me?.is_admin;

  useEffect(() => {
    if (!isOpen) return;
    if (exerciseToEdit) {
      const nm = exerciseToEdit.name || '';
      const desc = exerciseToEdit.description || '';
      const tgs = exerciseToEdit.tags || [];
      const sys = !!exerciseToEdit.is_system;
      const msc: MuscleGroup[] = (exerciseToEdit.muscles || [])
        .map((em) => em.muscle_group || { id: em.muscle_group_id, name: '' })
        .filter((g) => g.id);

      setName(nm);
      setDescription(desc);
      setIsSystem(sys);
      setTags(tgs);
      setMedia(exerciseToEdit.media || []);
      setLocalExercise(null);
      setMuscles(msc);

      originalRef.current = {
        name: nm,
        description: desc,
        tagIds: tgs.map((t) => t.id).sort(),
        muscleIds: msc.map((m) => m.id).sort(),
        isSystem: sys,
      };
    } else {
      setName('');
      setDescription('');
      setTags([]);
      setMedia([]);
      setMuscles([]);
      setIsSystem(false);
      setLocalExercise(null);
      originalRef.current = null;
    }
    setConfirmDeleteEx(false);
    setConfirmDeleteMedia(new Set());
    setShowSaveConfirm(false);
  }, [isOpen, exerciseToEdit]);

  const hasUnsavedChanges = (): boolean => {
    if (!exerciseToEdit || !originalRef.current) return false;
    const orig = originalRef.current;
    if (name !== orig.name) return true;
    if (description !== orig.description) return true;
    if (isSystem !== orig.isSystem) return true;
    const curTagIds = tags.map((t) => t.id).sort();
    const curMuscleIds = muscles.map((m) => m.id).sort();
    if (JSON.stringify(curTagIds) !== JSON.stringify(orig.tagIds)) return true;
    if (JSON.stringify(curMuscleIds) !== JSON.stringify(orig.muscleIds)) return true;
    return false;
  };

  const handleCloseRequest = () => {
    if (isPostCreate) {
      handleDone();
      return;
    }
    if (exerciseToEdit && hasUnsavedChanges()) {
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
      description: description.trim() || null,
      is_system: canMakeSystem ? isSystem : false,
      muscle_group_ids: muscles.map((m) => m.id),
      tag_names: tags.map((t) => t.name),
    };

    try {
      if (isEdit && activeExercise?.id) {
        const updated = await api.updateExercise(activeExercise.id, payload);
        queryClient.invalidateQueries({ queryKey: ['exercises'] });
        onSave(updated);
        setShowSaveConfirm(false);
        onClose();
      } else {
        const created = await api.createExercise(payload);
        queryClient.invalidateQueries({ queryKey: ['exercises'] });
        setLocalExercise(created);
        setMedia(created.media || []);
        setTags(created.tags || []);
        originalRef.current = null;
      }
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDone = () => {
    queryClient.invalidateQueries({ queryKey: ['exercises'] });
    onSave(localExercise);
    onClose();
    setLocalExercise(null);
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeExercise?.id) return;
    setUploadingMedia(true);
    try {
      const newMedia = await api.uploadExerciseMedia(activeExercise.id, file);
      setMedia((prev) => [...prev, newMedia]);
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
    } catch (ex: any) {
      alert(`Помилка завантаження: ${ex.message}`);
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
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
    if (!activeExercise?.id) return;
    try {
      await api.deleteExerciseMedia(activeExercise.id, mediaId);
      setMedia((prev) => prev.filter((m) => m.id !== mediaId));
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
    } catch (ex: any) {
      alert(`Помилка: ${ex.message}`);
    }
  };

  const handleDeleteExercise = async () => {
    if (!activeExercise?.id) return;
    if (!confirmDeleteEx) {
      setConfirmDeleteEx(true);
      confirmDeleteTimer.current = setTimeout(() => setConfirmDeleteEx(false), 3500);
      return;
    }
    if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
    try {
      await api.deleteExercise(activeExercise.id);
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
      onDelete?.();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const hasId = !!activeExercise?.id;
  const title = exerciseToEdit
    ? '✏️ Редагування вправи'
    : localExercise
    ? '✨ Вправа збережена!'
    : '✨ Нова вправа';

  return (
    <>
      <PopupModal isOpen={isOpen} onClose={handleCloseRequest} title={title} zIndex={zIndex}>
        <div className="space-y-4">
          {/* Медіа */}
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-2 uppercase tracking-wider">
              Фото / Відео
            </label>
            {!hasId ? (
              <div className="flex items-center gap-3 p-3 bg-slate-900 border border-dashed border-slate-700 rounded-2xl">
                <span className="text-2xl">📷</span>
                <p className="text-xs text-gray-500">Спочатку збережіть вправу, щоб додати фото або відео</p>
              </div>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {media.map((m, i) => {
                  const isConfirm = confirmDeleteMedia.has(m.id);
                  return (
                    <div key={m.id} className="relative flex-shrink-0 w-24 h-24 rounded-2xl overflow-hidden">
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
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
                  className="hidden"
                  onChange={handleMediaUpload}
                />
              </div>
            )}
          </div>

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

          {/* Опис */}
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Техніка / Опис
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Техніка виконання, нюанси..."
              rows={2}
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

          {/* Групи м'язів (без коефіцієнтів) */}
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Групи м'язів
            </label>
            <div className="flex flex-wrap gap-2 min-h-[36px] items-center">
              {muscles.map((m) => (
                <span
                  key={m.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-500/15 text-emerald-400 text-xs rounded-full border border-emerald-500/30 capitalize"
                >
                  {m.name}
                  <button
                    onClick={() => setMuscles((prev) => prev.filter((x) => x.id !== m.id))}
                    className="text-emerald-400/70 hover:text-red-400 transition ml-0.5 leading-none"
                  >
                    ×
                  </button>
                </span>
              ))}
              <button
                onClick={() => setIsMusclePickerOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full border-2 border-dashed border-slate-700 text-xs text-gray-400 hover:border-emerald-500 hover:text-emerald-400 transition"
              >
                + М'яз
              </button>
            </div>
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
                <p className="text-xs text-gray-500">Доступна в базовій бібліотеці всім користувачам</p>
              </div>
            </label>
          )}

          {/* Головна кнопка */}
          {isPostCreate ? (
            <button
              onClick={handleDone}
              className="w-full py-3.5 rounded-2xl font-bold text-sm bg-emerald-600 hover:bg-emerald-500 transition"
            >
              ✓ Готово
            </button>
          ) : !exerciseToEdit ? (
            <button
              onClick={handleSubmit}
              disabled={!name.trim() || isLoading}
              className="w-full py-3.5 rounded-2xl font-bold text-sm bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-gray-500 transition"
            >
              {isLoading ? '⏳ Збереження...' : '✓ Зберегти вправу'}
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={!name.trim() || isLoading}
              className="w-full py-3.5 rounded-2xl font-bold text-sm bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-gray-500 transition"
            >
              {isLoading ? '⏳ Збереження...' : '✓ Зберегти зміни'}
            </button>
          )}

          {isEdit && !isPostCreate && (
            <button
              onClick={handleDeleteExercise}
              className={`w-full py-2.5 rounded-2xl font-bold text-xs transition border ${
                confirmDeleteEx
                  ? 'bg-red-600 border-red-500 text-white'
                  : 'bg-transparent border-slate-800 text-gray-500 hover:border-red-800 hover:text-red-400'
              }`}
            >
              {confirmDeleteEx ? '⚠️ Натисніть ще раз для підтвердження' : '🗑 Видалити вправу'}
            </button>
          )}
        </div>
      </PopupModal>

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
        excludeIds={muscles.map((m) => m.id)}
        onPick={(group) => setMuscles((prev) => [...prev, group])}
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
