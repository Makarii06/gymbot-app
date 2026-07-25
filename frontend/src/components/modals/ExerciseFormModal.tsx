import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../api';
import { PopupModal } from './PopupModal';
import { TagPickerModal } from './TagPickerModal';
import { MediaLightboxModal } from './MediaLightboxModal';
import { MusclePickerModal } from './MusclePickerModal';

// ─── Whitelist: tg_id яким дозволено робити об'єкти публічними ──
const PUBLIC_WHITELIST: number[] = [572430509];

/** Повертає tg_id поточного користувача з Telegram WebApp (або 0) */
const getTgUserId = (): number => {
  try {
    const tg = (window as any).Telegram?.WebApp;
    return tg?.initDataUnsafe?.user?.id ?? 0;
  } catch {
    return 0;
  }
};

// ─── MuscleCoefficientsModal ──────────────────────────────────

interface MuscleCoefficientsModalProps {
  isOpen: boolean;
  onClose: () => void;
  muscles: { muscle_group_id: number; muscle_name: string; coefficient: number }[];
  onChange: (updated: { muscle_group_id: number; muscle_name: string; coefficient: number }[]) => void;
  onOpenPicker: () => void;
  zIndex?: number;
}

const MuscleCoefficientsModal: React.FC<MuscleCoefficientsModalProps> = ({
  isOpen,
  onClose,
  muscles,
  onChange,
  onOpenPicker,
  zIndex = 350,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-end justify-center backdrop-blur-sm"
      style={{ zIndex }}
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-700/50 rounded-t-3xl w-full max-w-md text-white shadow-2xl flex flex-col"
        style={{ animation: 'slideUp 0.25s ease-out', maxHeight: '85dvh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center px-6 pt-5 pb-3 flex-shrink-0">
          <h3 className="font-bold text-base text-white">💪 Групи м'язів</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-gray-400 hover:text-white transition"
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto px-6 pb-6 flex-1 space-y-2">
          {muscles.length === 0 && (
            <p className="text-center text-gray-500 text-sm py-6">
              Жодної групи м'язів ще не додано
            </p>
          )}

          {muscles.map((m, i) => (
            <div
              key={m.muscle_group_id}
              className="flex items-center gap-3 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5"
            >
              <span className="flex-1 text-sm text-white font-semibold">{m.muscle_name}</span>
              {/* Coefficient */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-gray-500">к-т:</span>
                <input
                  type="number"
                  min="0.1"
                  max="3"
                  step="0.1"
                  value={m.coefficient}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!isNaN(val) && val > 0) {
                      onChange(muscles.map((x, j) => j === i ? { ...x, coefficient: val } : x));
                    }
                  }}
                  className="w-16 text-center px-2 py-1 bg-slate-700 border border-slate-600 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                onClick={() => onChange(muscles.filter((_, j) => j !== i))}
                className="text-gray-500 hover:text-red-400 text-base transition px-1"
              >
                ✕
              </button>
            </div>
          ))}

          <button
            onClick={onOpenPicker}
            className="w-full py-2.5 mt-2 rounded-xl text-sm font-bold border-2 border-dashed border-slate-600 text-gray-500 hover:border-blue-500 hover:text-blue-400 transition flex items-center justify-center gap-2"
          >
            <span className="text-base">+</span> Додати групу м'язів
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── SaveConfirmDialog ────────────────────────────────────────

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
      <p className="text-center text-gray-500 text-xs mb-5">
        Незбережені зміни будуть втрачені
      </p>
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

// ─── ExerciseFormModal ────────────────────────────────────────

interface ExerciseFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (exercise?: any) => void;
  onDelete?: () => void;
  exerciseToEdit?: any | null;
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
  // Основні поля
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<any[]>([]);
  const [isPublic, setIsPublic] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Медіа
  const [media, setMedia] = useState<any[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [confirmDeleteMedia, setConfirmDeleteMedia] = useState<Set<number>>(new Set());
  const confirmTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Після першого збереження нової вправи — залишаємося відкритими
  const [localExercise, setLocalExercise] = useState<any | null>(null);

  // Inline confirm delete exercise
  const [confirmDeleteEx, setConfirmDeleteEx] = useState(false);
  const confirmDeleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pickers
  const [isTagPickerOpen, setIsTagPickerOpen] = useState(false);
  const [isMuscleCoeffOpen, setIsMuscleCoeffOpen] = useState(false);
  const [isMusclePickerOpen, setIsMusclePickerOpen] = useState(false);

  // М'язи
  const [muscles, setMuscles] = useState<{ muscle_group_id: number; muscle_name: string; coefficient: number }[]>([]);

  // Підтвердження збереження при закритті
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);

  // Whitelist перевірка
  const tgId = getTgUserId();
  const canMakePublic = PUBLIC_WHITELIST.includes(tgId);

  // Відстеження "брудних" змін для режиму редагування
  const originalRef = useRef<{ name: string; description: string; tags: any[]; muscles: any[]; isPublic: boolean } | null>(null);

  const isEdit = !!(exerciseToEdit || localExercise);
  const activeExercise = localExercise || exerciseToEdit;
  const isPostCreate = !!localExercise && !exerciseToEdit;

  useEffect(() => {
    if (isOpen) {
      if (exerciseToEdit) {
        const nm = exerciseToEdit.name || '';
        const desc = exerciseToEdit.description || '';
        const tgs = exerciseToEdit.tags || [];
        const pub = exerciseToEdit.is_public || false;
        const msc = (exerciseToEdit.muscles || []).map((em: any) => ({
          muscle_group_id: em.muscle_group_id,
          muscle_name: em.muscle_group?.name || '',
          coefficient: parseFloat(String(em.coefficient)) || 1.0,
        }));

        setName(nm);
        setDescription(desc);
        setIsPublic(pub);
        setTags(tgs);
        setMedia(exerciseToEdit.media || []);
        setLocalExercise(null);
        setMuscles(msc);

        originalRef.current = { name: nm, description: desc, tags: tgs, muscles: msc, isPublic: pub };
      } else {
        setName('');
        setDescription('');
        setTags([]);
        setMedia([]);
        setMuscles([]);
        setIsPublic(false);
        setLocalExercise(null);
        originalRef.current = null;
      }
      setConfirmDeleteEx(false);
      setConfirmDeleteMedia(new Set());
      setShowSaveConfirm(false);
    }
  }, [isOpen, exerciseToEdit]);

  // Чи є незбережені зміни (лише в режимі редагування існуючої)
  const hasUnsavedChanges = (): boolean => {
    if (!exerciseToEdit || !originalRef.current) return false;
    const orig = originalRef.current;
    if (name !== orig.name) return true;
    if (description !== orig.description) return true;
    if (isPublic !== orig.isPublic) return true;
    if (JSON.stringify(tags.map(t => t.id).sort()) !== JSON.stringify(orig.tags.map((t: any) => t.id).sort())) return true;
    if (JSON.stringify(muscles.map(m => ({ id: m.muscle_group_id, c: m.coefficient }))) !==
        JSON.stringify(orig.muscles.map((m: any) => ({ id: m.muscle_group_id, c: m.coefficient })))) return true;
    return false;
  };

  // ─── Закриття з перевіркою ────────────────────────────────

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

  const handleSaveConfirm = async () => {
    await handleSubmit();
  };

  const handleDiscardConfirm = () => {
    setShowSaveConfirm(false);
    onClose();
  };

  // ─── Збереження ──────────────────────────────────────────

  const handleSubmit = async () => {
    if (!name.trim() || isLoading) return;
    setIsLoading(true);

    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      is_public: isPublic,
      muscles: muscles.map((m) => ({ muscle_group_id: m.muscle_group_id, coefficient: m.coefficient })),
      tag_names: tags.map((t) => t.name),
    };

    try {
      if (isEdit && activeExercise?.id) {
        const updated = await api.updateExercise(activeExercise.id, payload);
        onSave(updated);
        setShowSaveConfirm(false);
        onClose();
      } else {
        // Створення нової → залишаємося відкритими для фото
        const created = await api.createExercise(payload);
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
    onSave(localExercise);
    onClose();
    setLocalExercise(null);
  };

  // ─── Медіа ───────────────────────────────────────────────

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const exId = activeExercise?.id;
    if (!exId) return;
    setUploadingMedia(true);
    try {
      const newMedia = await api.uploadExerciseMedia(exId, file);
      setMedia((prev) => [...prev, newMedia]);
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
        setConfirmDeleteMedia((prev) => { const next = new Set(prev); next.delete(mediaId); return next; });
      }, 3000);
      confirmTimers.current.set(mediaId, timer);
    } else {
      const timer = confirmTimers.current.get(mediaId);
      if (timer) clearTimeout(timer);
      confirmTimers.current.delete(mediaId);
      setConfirmDeleteMedia((prev) => { const next = new Set(prev); next.delete(mediaId); return next; });
      doDeleteMedia(mediaId);
    }
  };

  const doDeleteMedia = async (mediaId: number) => {
    const exId = activeExercise?.id;
    if (!exId) return;
    try {
      await api.deleteExerciseMedia(exId, mediaId);
      setMedia((prev) => prev.filter((m) => m.id !== mediaId));
    } catch (ex: any) {
      alert(`Помилка: ${ex.message}`);
    }
  };

  // ─── Видалення вправи ────────────────────────────────────

  const handleDeleteExercise = async () => {
    if (!confirmDeleteEx) {
      setConfirmDeleteEx(true);
      confirmDeleteTimer.current = setTimeout(() => setConfirmDeleteEx(false), 3500);
      return;
    }
    if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
    try {
      await api.deleteExercise(activeExercise.id);
      onDelete?.();
      onClose();
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    }
  };

  const removeTag = (tagId: number) => setTags((prev) => prev.filter((t) => t.id !== tagId));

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

          {/* ===== МЕДІА-СТРІЧКА ===== */}
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-2 uppercase tracking-wider">
              Фото / Відео
            </label>

            {!hasId ? (
              <div className="flex items-center gap-3 p-3 bg-slate-800/50 border border-dashed border-slate-700 rounded-2xl">
                <span className="text-2xl">📷</span>
                <p className="text-xs text-gray-500">Збережіть вправу, щоб додати фото або відео</p>
              </div>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-1 -mx-6 px-6">
                {media.map((m, i) => {
                  const isConfirm = confirmDeleteMedia.has(m.id);
                  return (
                    <div key={m.id} className="relative flex-shrink-0 w-28 h-28 rounded-2xl overflow-hidden group">
                      {m.media_type === 'image' ? (
                        <img
                          src={m.url}
                          alt=""
                          className="w-full h-full object-cover cursor-pointer"
                          onClick={() => setLightboxIdx(i)}
                        />
                      ) : (
                        <div
                          className="w-full h-full bg-slate-800 flex flex-col items-center justify-center text-3xl cursor-pointer"
                          onClick={() => setLightboxIdx(i)}
                        >
                          🎥
                          <span className="text-[9px] text-gray-500 mt-1">Відео</span>
                        </div>
                      )}
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDeleteMediaClick(m.id); }}
                        className={`absolute top-1 right-1 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition ${
                          isConfirm ? 'bg-red-600 text-white scale-110' : 'bg-black/60 text-white opacity-0 group-hover:opacity-100'
                        }`}
                        title={isConfirm ? 'Ще раз — видалити' : 'Видалити'}
                      >
                        ✕
                      </button>
                      {isConfirm && <div className="absolute inset-0 bg-red-900/30 pointer-events-none" />}
                    </div>
                  );
                })}

                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingMedia}
                  className="flex-shrink-0 w-28 h-28 rounded-2xl border-2 border-dashed border-slate-600 hover:border-blue-500 flex flex-col items-center justify-center gap-1 text-gray-500 hover:text-blue-400 transition"
                >
                  {uploadingMedia ? (
                    <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span className="text-2xl">📷</span>
                      <span className="text-[10px]">Додати</span>
                    </>
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                  className="hidden"
                  onChange={handleMediaUpload}
                />
              </div>
            )}
          </div>

          {/* ===== НАЗВА ===== */}
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Назва вправи <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="напр: Присідання зі штангою"
              className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>

          {/* ===== ОПИС ===== */}
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Опис
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Техніка виконання, нюанси..."
              rows={2}
              className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-2xl text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 transition resize-none"
            />
          </div>

          {/* ===== ТЕГИ ===== */}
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
                    onClick={() => removeTag(tag.id)}
                    className="text-blue-400/70 hover:text-red-400 transition ml-0.5 leading-none"
                  >
                    ×
                  </button>
                </span>
              ))}
              <button
                onClick={() => setIsTagPickerOpen(true)}
                className="inline-flex items-center justify-center w-7 h-7 rounded-full border-2 border-dashed border-slate-600 text-gray-500 hover:border-blue-500 hover:text-blue-400 transition text-lg leading-none"
              >
                +
              </button>
            </div>
          </div>

          {/* ===== КНОПКА ГРУП М'ЯЗІВ ===== */}
          <button
            onClick={() => setIsMuscleCoeffOpen(true)}
            className="w-full flex items-center gap-3 px-4 py-3 bg-slate-800 border border-slate-700 hover:border-slate-600 rounded-2xl text-left transition"
          >
            <span className="text-lg">💪</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-white">Групи м'язів</p>
              <p className="text-xs text-gray-500 truncate">
                {muscles.length === 0
                  ? 'Не вказано'
                  : muscles.map((m) => m.muscle_name).join(', ')}
              </p>
            </div>
            <span className="text-gray-500 text-sm flex-shrink-0">›</span>
          </button>

          {/* ===== ПУБЛІЧНА ВПРАВА (лише для whitelist) ===== */}
          {canMakePublic && (
            <label className="flex items-center gap-3 p-3 bg-slate-800 rounded-2xl cursor-pointer border border-slate-700 hover:border-slate-600 transition">
              <div
                className={`w-10 h-6 rounded-full transition-colors flex-shrink-0 relative ${isPublic ? 'bg-blue-500' : 'bg-slate-600'}`}
                onClick={() => setIsPublic(!isPublic)}
              >
                <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${isPublic ? 'left-[18px]' : 'left-0.5'}`} />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Публічна вправа</p>
                <p className="text-xs text-gray-500">Інші користувачі зможуть її бачити</p>
              </div>
            </label>
          )}

          {/* ===== ГОЛОВНА КНОПКА (тільки для нового запису) ===== */}
          {isPostCreate ? (
            <button
              onClick={handleDone}
              className="w-full py-3.5 rounded-2xl font-bold text-sm bg-emerald-600 hover:bg-emerald-500 transition"
            >
              ✓ Готово
            </button>
          ) : !exerciseToEdit ? (
            /* Нова вправа — кнопка "Зберегти" */
            <button
              onClick={handleSubmit}
              disabled={!name.trim() || isLoading}
              className="w-full py-3.5 rounded-2xl font-bold text-sm bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-gray-500 transition"
            >
              {isLoading ? '⏳ Збереження...' : '✓ Зберегти вправу'}
            </button>
          ) : null /* Редагування — без кнопки: зберігається через хрестик */}

          {/* ===== ВИДАЛИТИ ВПРАВУ ===== */}
          {isEdit && !isPostCreate && (
            <button
              onClick={handleDeleteExercise}
              className={`w-full py-2.5 rounded-2xl font-bold text-xs transition border ${
                confirmDeleteEx
                  ? 'bg-red-600 border-red-500 text-white'
                  : 'bg-transparent border-slate-700 text-gray-500 hover:border-red-800 hover:text-red-400'
              }`}
            >
              {confirmDeleteEx ? '⚠️ Натисніть ще раз для підтвердження' : '🗑 Видалити вправу'}
            </button>
          )}
        </div>
      </PopupModal>

      {/* Підтвердження збереження */}
      {showSaveConfirm && (
        <SaveConfirmDialog
          onSave={handleSaveConfirm}
          onDiscard={handleDiscardConfirm}
          onCancel={() => setShowSaveConfirm(false)}
          isSaving={isLoading}
          zIndex={zIndex + 50}
        />
      )}

      {/* Модальне вікно коефіцієнтів м'язів */}
      <MuscleCoefficientsModal
        isOpen={isMuscleCoeffOpen}
        onClose={() => setIsMuscleCoeffOpen(false)}
        muscles={muscles}
        onChange={setMuscles}
        onOpenPicker={() => { setIsMuscleCoeffOpen(false); setIsMusclePickerOpen(true); }}
        zIndex={zIndex + 30}
      />

      {/* Tag Picker */}
      <TagPickerModal
        isOpen={isTagPickerOpen}
        onClose={() => setIsTagPickerOpen(false)}
        selectedTagIds={tags.map((t) => t.id)}
        onConfirm={(newTags) => setTags(newTags)}
        zIndex={zIndex + 50}
      />

      {/* Muscle Picker */}
      <MusclePickerModal
        isOpen={isMusclePickerOpen}
        onClose={() => {
          setIsMusclePickerOpen(false);
          setIsMuscleCoeffOpen(true);
        }}
        excludeIds={muscles.map((m) => m.muscle_group_id)}
        onPick={(group) => {
          setMuscles((prev) => [
            ...prev,
            { muscle_group_id: group.id, muscle_name: group.name, coefficient: 1.0 },
          ]);
        }}
        zIndex={zIndex + 60}
      />

      {/* Lightbox */}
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
