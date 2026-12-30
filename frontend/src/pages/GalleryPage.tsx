import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  ChevronRight,
  ClipboardList,
  Dumbbell,
  Loader2,
  Plus,
  Search,
  Star,
  Tag as TagIcon,
  User,
  X,
} from 'lucide-react';
import { api } from '../api';
import { Exercise, MuscleGroup, Tag, WorkoutDay, WorkoutProgram } from '../types';
import { matchesMuscleFilter } from '../utils/muscles';
import { getNextDefaultTitle } from '../utils/naming';
import { computeWorkoutMuscleLoad, estimateWorkoutMinutes } from '../utils/workoutLoad';
import { BodyMapSvg } from '../components/muscles/BodyMapSvg';
import { toast } from '../components/ui/ToastProvider';
import { ExerciseFormModal } from '../components/modals/ExerciseFormModal';
import { ExerciseInfoModal } from '../components/modals/ExerciseInfoModal';
import { MusclePickerModal } from '../components/modals/MusclePickerModal';
import { ProgramDetailModal } from '../components/modals/ProgramDetailModal';
import { TagPickerModal } from '../components/modals/TagPickerModal';
import { WorkoutDetailModal } from '../components/modals/WorkoutDetailModal';
import { SessionDetailModal } from '../components/sessions/SessionDetailModal';

type SubTab = 'exercises' | 'workouts' | 'programs';

export const GalleryPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState<SubTab>('exercises');

  const [search, setSearch] = useState('');
  const [filterTag, setFilterTag] = useState<Tag | null>(null);
  const [filterMuscle, setFilterMuscle] = useState<MuscleGroup | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isMuscleFilterOpen, setIsMuscleFilterOpen] = useState(false);

  const [isExerciseFormOpen, setIsExerciseFormOpen] = useState(false);
  const [exerciseToEdit, setExerciseToEdit] = useState<Exercise | null>(null);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);
  const [infoCanEdit, setInfoCanEdit] = useState(false);

  const [activeWorkoutDay, setActiveWorkoutDay] = useState<WorkoutDay | null>(null);
  const [workoutNewlyCreated, setWorkoutNewlyCreated] = useState(false);
  const [workoutDefaultTitle, setWorkoutDefaultTitle] = useState('');

  const [activeProgram, setActiveProgram] = useState<WorkoutProgram | null>(null);
  const [programNewlyCreated, setProgramNewlyCreated] = useState(false);
  const [programDefaultTitle, setProgramDefaultTitle] = useState('');
  const [programFilter, setProgramFilter] = useState<'all' | 'mine' | 'students'>('all');

  const [scheduledSessionId, setScheduledSessionId] = useState<number | null>(null);

  const [isCreating, setIsCreating] = useState(false);

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe });

  const {
    data: exercises = [],
    isLoading: loadingExercises,
    refetch: refetchExercises,
  } = useQuery({
    queryKey: ['exercises'],
    queryFn: () => api.getExercises(),
    enabled: subTab === 'exercises',
  });

  const { data: muscleGroups = [] } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
  });

  const {
    data: workoutDays = [],
    isLoading: loadingWorkouts,
    refetch: refetchWorkouts,
  } = useQuery({
    queryKey: ['workout-days'],
    queryFn: () => api.getWorkoutDays(false),
    enabled: subTab === 'workouts',
  });

  const {
    data: programs = [],
    isLoading: loadingPrograms,
    refetch: refetchPrograms,
  } = useQuery({
    queryKey: ['programs'],
    queryFn: api.getPrograms,
    enabled: subTab === 'programs',
  });

  const loading =
    (subTab === 'exercises' && loadingExercises) ||
    (subTab === 'workouts' && loadingWorkouts) ||
    (subTab === 'programs' && loadingPrograms);

  const handleTabChange = (next: SubTab) => {
    setSubTab(next);
    setSearch('');
    setFilterTag(null);
    setFilterMuscle(null);
  };

  const filteredExercises = exercises.filter((ex) => {
    const matchSearch = ex.name.toLowerCase().includes(search.toLowerCase());
    const matchTag = !filterTag || (ex.tags || []).some((t) => t.id === filterTag.id);
    const matchMuscle = matchesMuscleFilter(ex, filterMuscle, muscleGroups);
    return matchSearch && matchTag && matchMuscle;
  });

  const myExercises = filteredExercises.filter((ex) => !ex.is_system && ex.owner_id === me?.id);
  const systemExercises = filteredExercises.filter((ex) => ex.is_system);

  const filteredWorkouts = workoutDays.filter((d) =>
    d.title.toLowerCase().includes(search.toLowerCase())
  );

  const filteredPrograms = programs.filter((p) => {
    const matchSearch = p.title.toLowerCase().includes(search.toLowerCase());
    if (!matchSearch) return false;
    if (programFilter === 'mine') return p.assigned_student_id == null;
    if (programFilter === 'students') return p.assigned_student_id != null;
    return true;
  });

  const handleFab = async () => {
    if (isCreating) return;
    if (subTab === 'exercises') {
      setExerciseToEdit(null);
      setIsExerciseFormOpen(true);
      return;
    }

    setIsCreating(true);
    try {
      if (subTab === 'workouts') {
        const defaultTitle = getNextDefaultTitle(
          workoutDays.map((d) => d.title),
          'Тренування'
        );
        const created = await api.createWorkoutDay({ title: defaultTitle });
        setWorkoutDefaultTitle(defaultTitle);
        setWorkoutNewlyCreated(true);
        setActiveWorkoutDay(created);
        refetchWorkouts();
      } else {
        const defaultTitle = getNextDefaultTitle(
          programs.map((p) => p.title),
          'Програма'
        );
        const created = await api.createProgram({ title: defaultTitle });
        setProgramDefaultTitle(defaultTitle);
        setProgramNewlyCreated(true);
        setActiveProgram(created);
        refetchPrograms();
      }
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsCreating(false);
    }
  };

  const tabConfig = [
    { key: 'exercises', label: 'Вправи', Icon: Dumbbell },
    { key: 'workouts', label: 'Тренування', Icon: ClipboardList },
    { key: 'programs', label: 'Програми', Icon: Calendar },
  ] as const;

  const renderExerciseCard = (ex: Exercise, canEdit: boolean) => {
    const firstImg = (ex.media || []).find((m) => m.media_type === 'image');
    return (
      <div
        key={ex.id}
        className="flex items-center p-3 bg-surface-card border border-outline rounded-xl hover:border-outline-strong transition cursor-pointer active:bg-surface-elevated/60"
        onClick={() => {
          setInfoCanEdit(canEdit);
          setInfoExercise(ex);
        }}
      >
        <div className="w-11 h-11 rounded-lg overflow-hidden flex-shrink-0 mr-3 border border-outline bg-surface-elevated flex items-center justify-center">
          {firstImg ? (
            <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
          ) : (
            <Dumbbell className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-semibold text-on-surface truncate">{ex.name}</p>
            {ex.is_system && (
              <Star
                className="h-3.5 w-3.5 text-on-surface-muted flex-shrink-0"
                strokeWidth={1.5}
                aria-label="Системна вправа"
              />
            )}
          </div>
          {ex.description && (
            <p className="text-xs text-on-surface-subtle truncate mt-0.5">{ex.description}</p>
          )}
          {ex.tags && ex.tags.length > 0 && (
            <div className="flex gap-1.5 mt-1.5 flex-wrap">
              {ex.tags.slice(0, 4).map((tag) => (
                <span
                  key={tag.id}
                  className="text-[11px] px-2 py-0.5 bg-surface-elevated text-on-surface-muted border border-outline rounded-full"
                >
                  {tag.name}
                </span>
              ))}
              {ex.tags.length > 4 && (
                <span className="text-[11px] px-1.5 py-0.5 font-mono text-on-surface-subtle tabular-nums">
                  +{ex.tags.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
        <ChevronRight className="h-4 w-4 text-on-surface-dim ml-1.5 flex-shrink-0" strokeWidth={1.5} />
      </div>
    );
  };

  return (
    <div className="bg-surface text-on-surface pb-4">
      <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-md border-b border-outline px-4 py-3">
        <div className="grid grid-cols-3 gap-1 bg-surface-card border border-outline p-1 rounded-xl">
          {tabConfig.map(({ key, label, Icon }) => {
            const isActive = subTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleTabChange(key)}
                className={`py-2 px-2 rounded-lg text-label-sm transition inline-flex items-center justify-center gap-1.5 ${
                  isActive
                    ? 'bg-primary text-on-primary font-semibold'
                    : 'text-on-surface-subtle hover:text-on-surface'
                }`}
              >
                <Icon className="h-3.5 w-3.5 flex-shrink-0" strokeWidth={isActive ? 1.75 : 1.5} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-4 pt-3 pb-0">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-subtle pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              type="text"
              placeholder={`Пошук ${
                subTab === 'exercises' ? 'вправ' : subTab === 'workouts' ? 'тренувань' : 'програм'
              }...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-10 pl-9 pr-9 bg-surface-card border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 h-5 w-5 rounded-full bg-surface-elevated border border-outline text-on-surface-muted hover:text-primary flex items-center justify-center transition"
                aria-label="Очистити пошук"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>
          {subTab === 'exercises' && (
            <>
              <button
                type="button"
                onClick={() => setIsMuscleFilterOpen(true)}
                className={`h-10 w-10 rounded-xl border flex items-center justify-center transition flex-shrink-0 ${
                  filterMuscle
                    ? 'bg-primary border-primary text-on-primary'
                    : 'bg-surface-card border-outline text-on-surface-muted hover:border-outline-strong hover:text-on-surface'
                }`}
                title="Фільтр за м'язами"
                aria-label="Фільтр за м'язами"
              >
                <Dumbbell className="h-4 w-4" strokeWidth={filterMuscle ? 1.75 : 1.5} />
              </button>
              <button
                type="button"
                onClick={() => setIsFilterOpen(true)}
                className={`h-10 w-10 rounded-xl border flex items-center justify-center transition flex-shrink-0 ${
                  filterTag
                    ? 'bg-primary border-primary text-on-primary'
                    : 'bg-surface-card border-outline text-on-surface-muted hover:border-outline-strong hover:text-on-surface'
                }`}
                title="Фільтр за тегом"
                aria-label="Фільтр за тегом"
              >
                <TagIcon className="h-4 w-4" strokeWidth={filterTag ? 1.75 : 1.5} />
              </button>
            </>
          )}
        </div>
        {(filterTag || filterMuscle) && (
          <div className="flex flex-wrap gap-2 mt-2">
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
      </div>

      <div className="px-4 pt-3 space-y-2.5">
        {loading && (
          <div className="flex justify-center py-10">
            <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && subTab === 'exercises' && (
          <>
            {myExercises.length === 0 && !search && !filterTag && !filterMuscle ? (
              <div className="flex flex-col items-center py-8 text-center">
                <p className="text-sm text-on-surface-subtle">
                  Власних вправ ще немає — створіть першу кнопкою +
                </p>
              </div>
            ) : (
              myExercises.map((ex) => renderExerciseCard(ex, true))
            )}

            {systemExercises.length > 0 && (
              <div className="flex items-center gap-3 py-2 mt-1">
                <div className="flex-1 h-px bg-outline" />
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-on-surface-subtle whitespace-nowrap">
                  <Star className="h-3 w-3" strokeWidth={1.5} />
                  Системні вправи
                </span>
                <div className="flex-1 h-px bg-outline" />
              </div>
            )}

            {systemExercises.map((ex) => renderExerciseCard(ex, !!me?.is_admin))}

            {(search || filterTag || filterMuscle) && myExercises.length === 0 && systemExercises.length === 0 && (
              <div className="flex flex-col items-center py-16 text-center space-y-3">
                <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                  <Search className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <p className="text-on-surface-muted font-medium text-sm">Нічого не знайдено</p>
              </div>
            )}
          </>
        )}

        {!loading && subTab === 'workouts' && (
          <>
            {filteredWorkouts.length === 0 && (
              <div className="flex flex-col items-center py-16 text-center space-y-3">
                <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                  <ClipboardList className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <p className="text-on-surface-muted font-medium text-sm">
                  {search ? 'Нічого не знайдено' : 'Шаблонів тренувань ще немає'}
                </p>
              </div>
            )}
            {filteredWorkouts.map((day) => {
              const exList = day.exercises || [];
              const summary = computeWorkoutMuscleLoad(exList, muscleGroups, {
                mode: 'weighted',
                setsScope: 'planned',
              });
              const estMin = estimateWorkoutMinutes(exList, 90);
              const hasHighlights = Object.keys(summary.highlights).length > 0;
              return (
                <div
                  key={day.id}
                  className="w-full rounded-2xl border border-outline bg-surface-card hover:border-outline-strong p-4 space-y-2.5 cursor-pointer transition active:scale-[0.99]"
                  onClick={() => {
                    setWorkoutNewlyCreated(false);
                    setWorkoutDefaultTitle('');
                    setActiveWorkoutDay(day);
                  }}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0 space-y-2">
                      <div>
                        <p className="text-base font-semibold text-on-surface leading-snug break-words">
                          {day.title}
                        </p>
                        {day.description && (
                          <p className="text-xs text-on-surface-muted line-clamp-2 mt-0.5 leading-relaxed">
                            {day.description}
                          </p>
                        )}
                      </div>

                      <p className="text-xs text-on-surface-muted font-mono tabular-nums">
                        {exList.length} вправ
                        {summary.totalWorkingSets > 0 ? ` · ${summary.totalWorkingSets} роб. підх.` : ''}
                        {estMin > 0 ? ` · ~${estMin} хв` : ''}
                      </p>

                      {summary.topMuscleNames.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {summary.topMuscleNames.map((name) => (
                            <span
                              key={name}
                              className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline"
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                      )}

                      {exList.length > 0 && (
                        <div className="space-y-0.5 pt-0.5">
                          {exList.slice(0, 4).map((we, idx) => (
                            <p key={we.id} className="text-xs text-on-surface-muted truncate">
                              <span className="text-on-surface-dim font-mono tabular-nums mr-1.5">
                                {idx + 1}.
                              </span>
                              {we.exercise?.name || '—'}
                            </p>
                          ))}
                          {exList.length > 4 && (
                            <p className="text-[11px] text-on-surface-subtle font-mono tabular-nums pl-4">
                              + ще {exList.length - 4}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {hasHighlights && (
                      <div className="w-20 flex-shrink-0 rounded-xl bg-surface border border-outline p-1">
                        <BodyMapSvg
                          highlights={summary.highlights}
                          accentColor="#FAFAFA"
                          views="both"
                          className="w-full h-auto"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}

        {!loading && subTab === 'programs' && (
          <>
            {me?.is_trainer && programs.length > 0 && (
              <div className="flex bg-surface-card border border-outline p-1 rounded-xl gap-1 mb-1">
                {(
                  [
                    { key: 'all', label: 'Усі' },
                    { key: 'mine', label: 'Мої / шаблони' },
                    { key: 'students', label: 'Учнів' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setProgramFilter(item.key)}
                    className={`flex-1 py-1.5 rounded-lg text-label-xs transition ${
                      programFilter === item.key
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'text-on-surface-subtle hover:text-on-surface'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            {filteredPrograms.length === 0 && (
              <div className="flex flex-col items-center py-16 text-center space-y-3">
                <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                  <Calendar className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <p className="text-on-surface-muted font-medium text-sm">
                  {search ? 'Нічого не знайдено' : 'Програм ще немає'}
                </p>
              </div>
            )}
            {filteredPrograms.map((prog) => {
              const highlights = prog.muscle_highlights || {};
              const hasHighlights = Object.keys(highlights).length > 0;
              const dayTitles = prog.day_titles || [];
              const topMuscles = prog.top_muscles || [];
              return (
                <div
                  key={prog.id}
                  className="w-full rounded-2xl border border-outline bg-surface-card hover:border-outline-strong p-4 space-y-2.5 cursor-pointer transition active:scale-[0.99]"
                  onClick={() => {
                    setProgramNewlyCreated(false);
                    setProgramDefaultTitle('');
                    setActiveProgram(prog);
                  }}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0 space-y-2">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-base font-semibold text-on-surface leading-snug break-words">
                            {prog.title}
                          </p>
                          {prog.assigned_student_name && (
                            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface border border-outline-strong flex-shrink-0 font-medium">
                              <User className="h-3 w-3 text-on-surface-muted" strokeWidth={1.5} />
                              {prog.assigned_student_name}
                            </span>
                          )}
                        </div>
                        {prog.description && (
                          <p className="text-xs text-on-surface-muted line-clamp-2 mt-0.5 leading-relaxed">
                            {prog.description}
                          </p>
                        )}
                      </div>

                      <p className="text-xs text-on-surface-muted font-mono tabular-nums">
                        {prog.days_count ?? dayTitles.length} дн.
                        {(prog.exercise_count ?? 0) > 0 ? ` · ${prog.exercise_count} вправ` : ''}
                        {(prog.working_sets_count ?? 0) > 0 ? ` · ${prog.working_sets_count} підх.` : ''}
                      </p>

                      {topMuscles.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {topMuscles.map((name) => (
                            <span
                              key={name}
                              className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline"
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                      )}

                      {dayTitles.length > 0 && (
                        <div className="space-y-0.5 pt-0.5">
                          {dayTitles.slice(0, 4).map((title, idx) => (
                            <p key={`${title}-${idx}`} className="text-xs text-on-surface-muted truncate">
                              <span className="text-on-surface-dim font-mono tabular-nums mr-1.5">
                                {idx + 1}.
                              </span>
                              {title}
                            </p>
                          ))}
                          {dayTitles.length > 4 && (
                            <p className="text-[11px] text-on-surface-subtle font-mono tabular-nums pl-4">
                              + ще {dayTitles.length - 4}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {hasHighlights && (
                      <div className="w-20 flex-shrink-0 rounded-xl bg-surface border border-outline p-1">
                        <BodyMapSvg
                          highlights={highlights}
                          accentColor="#FAFAFA"
                          views="both"
                          className="w-full h-auto"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      <button
        type="button"
        onClick={handleFab}
        disabled={isCreating}
        className="fixed bottom-24 right-4 z-40 h-13 w-13 rounded-full bg-primary text-on-primary shadow-xl hover:opacity-90 active:scale-95 flex items-center justify-center transition disabled:opacity-60"
        aria-label="Додати"
      >
        {isCreating ? (
          <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.75} />
        ) : (
          <Plus className="h-6 w-6" strokeWidth={1.75} />
        )}
      </button>

      <ExerciseFormModal
        isOpen={isExerciseFormOpen}
        onClose={() => setIsExerciseFormOpen(false)}
        exerciseToEdit={exerciseToEdit}
        onSave={() => {
          refetchExercises();
          setIsExerciseFormOpen(false);
        }}
        onDelete={() => {
          refetchExercises();
          setIsExerciseFormOpen(false);
        }}
      />

      <ExerciseInfoModal
        isOpen={!!infoExercise}
        onClose={() => setInfoExercise(null)}
        exercise={infoExercise}
        myUserId={me?.id}
        zIndex={250}
        onEdit={
          infoExercise && infoCanEdit
            ? () => {
                const target = infoExercise;
                setInfoExercise(null);
                setExerciseToEdit(target);
                setIsExerciseFormOpen(true);
              }
            : undefined
        }
      />

      <MusclePickerModal
        isOpen={isMuscleFilterOpen}
        onClose={() => setIsMuscleFilterOpen(false)}
        onPick={(group) => setFilterMuscle(group)}
        zIndex={200}
      />

      <TagPickerModal
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        selectedTagIds={filterTag ? [filterTag.id] : []}
        onConfirm={(tags) => setFilterTag(tags[0] || null)}
        zIndex={200}
      />

      <WorkoutDetailModal
        isOpen={!!activeWorkoutDay}
        onClose={() => {
          setActiveWorkoutDay(null);
          setWorkoutNewlyCreated(false);
          setWorkoutDefaultTitle('');
        }}
        workoutDay={activeWorkoutDay}
        isNewlyCreated={workoutNewlyCreated}
        initialDefaultTitle={workoutDefaultTitle}
        onUpdate={() => refetchWorkouts()}
        onDeleted={() => refetchWorkouts()}
        onScheduled={(sessionId) => setScheduledSessionId(sessionId)}
        zIndex={150}
      />

      <ProgramDetailModal
        isOpen={!!activeProgram}
        onClose={() => {
          setActiveProgram(null);
          setProgramNewlyCreated(false);
          setProgramDefaultTitle('');
        }}
        program={activeProgram}
        isNewlyCreated={programNewlyCreated}
        initialDefaultTitle={programDefaultTitle}
        onUpdate={() => refetchPrograms()}
        onScheduled={(sessionId) => setScheduledSessionId(sessionId)}
        zIndex={120}
      />

      <SessionDetailModal
        isOpen={!!scheduledSessionId}
        onClose={() => setScheduledSessionId(null)}
        sessionId={scheduledSessionId}
        onSwitchSession={(nextId) => setScheduledSessionId(nextId)}
        onUpdate={() => {
          queryClient.invalidateQueries({ queryKey: ['sessions'] });
        }}
        zIndex={300}
      />
    </div>
  );
};
