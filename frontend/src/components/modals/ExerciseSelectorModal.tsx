import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Check,
  Dumbbell,
  Loader2,
  Plus,
  Search,
  Star,
  Tag as TagIcon,
  X,
} from 'lucide-react';
import { api } from '../../api';
import { Exercise, MuscleGroup, Tag } from '../../types';
import { matchesMuscleFilter } from '../../utils/muscles';
import { toast } from '../ui/ToastProvider';
import { BottomSheet } from './BottomSheet';
import { ExerciseFormModal } from './ExerciseFormModal';
import { ExerciseInfoModal } from './ExerciseInfoModal';
import { MusclePickerModal } from './MusclePickerModal';
import { TagPickerModal } from './TagPickerModal';

interface ExerciseSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddExercises: (exerciseIds: number[]) => Promise<void>;
  singleSelect?: boolean;
  onSelectSingle?: (exerciseId: number) => Promise<void>;
  initialMuscleFilter?: MuscleGroup | null;
  title?: string;
  zIndex?: number;
}

export const ExerciseSelectorModal: React.FC<ExerciseSelectorModalProps> = ({
  isOpen,
  onClose,
  onAddExercises,
  singleSelect = false,
  onSelectSingle,
  initialMuscleFilter = null,
  title = 'Виберіть вправи',
  zIndex = 200,
}) => {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [filterTag, setFilterTag] = useState<Tag | null>(null);
  const [filterMuscle, setFilterMuscle] = useState<MuscleGroup | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [isTagFilterOpen, setIsTagFilterOpen] = useState(false);
  const [isMuscleFilterOpen, setIsMuscleFilterOpen] = useState(false);

  const { data: exercises = [], refetch } = useQuery({
    queryKey: ['exercises'],
    queryFn: () => api.getExercises(),
    enabled: isOpen,
  });

  const { data: muscleGroups = [] } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
    enabled: isOpen,
  });

  useEffect(() => {
    if (isOpen) {
      setSelectedIds([]);
      setSearch('');
      setFilterTag(null);
      setFilterMuscle(initialMuscleFilter ?? null);
    }
  }, [isOpen, initialMuscleFilter?.id]);

  const filtered = exercises.filter((ex) => {
    const matchSearch = ex.name.toLowerCase().includes(search.toLowerCase());
    const matchTag = !filterTag || (ex.tags || []).some((t) => t.id === filterTag.id);
    const matchMuscle = matchesMuscleFilter(ex, filterMuscle, muscleGroups);
    return matchSearch && matchTag && matchMuscle;
  });

  const myExercises = filtered.filter((ex) => !ex.is_system && ex.owner_id === me?.id);
  const systemExercises = filtered.filter((ex) => ex.is_system);

  const toggleSelect = async (id: number) => {
    if (singleSelect) {
      if (isAdding) return;
      setIsAdding(true);
      try {
        if (onSelectSingle) {
          await onSelectSingle(id);
        } else {
          await onAddExercises([id]);
        }
        onClose();
      } catch (e: any) {
        toast.error(`Помилка: ${e.message}`);
      } finally {
        setIsAdding(false);
      }
      return;
    }
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAdd = async () => {
    if (selectedIds.length === 0 || isAdding) return;
    setIsAdding(true);
    try {
      await onAddExercises(selectedIds);
      onClose();
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsAdding(false);
    }
  };

  const renderExerciseList = (list: Exercise[]) => {
    if (list.length === 0) return null;
    return (
      <div className="space-y-2">
        {list.map((ex) => {
          const isChecked = selectedIds.includes(ex.id);
          const firstImg = (ex.media || []).find((m) => m.media_type === 'image');

          return (
            <div
              key={ex.id}
              onClick={() => toggleSelect(ex.id)}
              className={`flex items-center p-3 rounded-xl border transition cursor-pointer ${
                isChecked
                  ? 'bg-surface-elevated border-primary/55'
                  : 'bg-surface border-outline hover:border-outline-strong'
              }`}
            >
              <div
                className="w-11 h-11 rounded-lg overflow-hidden flex-shrink-0 mr-3 border border-outline bg-surface-elevated flex items-center justify-center"
                onClick={(e) => {
                  e.stopPropagation();
                  setInfoExercise(ex);
                }}
              >
                {firstImg ? (
                  <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <Dumbbell className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-on-surface truncate">{ex.name}</p>
                  {ex.is_system && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full text-on-surface-muted bg-surface-elevated border border-outline whitespace-nowrap">
                      <Star className="h-2.5 w-2.5" strokeWidth={1.5} />
                      Системна
                    </span>
                  )}
                </div>
                {ex.description && (
                  <p className="text-xs text-on-surface-subtle truncate mt-0.5">{ex.description}</p>
                )}
                {ex.tags && ex.tags.length > 0 && (
                  <div className="flex gap-1 mt-1 flex-wrap">
                    {ex.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag.id}
                        className="text-[10px] px-1.5 py-0.5 bg-surface-elevated text-on-surface-muted border border-outline rounded-full"
                      >
                        {tag.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                {singleSelect ? (
                  <ArrowLeftRight className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
                ) : (
                  <div
                    className={`w-6 h-6 rounded-md border flex items-center justify-center transition flex-shrink-0 ${
                      isChecked
                        ? 'bg-primary border-primary text-on-primary'
                        : 'border-outline-strong bg-surface-card'
                    }`}
                  >
                    {isChecked && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const handleRequestClose = () => {
    if (isMuscleFilterOpen || isTagFilterOpen || !!infoExercise || isFormOpen) return;
    onClose();
  };

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={handleRequestClose}
        onRequestClose={handleRequestClose}
        title={title}
        fullHeight
        hideCloseButton
        zIndex={zIndex}
        headerCenter={
          <button
            type="button"
            onClick={() => setIsFormOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-primary hover:opacity-90 text-xs font-semibold text-on-primary transition inline-flex items-center gap-1"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Нова</span>
          </button>
        }
        footer={
          !singleSelect && selectedIds.length > 0 ? (
            <button
              type="button"
              onClick={handleAdd}
              disabled={isAdding}
              className="w-full py-3.5 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary disabled:bg-surface-elevated disabled:text-on-surface-dim transition inline-flex items-center justify-center gap-1.5"
            >
              {isAdding ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  <span>Додавання...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" strokeWidth={2.25} />
                  <span>
                    Додати виділені (
                    <span className="font-mono tabular-nums">{selectedIds.length}</span>)
                  </span>
                </>
              )}
            </button>
          ) : undefined
        }
      >
        <div className="p-4 space-y-3 pb-10">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search
                className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-subtle pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                placeholder="Пошук вправи..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full h-10 pl-9 pr-9 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 h-5 w-5 rounded-full bg-surface-elevated border border-outline text-on-surface-muted hover:text-primary flex items-center justify-center"
                  aria-label="Очистити пошук"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsMuscleFilterOpen(true)}
              className={`h-10 w-10 rounded-xl border flex items-center justify-center transition flex-shrink-0 ${
                filterMuscle
                  ? 'bg-primary border-primary text-on-primary'
                  : 'bg-surface border-outline text-on-surface-muted hover:border-outline-strong hover:text-on-surface'
              }`}
              title="Фільтр за м'язами"
              aria-label="Фільтр за м'язами"
            >
              <Dumbbell className="h-4 w-4" strokeWidth={filterMuscle ? 1.75 : 1.5} />
            </button>
            <button
              type="button"
              onClick={() => setIsTagFilterOpen(true)}
              className={`h-10 w-10 rounded-xl border flex items-center justify-center transition flex-shrink-0 ${
                filterTag
                  ? 'bg-primary border-primary text-on-primary'
                  : 'bg-surface border-outline text-on-surface-muted hover:border-outline-strong hover:text-on-surface'
              }`}
              title="Фільтр за тегом"
              aria-label="Фільтр за тегом"
            >
              <TagIcon className="h-4 w-4" strokeWidth={filterTag ? 1.75 : 1.5} />
            </button>
          </div>

          {(filterTag || filterMuscle) && (
            <div className="flex flex-wrap gap-2">
              {filterMuscle && (
                <button
                  type="button"
                  onClick={() => setFilterMuscle(null)}
                  className="text-xs px-2.5 py-1 rounded-full bg-surface-elevated text-on-surface border border-outline-strong flex items-center gap-1.5 hover:border-primary/50 transition"
                >
                  <Dumbbell className="h-3 w-3 text-on-surface-muted" strokeWidth={1.5} />
                  <span>{filterMuscle.name}</span>
                  <X className="h-3 w-3 text-on-surface-muted" strokeWidth={1.75} />
                </button>
              )}
              {filterTag && (
                <button
                  type="button"
                  onClick={() => setFilterTag(null)}
                  className="text-xs px-2.5 py-1 rounded-full bg-surface-elevated text-on-surface border border-outline-strong flex items-center gap-1.5 hover:border-primary/50 transition"
                >
                  <TagIcon className="h-3 w-3 text-on-surface-muted" strokeWidth={1.5} />
                  <span>{filterTag.name}</span>
                  <X className="h-3 w-3 text-on-surface-muted" strokeWidth={1.75} />
                </button>
              )}
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center py-14 text-center space-y-3">
              <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                <Dumbbell className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
              </div>
              <p className="text-on-surface-muted font-medium text-sm">
                {search || filterTag || filterMuscle ? 'Нічого не знайдено' : 'Вправ ще немає'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {myExercises.length > 0 && renderExerciseList(myExercises)}

              {systemExercises.length > 0 && (
                <>
                  <div className="flex items-center justify-center gap-3 py-2">
                    <div className="h-px bg-outline flex-1" />
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-on-surface-subtle whitespace-nowrap">
                      <Star className="h-3 w-3" strokeWidth={1.5} />
                      Системні вправи
                    </span>
                    <div className="h-px bg-outline flex-1" />
                  </div>
                  {renderExerciseList(systemExercises)}
                </>
              )}
            </div>
          )}
        </div>
      </BottomSheet>

      <MusclePickerModal
        isOpen={isMuscleFilterOpen}
        onClose={() => setIsMuscleFilterOpen(false)}
        onPick={(group) => setFilterMuscle(group)}
        zIndex={zIndex + 10}
      />

      <TagPickerModal
        isOpen={isTagFilterOpen}
        onClose={() => setIsTagFilterOpen(false)}
        selectedTagIds={filterTag ? [filterTag.id] : []}
        onConfirm={(tags) => setFilterTag(tags[0] || null)}
        zIndex={zIndex + 10}
      />

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        myUserId={me?.id}
        zIndex={zIndex + 20}
        onToggleSelect={infoExercise ? () => toggleSelect(infoExercise.id) : undefined}
        isSelected={infoExercise ? selectedIds.includes(infoExercise.id) : false}
      />

      <ExerciseFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        exerciseToEdit={null}
        onSave={(created) => {
          refetch();
          if (created) {
            if (singleSelect) {
              setIsFormOpen(false);
              void toggleSelect(created.id);
              return;
            }
            setSelectedIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
          }
          setIsFormOpen(false);
        }}
        zIndex={zIndex + 50}
      />
    </>
  );
};
