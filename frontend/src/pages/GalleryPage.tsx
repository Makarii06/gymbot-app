import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Exercise, MuscleGroup, Tag, WorkoutDay, WorkoutProgram } from '../types';
import { matchesMuscleFilter } from '../utils/muscles';
import { getNextDefaultTitle } from '../utils/naming';
import { ExerciseFormModal } from '../components/modals/ExerciseFormModal';
import { ExerciseInfoModal } from '../components/modals/ExerciseInfoModal';
import { MusclePickerModal } from '../components/modals/MusclePickerModal';
import { ProgramDetailModal } from '../components/modals/ProgramDetailModal';
import { TagPickerModal } from '../components/modals/TagPickerModal';
import { WorkoutDetailModal } from '../components/modals/WorkoutDetailModal';

type SubTab = 'exercises' | 'workouts' | 'programs';

export const GalleryPage: React.FC = () => {
  const [subTab, setSubTab] = useState<SubTab>('exercises');

  const [search, setSearch] = useState('');
  const [filterTag, setFilterTag] = useState<Tag | null>(null);
  const [filterMuscle, setFilterMuscle] = useState<MuscleGroup | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isMuscleFilterOpen, setIsMuscleFilterOpen] = useState(false);

  const [isExerciseFormOpen, setIsExerciseFormOpen] = useState(false);
  const [exerciseToEdit, setExerciseToEdit] = useState<Exercise | null>(null);
  const [infoExercise, setInfoExercise] = useState<Exercise | null>(null);

  const [activeWorkoutDay, setActiveWorkoutDay] = useState<WorkoutDay | null>(null);
  const [workoutNewlyCreated, setWorkoutNewlyCreated] = useState(false);
  const [workoutDefaultTitle, setWorkoutDefaultTitle] = useState('');

  const [activeProgram, setActiveProgram] = useState<WorkoutProgram | null>(null);
  const [programNewlyCreated, setProgramNewlyCreated] = useState(false);
  const [programDefaultTitle, setProgramDefaultTitle] = useState('');
  const [programFilter, setProgramFilter] = useState<'all' | 'mine' | 'students'>('all');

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
    enabled: subTab === 'exercises',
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
      alert(`Помилка: ${e.message}`);
    } finally {
      setIsCreating(false);
    }
  };

  const tabConfig = [
    { key: 'exercises', label: '🏋️ Вправи' },
    { key: 'workouts', label: '📋 Тренування' },
    { key: 'programs', label: '📅 Програми' },
  ] as const;

  const renderExerciseCard = (ex: Exercise, canEdit: boolean) => {
    const firstImg = (ex.media || []).find((m) => m.media_type === 'image');
    return (
      <div
        key={ex.id}
        className="flex items-center p-3 bg-slate-900 border border-slate-800 rounded-2xl hover:border-slate-700 transition cursor-pointer active:bg-slate-800"
        onClick={() => {
          if (canEdit) {
            setExerciseToEdit(ex);
            setIsExerciseFormOpen(true);
          } else {
            setInfoExercise(ex);
          }
        }}
      >
        <div className="w-12 h-12 rounded-xl overflow-hidden flex-shrink-0 mr-3 bg-slate-800 flex items-center justify-center">
          {firstImg ? (
            <img src={firstImg.url} alt="" className="w-full h-full object-cover" />
          ) : (
            <span className="text-2xl">💪</span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-bold text-white truncate">{ex.name}</p>
            {ex.is_system && (
              <span className="text-[10px] px-1.5 py-0.5 bg-amber-500/15 text-amber-400 rounded-full flex-shrink-0">
                ⭐
              </span>
            )}
          </div>
          {ex.description && (
            <p className="text-xs text-gray-500 truncate mt-0.5">{ex.description}</p>
          )}
          {ex.tags && ex.tags.length > 0 && (
            <div className="flex gap-1.5 mt-1.5 flex-wrap">
              {ex.tags.slice(0, 4).map((tag) => (
                <span
                  key={tag.id}
                  className="text-[10px] px-2 py-0.5 bg-blue-500/15 text-blue-400 border border-blue-500/20 rounded-full"
                >
                  {tag.name}
                </span>
              ))}
              {ex.tags.length > 4 && (
                <span className="text-[10px] px-2 py-0.5 text-gray-500">+{ex.tags.length - 4}</span>
              )}
            </div>
          )}
        </div>
        {!canEdit && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setInfoExercise(ex);
            }}
            className="text-gray-500 hover:text-blue-400 text-xs px-2 py-1"
          >
            ℹ
          </button>
        )}
        <span className="text-gray-600 text-sm ml-1 flex-shrink-0">›</span>
      </div>
    );
  };

  return (
    <div className="bg-slate-950 text-white pb-4">
      <div className="sticky top-0 z-10 bg-slate-950 border-b border-slate-800 px-4 pt-3 pb-0">
        <div className="flex gap-1">
          {tabConfig.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => handleTabChange(key)}
              className={`flex-1 py-2.5 px-2 rounded-t-xl text-[11px] font-bold tracking-wide transition border-b-2 ${
                subTab === key
                  ? 'text-white border-blue-500 bg-slate-900'
                  : 'text-gray-500 border-transparent hover:text-gray-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pt-3 pb-0">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">🔍</span>
            <input
              type="text"
              placeholder={`Пошук ${
                subTab === 'exercises' ? 'вправ' : subTab === 'workouts' ? 'тренувань' : 'програм'
              }...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2.5 bg-slate-900 border border-slate-800 rounded-2xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-slate-700 transition"
            />
          </div>
          {subTab === 'exercises' && (
            <>
              <button
                onClick={() => setIsMuscleFilterOpen(true)}
                className={`px-3 py-2.5 rounded-2xl border text-sm transition ${
                  filterMuscle
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                    : 'bg-slate-900 border-slate-800 text-gray-500 hover:text-gray-300'
                }`}
                title="Фільтр за м'язами"
              >
                💪
              </button>
              <button
                onClick={() => setIsFilterOpen(true)}
                className={`px-3 py-2.5 rounded-2xl border text-sm transition ${
                  filterTag
                    ? 'bg-blue-500/20 border-blue-500/50 text-blue-400'
                    : 'bg-slate-900 border-slate-800 text-gray-500 hover:text-gray-300'
                }`}
                title="Фільтр за тегом"
              >
                🏷
              </button>
            </>
          )}
        </div>
        {(filterTag || filterMuscle) && (
          <div className="flex flex-wrap gap-2 mt-2">
            {filterMuscle && (
              <button
                onClick={() => setFilterMuscle(null)}
                className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 capitalize flex items-center gap-1"
              >
                ✕ 💪 {filterMuscle.name}
              </button>
            )}
            {filterTag && (
              <button
                onClick={() => setFilterTag(null)}
                className="text-xs px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 flex items-center gap-1"
              >
                ✕ 🏷 {filterTag.name}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="px-4 pt-3 space-y-2">
        {loading && (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && subTab === 'exercises' && (
          <>
            {myExercises.length === 0 && !search && !filterTag && !filterMuscle ? (
              <div className="flex flex-col items-center py-8 text-center">
                <p className="text-sm text-gray-500">Власних вправ ще немає — створіть першу кнопкою +</p>
              </div>
            ) : (
              myExercises.map((ex) => renderExerciseCard(ex, true))
            )}

            {systemExercises.length > 0 && (
              <div className="flex items-center gap-3 py-2 mt-1">
                <div className="flex-1 h-px bg-slate-800" />
                <span className="text-[11px] font-bold text-amber-400/80 uppercase tracking-widest whitespace-nowrap">
                  ⭐ Системні вправи
                </span>
                <div className="flex-1 h-px bg-slate-800" />
              </div>
            )}

            {systemExercises.map((ex) => renderExerciseCard(ex, !!me?.is_admin))}

            {(search || filterTag || filterMuscle) && myExercises.length === 0 && systemExercises.length === 0 && (
              <div className="flex flex-col items-center py-16 text-center">
                <div className="text-5xl mb-4">🔍</div>
                <p className="text-gray-400 font-semibold">Нічого не знайдено</p>
              </div>
            )}
          </>
        )}

        {!loading && subTab === 'workouts' && (
          <>
            {filteredWorkouts.length === 0 && (
              <div className="flex flex-col items-center py-16 text-center">
                <div className="text-5xl mb-4">📋</div>
                <p className="text-gray-400 font-semibold">
                  {search ? 'Нічого не знайдено' : 'Шаблонів тренувань ще немає'}
                </p>
              </div>
            )}
            {filteredWorkouts.map((day) => (
              <div
                key={day.id}
                className="flex items-center p-3 bg-slate-900 border border-slate-800 rounded-2xl hover:border-slate-700 transition cursor-pointer"
                onClick={() => {
                  setWorkoutNewlyCreated(false);
                  setWorkoutDefaultTitle('');
                  setActiveWorkoutDay(day);
                }}
              >
                <div className="w-12 h-12 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-center text-2xl flex-shrink-0 mr-3">
                  📋
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-emerald-400 truncate">{day.title}</p>
                  {day.description && (
                    <p className="text-xs text-gray-500 truncate mt-0.5">{day.description}</p>
                  )}
                  <p className="text-[10px] text-gray-600 mt-0.5">
                    {new Date(day.created_at).toLocaleDateString('uk-UA')}
                    {day.exercises ? ` · ${day.exercises.length} вправ` : ''}
                  </p>
                </div>
                <span className="text-gray-600 text-sm ml-2">›</span>
              </div>
            ))}
          </>
        )}

        {!loading && subTab === 'programs' && (
          <>
            {me?.is_trainer && programs.length > 0 && (
              <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1 mb-1">
                {(
                  [
                    { key: 'all', label: 'Усі' },
                    { key: 'mine', label: 'Мої / шаблони' },
                    { key: 'students', label: 'Учнів' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    onClick={() => setProgramFilter(item.key)}
                    className={`flex-1 py-1.5 rounded-xl text-[11px] font-semibold transition ${
                      programFilter === item.key
                        ? 'bg-purple-600/25 text-purple-200 border border-purple-500/35'
                        : 'text-gray-400 border border-transparent hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            {filteredPrograms.length === 0 && (
              <div className="flex flex-col items-center py-16 text-center">
                <div className="text-5xl mb-4">📅</div>
                <p className="text-gray-400 font-semibold">
                  {search ? 'Нічого не знайдено' : 'Програм ще немає'}
                </p>
              </div>
            )}
            {filteredPrograms.map((prog) => (
              <div
                key={prog.id}
                className="flex items-center p-3 bg-slate-900 border border-slate-800 rounded-2xl hover:border-slate-700 transition cursor-pointer"
                onClick={() => {
                  setProgramNewlyCreated(false);
                  setProgramDefaultTitle('');
                  setActiveProgram(prog);
                }}
              >
                <div className="w-12 h-12 bg-purple-500/10 border border-purple-500/20 rounded-xl flex items-center justify-center text-2xl flex-shrink-0 mr-3">
                  📅
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-purple-400 truncate">{prog.title}</p>
                    {prog.assigned_student_name && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-teal-500/15 text-teal-300 border border-teal-500/25 flex-shrink-0">
                        👤 {prog.assigned_student_name}
                      </span>
                    )}
                  </div>
                  {prog.description && (
                    <p className="text-xs text-gray-500 truncate mt-0.5">{prog.description}</p>
                  )}
                  <p className="text-[10px] text-gray-600 mt-0.5">
                    {new Date(prog.created_at).toLocaleDateString('uk-UA')}
                  </p>
                </div>
                <span className="text-gray-600 text-sm ml-2">›</span>
              </div>
            ))}
          </>
        )}
      </div>

      <button
        onClick={handleFab}
        disabled={isCreating}
        className="fixed bottom-24 right-4 z-40 w-14 h-14 rounded-full bg-blue-600 hover:bg-blue-500 active:bg-blue-700 shadow-lg shadow-blue-600/30 flex items-center justify-center text-2xl font-light transition disabled:opacity-60"
        aria-label="Додати"
      >
        {isCreating ? '…' : '+'}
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
        zIndex={120}
      />
    </div>
  );
};
