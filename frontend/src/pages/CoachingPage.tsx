import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { PopupModal } from '../components/modals/PopupModal';
import { ProgramDetailModal } from '../components/modals/ProgramDetailModal';
import { BodyMapSvg } from '../components/muscles/BodyMapSvg';
import { SessionDetailModal } from '../components/sessions/SessionDetailModal';
import { confirmAction, toast } from '../components/ui/ToastProvider';
import { TrainerRelationship, WorkoutProgram } from '../types';
import { formatNum } from '../utils/format';
import { getNextDefaultTitle } from '../utils/naming';
import { StatisticsPage } from './StatisticsPage';
import { TrainingPage } from './TrainingPage';

export const CoachingPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'trainers' | 'students' | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<TrainerRelationship | null>(null);
  const [studentView, setStudentView] = useState<'training' | 'stats' | 'profile'>('training');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [regeneratingInvite, setRegeneratingInvite] = useState(false);

  // Пряме відкриття live/unreviewed сесії
  const [directSessionId, setDirectSessionId] = useState<number | null>(null);
  // Швидкий перемикач учнів
  const [isStudentSwitcherOpen, setIsStudentSwitcherOpen] = useState(false);

  // Приватна нотатка тренера про учня
  const [noteDraft, setNoteDraft] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteSavedBadge, setNoteSavedBadge] = useState(false);

  // Програми учня
  const [activeProgram, setActiveProgram] = useState<WorkoutProgram | null>(null);
  const [programNewlyCreated, setProgramNewlyCreated] = useState(false);
  const [programDefaultTitle, setProgramDefaultTitle] = useState('');
  const [isClonePickerOpen, setIsClonePickerOpen] = useState(false);
  const [cloningProgramId, setCloningProgramId] = useState<number | null>(null);

  const { data: user, isLoading: loadingMe } = useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
  });

  const { data: trainers = [], isLoading: loadingTrainers } = useQuery({
    queryKey: ['my-trainers'],
    queryFn: api.getMyTrainers,
  });

  const { data: students = [], isLoading: loadingStudents } = useQuery({
    queryKey: ['my-students'],
    queryFn: api.getMyStudents,
    enabled: !!user?.is_trainer,
  });

  const { data: liveSessions = [] } = useQuery({
    queryKey: ['coaching', 'live-sessions'],
    queryFn: api.getLiveSessions,
    enabled: !!user?.is_trainer,
    refetchInterval: user?.is_trainer ? 15000 : false,
  });

  const { data: unreviewedSessions = [] } = useQuery({
    queryKey: ['coaching', 'unreviewed-sessions'],
    queryFn: api.getUnreviewedSessions,
    enabled: !!user?.is_trainer,
    refetchInterval: user?.is_trainer ? 30000 : false,
  });

  const { data: allPrograms = [] } = useQuery({
    queryKey: ['programs'],
    queryFn: api.getPrograms,
    enabled: !!user?.is_trainer && (!!selectedStudent || isClonePickerOpen),
  });

  const { data: inviteData } = useQuery({
    queryKey: ['invite-link'],
    queryFn: () => api.getInviteLink(false),
    enabled: !!user?.is_trainer,
  });

  useEffect(() => {
    if (selectedStudent) {
      const fresh = students.find((s) => s.student_id === selectedStudent.student_id);
      const nextNote = (fresh ?? selectedStudent).trainer_note || '';
      setNoteDraft(nextNote);
      setSavedNote(nextNote);
      setNoteSavedBadge(false);
    }
  }, [selectedStudent?.student_id]);

  const resolvedTab: 'trainers' | 'students' =
    activeTab ?? (user?.is_trainer ? 'students' : 'trainers');

  const invalidateCoaching = () => {
    queryClient.invalidateQueries({ queryKey: ['my-students'] });
    queryClient.invalidateQueries({ queryKey: ['coaching'] });
    queryClient.invalidateQueries({ queryKey: ['sessions'] });
  };

  const handleBecomeTrainer = async () => {
    try {
      await api.becomeTrainer();
      queryClient.invalidateQueries({ queryKey: ['me'] });
      queryClient.invalidateQueries({ queryKey: ['my-students'] });
      queryClient.invalidateQueries({ queryKey: ['invite-link'] });
      setActiveTab('students');
    } catch {
      toast.error('Помилка при спробі стати тренером.');
    }
  };

  const showToast = (msg: string) => {
    setCopiedMsg(msg);
    setTimeout(() => setCopiedMsg(null), 2000);
  };

  const handleCopyLink = () => {
    if (!inviteData?.url) return;
    navigator.clipboard.writeText(inviteData.url);
    showToast('✓ Посилання скопійовано!');
  };

  const handleRegenerateInvite = async () => {
    if (regeneratingInvite) return;
    setRegeneratingInvite(true);
    try {
      const newLink = await api.getInviteLink(true);
      queryClient.setQueryData(['invite-link'], newLink);
      if (newLink?.url) {
        navigator.clipboard.writeText(newLink.url).catch(() => {});
      }
      showToast('✓ Нове посилання скопійовано!');
    } catch {
      toast.error('Помилка генерації нового посилання.');
    } finally {
      setRegeneratingInvite(false);
    }
  };

  const handleRemoveTrainer = async (trainerId: number) => {
    const ok = await confirmAction({
      title: 'Відписатись від тренера?',
      message: 'Тренер більше не бачитиме ваші тренування.',
      confirmLabel: 'Відписатись',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.removeTrainer(trainerId);
      queryClient.invalidateQueries({ queryKey: ['my-trainers'] });
      toast.info('Відписано від тренера');
    } catch {
      toast.error('Помилка видалення.');
    }
  };

  const handleRemoveStudent = async (studentId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await confirmAction({
      title: 'Видалити учня?',
      message: 'Учня буде видалено зі списку активних.',
      confirmLabel: 'Видалити',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.removeStudent(studentId);
      queryClient.invalidateQueries({ queryKey: ['my-students'] });
      toast.info('Учня видалено');
    } catch {
      toast.error('Помилка видалення.');
    }
  };

  const handleSaveTrainerNote = async () => {
    if (!selectedStudent || savingNote) return;
    if (noteDraft.trim() === savedNote.trim()) return;
    setSavingNote(true);
    setNoteSavedBadge(false);
    try {
      const res = await api.updateTrainerStudentNote(selectedStudent.student_id, noteDraft);
      const cleaned = res.note || '';
      setSavedNote(cleaned);
      setNoteDraft(cleaned);
      setNoteSavedBadge(true);
      queryClient.invalidateQueries({ queryKey: ['my-students'] });
      setTimeout(() => setNoteSavedBadge(false), 2000);
    } catch (e: any) {
      toast.error(`Помилка збереження нотатки: ${e.message}`);
    } finally {
      setSavingNote(false);
    }
  };

  const handleCreateStudentProgram = async () => {
    if (!selectedStudent) return;
    try {
      const defaultTitle = getNextDefaultTitle(
        allPrograms.map((p) => p.title),
        `Програма ${selectedStudent.user_info.full_name || ''}`.trim() || 'Програма'
      );
      const created = await api.createProgram({
        title: defaultTitle,
        assigned_student_id: selectedStudent.student_id,
      });
      queryClient.invalidateQueries({ queryKey: ['programs'] });
      setProgramDefaultTitle(defaultTitle);
      setProgramNewlyCreated(true);
      setActiveProgram(created);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    }
  };

  const handleCloneProgramForStudent = async (source: WorkoutProgram) => {
    if (!selectedStudent || cloningProgramId) return;
    setCloningProgramId(source.id);
    try {
      const studentShort = (selectedStudent.user_info.full_name || '').split(' ')[0];
      const cloned = await api.cloneProgram(source.id, {
        title: studentShort ? `${source.title} (${studentShort})` : `${source.title} (копія)`,
        assigned_student_id: selectedStudent.student_id,
      });
      queryClient.invalidateQueries({ queryKey: ['programs'] });
      setIsClonePickerOpen(false);
      setProgramNewlyCreated(false);
      setProgramDefaultTitle('');
      setActiveProgram(cloned);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setCloningProgramId(null);
    }
  };

  const sortedStudents = useMemo(() => {
    let filtered = [...students];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter((st) =>
        (st.user_info.full_name || '').toLowerCase().includes(q)
      );
    }
    return filtered.sort((a, b) => {
      if (a.has_active_session && !b.has_active_session) return -1;
      if (!a.has_active_session && b.has_active_session) return 1;
      const aUnrev = a.unreviewed_count || 0;
      const bUnrev = b.unreviewed_count || 0;
      if (aUnrev !== bUnrev) return bUnrev - aUnrev;
      return 0;
    });
  }, [students, searchQuery]);

  const studentPrograms = useMemo(() => {
    if (!selectedStudent) return [];
    return allPrograms.filter((p) => p.assigned_student_id === selectedStudent.student_id);
  }, [allPrograms, selectedStudent]);

  const clonablePrograms = useMemo(() => {
    if (!selectedStudent) return allPrograms;
    return allPrograms.filter((p) => p.assigned_student_id !== selectedStudent.student_id);
  }, [allPrograms, selectedStudent]);

  if (loadingMe || loadingTrainers || (user?.is_trainer && loadingStudents)) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-8 h-8 border-2 border-fuchsia-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (selectedStudent) {
    const noteDirty = noteDraft.trim() !== savedNote.trim();
    return (
      <div className="flex flex-col h-full bg-slate-950 text-white pb-[70px]">
        <div className="p-3 border-b border-slate-800 bg-slate-900 shrink-0 space-y-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedStudent(null)}
              className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-xl shrink-0 transition"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => setIsStudentSwitcherOpen(true)}
              className="flex-1 min-w-0 flex items-center justify-between px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 transition text-left"
            >
              <span className="font-bold text-sm truncate">
                {selectedStudent.user_info.full_name}
              </span>
              <span className="text-[11px] text-gray-400 ml-2 flex-shrink-0">▾</span>
            </button>
          </div>

          <div className="flex gap-1 bg-slate-800 p-1 rounded-xl">
            <button
              onClick={() => setStudentView('training')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
                studentView === 'training' ? 'bg-blue-600 text-white shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Тренування
            </button>
            <button
              onClick={() => setStudentView('stats')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
                studentView === 'stats' ? 'bg-teal-600 text-white shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Статистика
            </button>
            <button
              onClick={() => setStudentView('profile')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
                studentView === 'profile' ? 'bg-purple-600 text-white shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Учень
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {studentView === 'training' && (
            <TrainingPage studentId={selectedStudent.student_id} />
          )}
          {studentView === 'stats' && (
            <StatisticsPage studentId={selectedStudent.student_id} />
          )}
          {studentView === 'profile' && (
            <div className="p-4 space-y-4 pb-8">
              {/* Приватна нотатка тренера */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                      Приватна нотатка тренера
                    </h3>
                    <p className="text-[10px] text-gray-500 mt-0.5">
                      Видно лише вам (травми, обмеження, цілі, інвентар)
                    </p>
                  </div>
                  {savingNote && <span className="text-[10px] text-gray-400">Збереження...</span>}
                  {!savingNote && noteSavedBadge && (
                    <span className="text-[10px] text-teal-400 font-semibold">Збережено ✓</span>
                  )}
                </div>
                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onBlur={handleSaveTrainerNote}
                  placeholder="Напр.: берегти поперек, у залі немає блоку, мета — рекомпозиція..."
                  rows={4}
                  className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-purple-500 transition resize-none"
                />
                {noteDirty && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveTrainerNote}
                      disabled={savingNote}
                      className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white transition disabled:opacity-50"
                    >
                      Зберегти нотатку
                    </button>
                  </div>
                )}
              </div>

              {/* Персональні програми учня */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                    Програми учня
                  </h3>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsClonePickerOpen(true)}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-gray-200 transition"
                    >
                      📑 З моїх
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateStudentProgram}
                      className="px-2.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-[11px] font-bold text-white transition"
                    >
                      + Нова
                    </button>
                  </div>
                </div>

                {studentPrograms.length === 0 ? (
                  <p className="text-xs text-gray-500 py-2">
                    У цього учня ще немає закріплених програм. Створіть нову або клонуйте одну зі своїх.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {studentPrograms.map((prog) => {
                      const highlights = prog.muscle_highlights || {};
                      const hasHighlights = Object.keys(highlights).length > 0;
                      const topMuscles = prog.top_muscles || [];
                      return (
                        <button
                          key={prog.id}
                          type="button"
                          onClick={() => {
                            setProgramNewlyCreated(false);
                            setProgramDefaultTitle('');
                            setActiveProgram(prog);
                          }}
                          className="w-full flex items-start gap-3 p-3.5 rounded-2xl bg-slate-950 border border-slate-800 hover:border-purple-500/50 text-left transition"
                        >
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <p className="text-sm font-bold text-white truncate">{prog.title}</p>
                            {prog.description && (
                              <p className="text-[11px] text-gray-400 line-clamp-2">{prog.description}</p>
                            )}
                            <p className="text-[11px] text-gray-500">
                              {prog.days_count ?? (prog.day_titles?.length || 0)} дн.
                              {(prog.exercise_count ?? 0) > 0 ? ` · ${prog.exercise_count} вправ` : ''}
                              {(prog.working_sets_count ?? 0) > 0 ? ` · ${prog.working_sets_count} підх.` : ''}
                            </p>
                            {topMuscles.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {topMuscles.map((m) => (
                                  <span
                                    key={m}
                                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-teal-500/15 text-teal-200 border border-teal-500/20"
                                  >
                                    {m}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          {hasHighlights && (
                            <div className="w-16 flex-shrink-0 rounded-xl bg-slate-900 border border-slate-800 p-1">
                              <BodyMapSvg
                                highlights={highlights}
                                accentColor="#14b8a6"
                                views="both"
                                className="w-full h-auto"
                              />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Швидкий перемикач учнів */}
        <PopupModal
          isOpen={isStudentSwitcherOpen}
          onClose={() => setIsStudentSwitcherOpen(false)}
          title="Перемкнути учня"
          expandable
          zIndex={200}
        >
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
            {sortedStudents.map((st) => {
              const isCurrent = st.student_id === selectedStudent.student_id;
              return (
                <button
                  key={st.student_id}
                  type="button"
                  onClick={() => {
                    setSelectedStudent(st);
                    setIsStudentSwitcherOpen(false);
                  }}
                  className={`w-full flex items-center justify-between p-3 rounded-xl border text-left transition ${
                    isCurrent
                      ? 'bg-blue-600/15 border-blue-500/50 text-white'
                      : 'bg-slate-900 border-slate-800 hover:border-slate-700 text-gray-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        st.has_active_session ? 'bg-amber-400 animate-pulse' : 'bg-slate-600'
                      }`}
                    />
                    <span className="text-sm font-semibold truncate">{st.user_info.full_name}</span>
                  </div>
                  {(st.unreviewed_count || 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 text-[10px] font-bold">
                      {st.unreviewed_count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </PopupModal>

        {/* Клонувати існуючу програму для цього учня */}
        <PopupModal
          isOpen={isClonePickerOpen}
          onClose={() => setIsClonePickerOpen(false)}
          title="📑 Клонувати програму для учня"
          expandable
          zIndex={210}
        >
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
            {clonablePrograms.length === 0 ? (
              <p className="text-xs text-gray-500 text-center py-6">
                Немає інших програм для клонування
              </p>
            ) : (
              clonablePrograms.map((prog) => (
                <button
                  key={prog.id}
                  type="button"
                  disabled={cloningProgramId === prog.id}
                  onClick={() => handleCloneProgramForStudent(prog)}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-purple-500/50 text-left transition disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{prog.title}</p>
                    {prog.assigned_student_name && (
                      <p className="text-[10px] text-gray-400">👤 {prog.assigned_student_name}</p>
                    )}
                  </div>
                  <span className="text-xs text-purple-300 font-semibold flex-shrink-0 ml-2">
                    {cloningProgramId === prog.id ? '…' : 'Клонувати'}
                  </span>
                </button>
              ))
            )}
          </div>
        </PopupModal>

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
          onUpdate={() => queryClient.invalidateQueries({ queryKey: ['programs'] })}
          zIndex={160}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full text-white pb-[70px]">
      <div className="flex gap-2 p-4 bg-slate-900 border-b border-slate-800 shrink-0">
        <button
          onClick={() => setActiveTab('trainers')}
          className={`flex-1 py-2 rounded-xl text-sm font-medium transition ${
            resolvedTab === 'trainers'
              ? 'bg-blue-600 text-white shadow-lg'
              : 'bg-slate-800 text-gray-300 hover:bg-slate-700'
          }`}
        >
          Мої тренери
        </button>
        <button
          onClick={() => setActiveTab('students')}
          className={`flex-1 py-2 rounded-xl text-sm font-medium transition ${
            resolvedTab === 'students'
              ? 'bg-blue-600 text-white shadow-lg'
              : 'bg-slate-800 text-gray-300 hover:bg-slate-700'
          }`}
        >
          Мої учні
          {unreviewedSessions.length > 0 && (
            <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-teal-500/25 text-teal-200 text-[10px] font-bold">
              {unreviewedSessions.length}
            </span>
          )}
        </button>
      </div>

      <div className="p-4 flex-1 overflow-y-auto space-y-4">
        {resolvedTab === 'trainers' && (
          <div>
            {trainers.length === 0 ? (
              <p className="text-sm text-gray-400">
                Ви ще не маєте тренерів. Щоб додати тренера, перейдіть за його реферальним посиланням.
              </p>
            ) : (
              <div className="space-y-3">
                {trainers.map((tr) => (
                  <div
                    key={tr.id}
                    className="bg-slate-900 p-4 rounded-2xl flex items-center justify-between border border-slate-800"
                  >
                    <div>
                      <div className="font-semibold text-base">{tr.user_info.full_name}</div>
                      <div className="text-xs text-gray-400">
                        {tr.user_info.username ? `@${tr.user_info.username}` : 'без username'}
                      </div>
                      <div className="text-[11px] text-gray-500 mt-1">
                        {tr.can_view_history_after
                          ? `Доступ до тренувань з ${new Date(tr.can_view_history_after).toLocaleDateString('uk-UA')}`
                          : 'Доступ до всієї історії'}
                      </div>
                    </div>
                    <button
                      onClick={() => handleRemoveTrainer(tr.trainer_id)}
                      className="px-3 py-1.5 bg-red-500/20 text-red-400 rounded-lg text-xs font-semibold hover:bg-red-500/30 transition"
                    >
                      Відписатись
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {resolvedTab === 'students' && (
          <div>
            {!user?.is_trainer ? (
              <div className="flex flex-col items-center justify-center h-64 text-center space-y-4">
                <div className="text-5xl">🎓</div>
                <h2 className="text-xl font-bold">Станьте тренером</h2>
                <p className="text-gray-400 text-sm max-w-xs">
                  Ви зможете запрошувати учнів, створювати для них тренування та слідкувати за прогресом.
                </p>
                <button
                  onClick={handleBecomeTrainer}
                  className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 rounded-xl font-medium transition shadow-lg shadow-blue-500/20"
                >
                  Стати тренером
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Зараз у залі (LIVE) */}
                {liveSessions.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 px-1">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                        Зараз у залі ({liveSessions.length})
                      </h3>
                    </div>
                    <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1">
                      {liveSessions.map((ls) => (
                        <button
                          key={ls.session_id}
                          type="button"
                          onClick={() => setDirectSessionId(ls.session_id)}
                          className="flex-shrink-0 w-48 p-3 rounded-2xl bg-amber-950/25 border border-amber-700/50 hover:border-amber-500 text-left transition space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white truncate">
                              {ls.student_name}
                            </span>
                            <span className="text-[10px] font-mono text-amber-300 flex-shrink-0">
                              {ls.completed_sets}/{ls.total_sets}
                            </span>
                          </div>
                          <p className="text-[11px] text-amber-200/80 truncate">{ls.title}</p>
                          {ls.current_exercise_name && (
                            <p className="text-[10px] text-gray-400 truncate">
                              → {ls.current_exercise_name}
                            </p>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* На перевірку (непереглянуті DONE-сесії) */}
                {unreviewedSessions.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-teal-300 px-1">
                      На перевірку ({unreviewedSessions.length})
                    </h3>
                    <div className="space-y-1.5">
                      {unreviewedSessions.slice(0, 5).map((item) => (
                        <button
                          key={item.session_id}
                          type="button"
                          onClick={() => setDirectSessionId(item.session_id)}
                          className="w-full p-3 rounded-2xl bg-slate-900 border border-teal-800/40 hover:border-teal-500/60 text-left transition space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-white truncate">
                              {item.student_name} · <span className="text-gray-300 font-medium">{item.title}</span>
                            </p>
                            <span className="text-[10px] text-gray-500 flex-shrink-0">
                              {new Date(item.planned_date + 'T00:00:00').toLocaleDateString('uk-UA', {
                                day: 'numeric',
                                month: 'short',
                              })}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 font-semibold">
                              {item.completed_sets}/{item.planned_sets} підх.
                            </span>
                            {item.extra_sets > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-semibold">
                                +{item.extra_sets} дод.
                              </span>
                            )}
                            {item.avg_rpe_delta != null && (
                              <span
                                className={`px-1.5 py-0.5 rounded font-semibold ${
                                  item.avg_rpe_delta >= 0.8
                                    ? 'bg-rose-500/15 text-rose-300'
                                    : item.avg_rpe_delta <= -0.8
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : 'bg-slate-800 text-gray-300'
                                }`}
                              >
                                ΔRPE {item.avg_rpe_delta > 0 ? '+' : ''}
                                {formatNum(item.avg_rpe_delta)}
                              </span>
                            )}
                            {item.feedback_rating != null && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-semibold">
                                Самопочуття {item.feedback_rating}/5
                              </span>
                            )}
                          </div>
                          {item.feedback_comment && (
                            <p className="text-[11px] text-gray-400 truncate">
                              💬 {item.feedback_comment}
                            </p>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2 relative">
                  <input
                    type="text"
                    placeholder="Пошук учня..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-blue-500 transition"
                  />
                  <button
                    onClick={handleCopyLink}
                    className="px-3 h-10 bg-blue-600 hover:bg-blue-500 rounded-xl flex items-center justify-center text-xs font-bold transition shadow-lg shrink-0"
                    title="Копіювати посилання для запрошення"
                  >
                    + Інвайт
                  </button>
                  <button
                    onClick={handleRegenerateInvite}
                    disabled={regeneratingInvite}
                    className="w-10 h-10 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl flex items-center justify-center text-sm transition shrink-0 disabled:opacity-50"
                    title="Згенерувати нове посилання"
                  >
                    {regeneratingInvite ? '⏳' : '🔄'}
                  </button>
                  {copiedMsg && (
                    <div className="absolute -top-8 right-0 bg-slate-800 text-emerald-400 text-xs px-2.5 py-1 rounded-lg border border-slate-700 shadow-lg">
                      {copiedMsg}
                    </div>
                  )}
                </div>

                {sortedStudents.length === 0 ? (
                  <p className="text-sm text-gray-400">Учнів поки немає.</p>
                ) : (
                  <div className="space-y-3">
                    {sortedStudents.map((st) => (
                      <div
                        key={st.id}
                        className="bg-slate-900 p-4 rounded-2xl flex items-center justify-between border border-slate-800 hover:border-blue-500/40 cursor-pointer transition"
                        onClick={() => {
                          setStudentView('training');
                          setSelectedStudent(st);
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative flex-shrink-0">
                            <div className="w-10 h-10 bg-slate-800 rounded-full flex items-center justify-center text-gray-300 font-bold">
                              {(st.user_info.full_name || '?').charAt(0).toUpperCase()}
                            </div>
                            {st.has_active_session && (
                              <div className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-amber-500 border-2 border-slate-900 rounded-full animate-pulse" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-base truncate">
                                {st.user_info.full_name}
                              </span>
                              {(st.unreviewed_count || 0) > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 text-[10px] font-bold flex-shrink-0">
                                  {st.unreviewed_count} нов.
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-gray-400 truncate">
                              {st.has_active_session && st.active_session_id ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDirectSessionId(st.active_session_id!);
                                  }}
                                  className="text-amber-300 hover:underline font-semibold"
                                >
                                  ▶ {st.active_session_title || 'Активне'} ({st.active_completed_sets ?? 0}/
                                  {st.active_total_sets ?? 0})
                                </button>
                              ) : (
                                <>
                                  {st.user_info.username ? `@${st.user_info.username}` : 'без username'}
                                  {st.can_view_history_after && (
                                    <span className="ml-2 text-gray-500">
                                      · з {new Date(st.can_view_history_after).toLocaleDateString('uk-UA')}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={(e) => handleRemoveStudent(st.student_id, e)}
                            className="text-gray-600 hover:text-red-400 text-xs px-2 py-1 rounded-lg"
                            title="Видалити учня"
                          >
                            ✕
                          </button>
                          <div className="text-blue-400 font-bold text-xl">›</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <SessionDetailModal
        isOpen={!!directSessionId}
        onClose={() => setDirectSessionId(null)}
        sessionId={directSessionId}
        onSwitchSession={(nextId) => setDirectSessionId(nextId)}
        onUpdate={invalidateCoaching}
        zIndex={180}
      />
    </div>
  );
};
