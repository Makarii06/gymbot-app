import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { Exercise } from '../../types';
import { haptic } from '../../hooks/useTelegram';
import { FullscreenModal } from './FullscreenModal';
import { MediaLightboxModal } from './MediaLightboxModal';

interface ExerciseInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  exercise: Exercise | null;
  myUserId?: number | null;
  zIndex?: number;
  onToggleSelect?: () => void;
  isSelected?: boolean;
  onExerciseSaved?: (saved: Exercise) => void;
}

export const ExerciseInfoModal: React.FC<ExerciseInfoModalProps> = ({
  isOpen,
  onClose,
  exercise,
  myUserId,
  zIndex = 400,
  onToggleSelect,
  isSelected = false,
  onExerciseSaved,
}) => {
  const queryClient = useQueryClient();
  const [mediaIdx, setMediaIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const [personalNote, setPersonalNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteSavedToast, setNoteSavedToast] = useState(false);

  const [savingCopy, setSavingCopy] = useState(false);
  const [alreadySaved, setAlreadySaved] = useState(false);

  useEffect(() => {
    if (isOpen && exercise) {
      setMediaIdx(0);
      setPersonalNote(exercise.personal_note || '');
      setAlreadySaved(!!exercise.already_saved);
      setNoteSavedToast(false);
    }
  }, [isOpen, exercise]);

  if (!exercise) return null;

  const media = exercise.media || [];
  const tags = exercise.tags || [];
  const muscles = exercise.muscles || [];

  const safeIdx = Math.min(mediaIdx, Math.max(0, media.length - 1));
  const prev = () => setMediaIdx((i) => Math.max(0, i - 1));
  const next = () => setMediaIdx((i) => Math.min(media.length - 1, i + 1));

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = touchStartX.current - e.changedTouches[0].clientX;
    const dy = Math.abs(touchStartY.current - e.changedTouches[0].clientY);
    if (Math.abs(dx) > 50 && Math.abs(dx) > dy) {
      dx > 0 ? next() : prev();
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  const handleSavePersonalNote = async () => {
    setSavingNote(true);
    try {
      await api.updateExerciseNote(exercise.id, personalNote);
      haptic.success();
      setNoteSavedToast(true);
      setTimeout(() => setNoteSavedToast(false), 2000);
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
      queryClient.invalidateQueries({ queryKey: ['session'] });
    } catch (e: any) {
      alert(`Помилка збереження нотатки: ${e.message}`);
    } finally {
      setSavingNote(false);
    }
  };

  const canSaveToMyGallery =
    !exercise.is_system && myUserId != null && exercise.owner_id !== myUserId;

  const handleSaveForeign = async () => {
    if (savingCopy || alreadySaved) return;
    setSavingCopy(true);
    try {
      const saved = await api.saveExercise(exercise.id);
      setAlreadySaved(true);
      haptic.success();
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
      onExerciseSaved?.(saved);
    } catch (e: any) {
      if (e.message?.includes('вже зберегли')) {
        setAlreadySaved(true);
      } else {
        alert(`Помилка: ${e.message}`);
      }
    } finally {
      setSavingCopy(false);
    }
  };

  return (
    <>
      <FullscreenModal isOpen={isOpen} onClose={onClose} title={exercise.name} zIndex={zIndex}>
        <div className="pb-8">
          {/* Медіа-карусель */}
          <div className="bg-slate-950 relative overflow-hidden">
            {media.length > 0 ? (
              <>
                <div
                  className="relative w-full"
                  style={{ aspectRatio: '4/3' }}
                  onTouchStart={handleTouchStart}
                  onTouchEnd={handleTouchEnd}
                >
                  <div
                    className="flex h-full transition-transform duration-300 ease-out"
                    style={{ transform: `translateX(-${safeIdx * 100}%)` }}
                  >
                    {media.map((m, i) => (
                      <div
                        key={m.id}
                        className="flex-shrink-0 w-full h-full bg-slate-950 flex items-center justify-center cursor-pointer"
                        onClick={() => {
                          setMediaIdx(i);
                          setLightboxOpen(true);
                        }}
                      >
                        {m.media_type === 'image' ? (
                          <img
                            src={m.url}
                            alt={exercise.name}
                            className="w-full h-full object-contain select-none"
                            draggable={false}
                          />
                        ) : (
                          <video
                            src={m.url}
                            className="w-full h-full object-contain"
                            onClick={(e) => e.stopPropagation()}
                            controls
                          />
                        )}
                      </div>
                    ))}
                  </div>

                  {safeIdx > 0 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        prev();
                      }}
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center text-lg"
                    >
                      ‹
                    </button>
                  )}
                  {safeIdx < media.length - 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        next();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center text-lg"
                    >
                      ›
                    </button>
                  )}
                  {media.length > 1 && (
                    <div className="absolute bottom-2 right-2 bg-black/50 text-white text-[10px] px-2 py-0.5 rounded-full">
                      {safeIdx + 1}/{media.length}
                    </div>
                  )}
                </div>

                {media.length > 1 && (
                  <div className="flex gap-1.5 justify-center py-2 px-3 bg-slate-950">
                    {media.map((m, i) => (
                      <button
                        key={m.id}
                        onClick={() => setMediaIdx(i)}
                        className={`w-8 h-8 rounded-lg overflow-hidden flex-shrink-0 transition ${
                          i === safeIdx ? 'ring-2 ring-blue-500 opacity-100' : 'opacity-40 hover:opacity-60'
                        }`}
                      >
                        {m.media_type === 'image' ? (
                          <img src={m.url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full bg-slate-700 flex items-center justify-center text-xs">
                            🎥
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="w-full bg-slate-950 flex items-center justify-center" style={{ aspectRatio: '4/3' }}>
                <span className="text-7xl opacity-20">💪</span>
              </div>
            )}
          </div>

          {/* Контент */}
          <div className="p-4 space-y-4">
            {/* Бейдж системності */}
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] px-2.5 py-1 rounded-full border ${
                  exercise.is_system
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                    : 'bg-slate-900 text-gray-400 border-slate-800'
                }`}
              >
                {exercise.is_system ? '⭐ Системна вправа' : '👤 Авторська вправа'}
              </span>
            </div>

            {exercise.description && (
              <div>
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                  Опис
                </h3>
                <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">
                  {exercise.description}
                </p>
              </div>
            )}

            {tags.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                  Теги
                </h3>
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => (
                    <span
                      key={tag.id}
                      className="px-2.5 py-1 bg-blue-500/15 text-blue-400 text-xs rounded-full border border-blue-500/20"
                    >
                      {tag.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {muscles.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                  Групи м'язів
                </h3>
                <div className="flex flex-wrap gap-2">
                  {muscles.map((m) => (
                    <span
                      key={m.muscle_group_id}
                      className="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 text-xs rounded-full border border-emerald-500/20 capitalize"
                    >
                      {m.muscle_group?.name || '—'}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Особиста нотатка до вправи (user_exercise_notes) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                  📝 Моя нотатка до вправи
                </h3>
                {noteSavedToast && (
                  <span className="text-[11px] text-emerald-400 font-semibold">✓ Збережено</span>
                )}
              </div>
              <textarea
                value={personalNote}
                onChange={(e) => setPersonalNote(e.target.value)}
                onBlur={handleSavePersonalNote}
                placeholder="Налаштування тренажера, хват, нюанси техніки..."
                rows={2}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 transition resize-none"
              />
              <button
                onClick={handleSavePersonalNote}
                disabled={savingNote}
                className="w-full py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-blue-400 transition disabled:opacity-50"
              >
                {savingNote ? '⏳ Збереження...' : 'Зберегти нотатку'}
              </button>
            </div>

            {onToggleSelect && (
              <button
                onClick={onToggleSelect}
                className={`w-full py-3.5 rounded-2xl font-bold text-sm transition ${
                  isSelected
                    ? 'bg-blue-600 hover:bg-blue-500 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                }`}
              >
                {isSelected ? '✓ Вибрано — зняти виділення' : 'Виділити вправу'}
              </button>
            )}

            {/* Зберегти чужу (напр. тренерську) вправу собі */}
            {canSaveToMyGallery && (
              <button
                onClick={handleSaveForeign}
                disabled={savingCopy || alreadySaved}
                className={`w-full py-3 rounded-2xl font-bold text-sm transition ${
                  alreadySaved
                    ? 'bg-emerald-900/30 text-emerald-400 border border-emerald-800/40'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                {savingCopy
                  ? '⏳ Копіювання...'
                  : alreadySaved
                  ? '✓ Вже збережено у вашій галереї'
                  : '⬇️ Зберегти собі в галерею'}
              </button>
            )}
          </div>
        </div>
      </FullscreenModal>

      {lightboxOpen && (
        <MediaLightboxModal
          isOpen={true}
          onClose={() => setLightboxOpen(false)}
          media={media}
          initialIdx={safeIdx}
          zIndex={zIndex + 50}
        />
      )}
    </>
  );
};
