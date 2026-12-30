import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Download, Film, Loader2, Pencil, Star, TrendingUp } from 'lucide-react';
import { api } from '../../api';
import type { Exercise, MuscleRole } from '../../types';
import { haptic } from '../../hooks/useTelegram';
import { formatDuration, formatNum } from '../../utils/format';
import { ROLE_LABELS } from '../../utils/muscles';
import { BodyMapSvg } from '../muscles/BodyMapSvg';
import { toast } from '../ui/ToastProvider';
import { BottomSheet } from './BottomSheet';
import { MediaLightboxModal } from './MediaLightboxModal';

interface ExerciseInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  exercise: Exercise | null;
  myUserId?: number | null;
  studentId?: number;
  zIndex?: number;
  onToggleSelect?: () => void;
  isSelected?: boolean;
  onExerciseSaved?: (saved: Exercise) => void;
  onEdit?: () => void;
}

const ROLE_ORDER: Record<MuscleRole, number> = {
  primary: 0,
  secondary: 1,
  stabilizer: 2,
};

export const ExerciseInfoModal: React.FC<ExerciseInfoModalProps> = ({
  isOpen,
  onClose,
  exercise,
  myUserId,
  studentId,
  zIndex = 400,
  onToggleSelect,
  isSelected = false,
  onExerciseSaved,
  onEdit,
}) => {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'overview' | 'history'>('overview');
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const [savingCopy, setSavingCopy] = useState(false);
  const [alreadySaved, setAlreadySaved] = useState(false);

  // Редагована особиста нотатка
  const [noteDraft, setNoteDraft] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteSavedBadge, setNoteSavedBadge] = useState(false);

  useEffect(() => {
    if (isOpen && exercise) {
      setTab('overview');
      setAlreadySaved(!!exercise.already_saved);
      const initialNote = exercise.personal_note || '';
      setNoteDraft(initialNote);
      setSavedNote(initialNote);
      setNoteSavedBadge(false);
    }
  }, [isOpen, exercise?.id]);

  const { data: historyData, isLoading: loadingHistory } = useQuery({
    queryKey: ['stats', 'exercise-history', exercise?.id, studentId ?? 'me'],
    queryFn: () => api.getExerciseHistory(exercise!.id, studentId),
    enabled: isOpen && !!exercise && tab === 'history',
  });

  const sortedMuscles = useMemo(() => {
    const list = [...(exercise?.muscles || [])];
    list.sort((a, b) => {
      const rDiff = (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9);
      if (rDiff !== 0) return rDiff;
      return Number(b.activation_weight) - Number(a.activation_weight);
    });
    return list;
  }, [exercise?.muscles]);

  const highlights = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of sortedMuscles) {
      const slug = m.muscle_group?.slug;
      if (slug) {
        map[slug] = Math.max(map[slug] || 0, Number(m.activation_weight) || 0.25);
      }
    }
    return map;
  }, [sortedMuscles]);

  if (!exercise) return null;

  const media = exercise.media || [];
  const tags = exercise.tags || [];
  const firstMedia = media[0];
  const noteDirty = noteDraft.trim() !== savedNote.trim();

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
        toast.error(`Помилка: ${e.message}`);
      }
    } finally {
      setSavingCopy(false);
    }
  };

  const handleSaveNote = async () => {
    if (savingNote || !noteDirty) return;
    setSavingNote(true);
    setNoteSavedBadge(false);
    try {
      await api.updateExerciseNote(exercise.id, noteDraft);
      const cleaned = noteDraft.trim();
      setSavedNote(cleaned);
      setNoteDraft(cleaned);
      setNoteSavedBadge(true);
      queryClient.invalidateQueries({ queryKey: ['exercises'] });
      queryClient.invalidateQueries({ queryKey: ['session'] });
      queryClient.invalidateQueries({ queryKey: ['workout-days'] });
      setTimeout(() => setNoteSavedBadge(false), 2000);
    } catch (e: any) {
      toast.error(`Помилка збереження нотатки: ${e.message}`);
    } finally {
      setSavingNote(false);
    }
  };

  const isDuration = (historyData?.tracking_type || exercise.tracking_type) === 'duration';

  const headerContent = (
    <div className="flex items-start gap-3">
      {/* Зліва: назва, опис, теги */}
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-base font-semibold text-on-surface leading-snug break-words">
            {exercise.name}
          </h2>
          {exercise.is_system && (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline">
              <Star className="h-3 w-3" strokeWidth={1.5} />
              Системна
            </span>
          )}
          {exercise.tracking_type === 'duration' && (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline">
              <Clock className="h-3 w-3" strokeWidth={1.5} />
              На час
            </span>
          )}
        </div>

        {exercise.description && (
          <p className="text-xs text-on-surface-muted leading-relaxed line-clamp-3 whitespace-pre-wrap">
            {exercise.description}
          </p>
        )}

        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {tags.map((tag) => (
              <span
                key={tag.id}
                className="px-2 py-0.5 bg-surface-elevated text-on-surface-muted text-[10px] rounded-full border border-outline"
              >
                {tag.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Справа: кнопка редагування + компактна мініатюра медіа */}
      <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="h-8 w-8 rounded-lg bg-surface-elevated hover:border-outline-strong border border-outline flex items-center justify-center text-on-surface-muted hover:text-primary transition"
            aria-label="Редагувати вправу"
            title="Редагувати"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}
        {firstMedia && (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="relative w-20 h-20 rounded-xl overflow-hidden bg-surface border border-outline flex-shrink-0 hover:border-outline-strong transition"
            aria-label="Відкрити медіа"
          >
            {firstMedia.media_type === 'image' ? (
              <img
                src={firstMedia.url}
                alt={exercise.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-surface-elevated">
                <Film className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                <span className="text-[10px] text-on-surface-subtle">Відео</span>
              </div>
            )}
            {media.length > 1 && (
              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full bg-black/75 border border-white/15 font-mono text-[9px] font-semibold text-white tabular-nums">
                {media.length}
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={onClose}
        title={exercise.name}
        headerContent={headerContent}
        fullHeight
        hideCloseButton
        zIndex={zIndex}
      >
        {/* Вкладки */}
        <div className="px-4 pt-3 pb-2 bg-surface-card/95 backdrop-blur-md sticky top-0 z-10 border-b border-outline">
          <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setTab('overview')}
              className={`flex-1 py-2 rounded-lg text-label-sm transition ${
                tab === 'overview'
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-subtle hover:text-on-surface'
              }`}
            >
              Огляд
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`flex-1 py-2 rounded-lg text-label-sm transition ${
                tab === 'history'
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-subtle hover:text-on-surface'
              }`}
            >
              Статистика та історія
            </button>
          </div>
        </div>

        {tab === 'overview' && (
          <div className="p-4 space-y-4 pb-8">
            {/* Мапа тіла + список м'язів */}
            <div className="bg-surface border border-outline rounded-2xl p-3">
              <div className="grid grid-cols-12 gap-3 items-start">
                <div className="col-span-6">
                  <BodyMapSvg
                    highlights={highlights}
                    accentColor="#FAFAFA"
                    views="both"
                    showLabels
                    className="w-full h-auto"
                  />
                </div>

                <div className="col-span-6 space-y-1.5">
                  <p className="text-[11px] font-medium text-on-surface-subtle">
                    Задіяні м&apos;язи
                  </p>
                  {sortedMuscles.length === 0 ? (
                    <p className="text-xs text-on-surface-subtle py-2">М&apos;язи не вказані</p>
                  ) : (
                    <div className="space-y-1.5">
                      {sortedMuscles.map((m) => {
                        const weight = Number(m.activation_weight);
                        const cardClass =
                          m.role === 'primary'
                            ? 'border-outline-strong bg-surface-elevated'
                            : m.role === 'secondary'
                            ? 'border-outline bg-surface-card'
                            : 'border-outline bg-surface/60';
                        return (
                          <div
                            key={m.muscle_group_id}
                            className={`rounded-xl border px-2.5 py-1.5 ${cardClass}`}
                          >
                            <p className="text-[11px] font-semibold leading-tight text-on-surface">
                              {m.muscle_group?.name || '—'}
                            </p>
                            <div className="flex items-center justify-between text-[10px] mt-0.5 text-on-surface-muted">
                              <span>{ROLE_LABELS[m.role] || m.role}</span>
                              <span className="font-mono font-semibold text-on-surface tabular-nums">
                                {formatNum(weight.toFixed(2))}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Деталі */}
            {exercise.details && (
              <div className="bg-surface border border-outline rounded-2xl p-3.5 space-y-1.5">
                <h3 className="text-[11px] font-medium text-on-surface-subtle">
                  Деталі
                </h3>
                <p className="text-sm text-on-surface-muted leading-relaxed whitespace-pre-wrap">
                  {exercise.details}
                </p>
              </div>
            )}

            {/* Редагована особиста нотатка (нейтральний стиль) */}
            <div className="bg-surface border border-outline rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-on-surface-subtle">
                  Особиста нотатка
                </label>
                {savingNote && (
                  <span className="text-[10px] text-on-surface-subtle">Збереження...</span>
                )}
                {!savingNote && noteSavedBadge && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-success font-medium">
                    <Check className="h-3 w-3" strokeWidth={2.25} />
                    Збережено
                  </span>
                )}
              </div>
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={handleSaveNote}
                placeholder="Ваші підказки: налаштування тренажера, хват, нюанси..."
                rows={3}
                className="w-full px-3 py-2.5 bg-surface-card border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition resize-none"
              />
              {noteDirty && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveNote}
                    disabled={savingNote}
                    className="px-3.5 py-1.5 rounded-xl bg-primary hover:opacity-90 text-xs font-semibold text-on-primary transition disabled:opacity-50"
                  >
                    Зберегти нотатку
                  </button>
                </div>
              )}
            </div>

            {onToggleSelect && (
              <button
                type="button"
                onClick={onToggleSelect}
                className={`w-full py-3.5 rounded-xl font-semibold text-sm transition inline-flex items-center justify-center gap-1.5 ${
                  isSelected
                    ? 'bg-primary text-on-primary hover:opacity-90'
                    : 'bg-surface-elevated hover:border-outline-strong text-on-surface border border-outline'
                }`}
              >
                {isSelected ? (
                  <>
                    <Check className="h-4 w-4" strokeWidth={2.25} />
                    <span>Вибрано — зняти виділення</span>
                  </>
                ) : (
                  'Виділити вправу'
                )}
              </button>
            )}

            {canSaveToMyGallery && (
              <button
                type="button"
                onClick={handleSaveForeign}
                disabled={savingCopy || alreadySaved}
                className={`w-full py-3 rounded-xl font-semibold text-sm transition inline-flex items-center justify-center gap-1.5 ${
                  alreadySaved
                    ? 'bg-success/10 text-success border border-success/30'
                    : 'bg-primary hover:opacity-90 text-on-primary'
                }`}
              >
                {savingCopy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    <span>Копіювання...</span>
                  </>
                ) : alreadySaved ? (
                  <>
                    <Check className="h-4 w-4" strokeWidth={2.25} />
                    <span>Вже збережено у вашій галереї</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" strokeWidth={1.75} />
                    <span>Зберегти собі в галерею</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="p-4 space-y-4 pb-8">
            {loadingHistory ? (
              <div className="flex justify-center py-12">
                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            ) : !historyData || historyData.history.length === 0 ? (
              <div className="bg-surface border border-outline rounded-2xl p-8 text-center space-y-3">
                <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center mx-auto">
                  <TrendingUp className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <div className="space-y-1">
                  <p className="text-sm text-on-surface font-medium">Ще немає виконаних тренувань</p>
                  <p className="text-xs text-on-surface-subtle">
                    Після завершення сесії з цією вправою тут з&apos;являться рекорди та історія
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* KPI */}
                {isDuration ? (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-surface border border-outline rounded-xl p-3 text-center">
                      <p className="font-mono text-base font-semibold text-primary tabular-nums">
                        {formatDuration(historyData.summary.max_duration_sec)}
                      </p>
                      <p className="text-[10px] text-on-surface-subtle mt-0.5">Макс. час</p>
                    </div>
                    <div className="bg-surface border border-outline rounded-xl p-3 text-center">
                      <p className="font-mono text-base font-semibold text-on-surface tabular-nums">
                        {formatDuration(historyData.summary.total_duration_sec)}
                      </p>
                      <p className="text-[10px] text-on-surface-subtle mt-0.5">Сумарний час</p>
                    </div>
                    <div className="bg-surface border border-outline rounded-xl p-3 text-center">
                      <p className="font-mono text-base font-semibold text-on-surface tabular-nums">
                        {historyData.summary.total_working_sets}
                      </p>
                      <p className="text-[10px] text-on-surface-subtle mt-0.5">Підходів</p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-surface border border-outline rounded-xl p-3 text-center">
                      <p className="font-mono text-base font-semibold text-on-surface tabular-nums">
                        {historyData.summary.max_weight > 0
                          ? `${formatNum(historyData.summary.max_weight)} кг`
                          : '—'}
                      </p>
                      <p className="text-[10px] text-on-surface-subtle mt-0.5">Макс. вага</p>
                    </div>
                    <div className="bg-surface border border-outline rounded-xl p-3 text-center">
                      <p className="font-mono text-base font-semibold text-primary tabular-nums">
                        {historyData.summary.estimated_1rm > 0
                          ? `${formatNum(historyData.summary.estimated_1rm)} кг`
                          : '—'}
                      </p>
                      <p className="text-[10px] text-on-surface-subtle mt-0.5">Розр. 1RM</p>
                    </div>
                    <div className="bg-surface border border-outline rounded-xl p-3 text-center">
                      <p className="font-mono text-base font-semibold text-on-surface tabular-nums">
                        {historyData.summary.best_set_weight > 0
                          ? `${formatNum(historyData.summary.best_set_weight)}×${historyData.summary.best_set_reps}`
                          : historyData.summary.best_set_reps > 0
                          ? `${historyData.summary.best_set_reps} повт`
                          : '—'}
                      </p>
                      <p className="text-[10px] text-on-surface-subtle mt-0.5">Найкр. підхід</p>
                    </div>
                  </div>
                )}

                {/* Стрічка історії по датах */}
                <div className="space-y-2.5">
                  {historyData.history.map((item) => {
                    let workIdx = 0;
                    return (
                      <div
                        key={item.session_id}
                        className="bg-surface border border-outline rounded-2xl p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-on-surface truncate">
                            {item.session_title}
                          </p>
                          <span className="font-mono text-[11px] text-on-surface-subtle tabular-nums flex-shrink-0">
                            {new Date(item.date + 'T00:00:00').toLocaleDateString('uk-UA')}
                          </span>
                        </div>
                        <div className="space-y-1">
                          {item.sets.map((s, idx) => {
                            const label = s.is_warmup ? 'Р' : String(++workIdx);
                            const parts: string[] = [];
                            if (s.weight != null && s.reps != null) {
                              parts.push(`${formatNum(s.weight)} кг × ${s.reps}`);
                            } else if (s.reps != null) {
                              parts.push(`${s.reps} повт`);
                            } else if (s.weight != null) {
                              parts.push(`${formatNum(s.weight)} кг`);
                            }
                            if (s.duration_sec != null && s.duration_sec > 0) {
                              parts.push(formatDuration(s.duration_sec));
                            }
                            if (s.rpe != null) {
                              parts.push(`@ ${formatNum(s.rpe)}`);
                            }
                            return (
                              <div
                                key={`${item.session_id}-${s.position}-${idx}`}
                                className="flex items-center gap-2 text-xs"
                              >
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center font-mono text-[10px] font-semibold flex-shrink-0 ${
                                    s.is_warmup
                                      ? 'bg-surface-elevated text-on-surface-muted border border-outline-strong'
                                      : 'bg-surface-elevated text-on-surface-muted'
                                  }`}
                                >
                                  {label}
                                </span>
                                <span className="font-mono text-on-surface font-medium tabular-nums">
                                  {parts.length > 0 ? parts.join(' · ') : '—'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </BottomSheet>

      {lightboxOpen && media.length > 0 && (
        <MediaLightboxModal
          isOpen={true}
          onClose={() => setLightboxOpen(false)}
          media={media}
          initialIdx={0}
          zIndex={zIndex + 50}
        />
      )}
    </>
  );
};
