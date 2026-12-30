import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  GraduationCap,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Search,
  User,
  UserPlus,
  X,
} from 'lucide-react';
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
    showToast('Посилання скопійовано');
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
      showToast('Нове посилання скопійовано');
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
        <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (selectedStudent) {
    const noteDirty = noteDraft.trim() !== savedNote.trim();
    return (
      <div className="flex flex-col h-full bg-surface text-on-surface pb-[70px]">
        <div className="p-3 border-b border-outline bg-surface-card shrink-0 space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedStudent(null)}
              className="h-9 w-9 rounded-lg border border-outline bg-surface-elevated hover:border-outline-strong flex items-center justify-center text-on-surface-muted hover:text-primary shrink-0 transition"
              aria-label="Назад до учнів"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setIsStudentSwitcherOpen(true)}
              className="flex-1 min-w-0 flex items-center justify-between px-3 py-2 rounded-lg border border-outline bg-surface-elevated hover:border-outline-strong transition text-left"
            >
              <span className="font-semibold text-sm text-on-surface truncate">
                {selectedStudent.user_info.full_name}
              </span>
              <ChevronDown className="h-4 w-4 text-on-surface-muted ml-2 flex-shrink-0" strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-surface border border-outline p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setStudentView('training')}
              className={`py-1.5 rounded-lg text-label-sm transition ${
                studentView === 'training'
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-subtle hover:text-on-surface'
              }`}
            >
              Тренування
            </button>
            <button
              type="button"
              onClick={() => setStudentView('stats')}
              className={`py-1.5 rounded-lg text-label-sm transition ${
                studentView === 'stats'
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-subtle hover:text-on-surface'
              }`}
            >
              Статистика
            </button>
            <button
              type="button"
              onClick={() => setStudentView('profile')}
              className={`py-1.5 rounded-lg text-label-sm transition ${
                studentView === 'profile'
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-subtle hover:text-on-surface'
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
              <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-title-sm text-on-surface">
                      Приватна нотатка тренера
                    </h3>
                    <p className="text-[11px] text-on-surface-subtle mt-0.5">
                      Видно лише вам (травми, обмеження, цілі, інвентар)
                    </p>
                  </div>
                  {savingNote && (
                    <span className="text-[11px] text-on-surface-subtle flex-shrink-0">
                      Збереження...
                    </span>
                  )}
                  {!savingNote && noteSavedBadge && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-success font-medium flex-shrink-0">
                      <Check className="h-3.5 w-3.5" strokeWidth={2} />
                      Збережено
                    </span>
                  )}
                </div>
                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onBlur={handleSaveTrainerNote}
                  placeholder="Напр.: берегти поперек, у залі немає блоку, мета — рекомпозиція..."
                  rows={4}
                  className="w-full px-3 py-2.5 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition resize-none"
                />
                {noteDirty && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveTrainerNote}
                      disabled={savingNote}
                      className="px-3.5 py-1.5 rounded-xl bg-primary hover:opacity-90 text-xs font-semibold text-on-primary transition disabled:opacity-50"
                    >
                      Зберегти нотатку
                    </button>
                  </div>
                )}
              </div>

              {/* Персональні програми учня */}
              <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-title-sm text-on-surface">Програми учня</h3>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsClonePickerOpen(true)}
                      className="px-2.5 py-1.5 rounded-xl bg-surface-elevated hover:border-outline-strong border border-outline text-xs font-medium text-on-surface transition inline-flex items-center gap-1"
                    >
                      <Copy className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
                      <span>З моїх</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateStudentProgram}
                      className="px-2.5 py-1.5 rounded-xl bg-primary hover:opacity-90 text-xs font-semibold text-on-primary transition inline-flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Нова</span>
                    </button>
                  </div>
                </div>

                {studentPrograms.length === 0 ? (
                  <p className="text-xs text-on-surface-subtle py-2">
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
                          className="w-full flex items-start gap-3 p-3.5 rounded-2xl bg-surface border border-outline hover:border-outline-strong text-left transition"
                        >
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <p className="text-sm font-semibold text-on-surface truncate">
                              {prog.title}
                            </p>
                            {prog.description && (
                              <p className="text-[11px] text-on-surface-muted line-clamp-2">
                                {prog.description}
                              </p>
                            )}
                            <p className="text-[11px] text-on-surface-subtle font-mono tabular-nums">
                              {prog.days_count ?? (prog.day_titles?.length || 0)} дн.
                              {(prog.exercise_count ?? 0) > 0 ? ` · ${prog.exercise_count} вправ` : ''}
                              {(prog.working_sets_count ?? 0) > 0 ? ` · ${prog.working_sets_count} підх.` : ''}
                            </p>
                            {topMuscles.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {topMuscles.map((m) => (
                                  <span
                                    key={m}
                                    className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline"
                                  >
                                    {m}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          {hasHighlights && (
                            <div className="w-16 flex-shrink-0 rounded-xl bg-surface-card border border-outline p-1">
                              <BodyMapSvg
                                highlights={highlights}
                                accentColor="#FAFAFA"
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
                      ? 'bg-surface-elevated border-primary/50 text-on-surface'
                      : 'bg-surface border-outline hover:border-outline-strong text-on-surface-muted'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        st.has_active_session ? 'bg-warning animate-pulse' : 'bg-on-surface-dim'
                      }`}
                    />
                    <span className="text-sm font-medium truncate">{st.user_info.full_name}</span>
                  </div>
                  {(st.unreviewed_count || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-surface-elevated border border-outline-strong text-on-surface font-mono text-[10px] font-semibold tabular-nums">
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
          title="Клонувати програму для учня"
          expandable
          zIndex={210}
        >
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
            {clonablePrograms.length === 0 ? (
              <p className="text-xs text-on-surface-subtle text-center py-6">
                Немає інших програм для клонування
              </p>
            ) : (
              clonablePrograms.map((prog) => (
                <button
                  key={prog.id}
                  type="button"
                  disabled={cloningProgramId === prog.id}
                  onClick={() => handleCloneProgramForStudent(prog)}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-surface border border-outline hover:border-outline-strong text-left transition disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-on-surface truncate">{prog.title}</p>
                    {prog.assigned_student_name && (
                      <p className="text-[11px] text-on-surface-subtle inline-flex items-center gap-1 mt-0.5">
                        <User className="h-3 w-3" strokeWidth={1.5} />
                        {prog.assigned_student_name}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-on-surface font-medium flex-shrink-0 ml-2">
                    {cloningProgramId === prog.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    ) : (
                      'Клонувати'
                    )}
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
    <div className="flex flex-col h-full text-on-surface pb-[70px]">
      <div className="px-4 py-3 bg-surface border-b border-outline shrink-0">
        <div className="grid grid-cols-2 gap-1 bg-surface-card border border-outline p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('trainers')}
            className={`py-2 rounded-lg text-label-sm transition ${
              resolvedTab === 'trainers'
                ? 'bg-primary text-on-primary font-semibold'
                : 'text-on-surface-subtle hover:text-on-surface'
            }`}
          >
            Мої тренери
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('students')}
            className={`py-2 rounded-lg text-label-sm transition inline-flex items-center justify-center gap-1.5 ${
              resolvedTab === 'students'
                ? 'bg-primary text-on-primary font-semibold'
                : 'text-on-surface-subtle hover:text-on-surface'
            }`}
          >
            <span>Мої учні</span>
            {unreviewedSessions.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] font-semibold tabular-nums ${
                  resolvedTab === 'students'
                    ? 'bg-on-primary/15 text-on-primary'
                    : 'bg-surface-elevated border border-outline-strong text-on-surface'
                }`}
              >
                {unreviewedSessions.length}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="p-4 flex-1 overflow-y-auto space-y-4">
        {resolvedTab === 'trainers' && (
          <div>
            {trainers.length === 0 ? (
              <p className="text-sm text-on-surface-muted">
                Ви ще не маєте тренерів. Щоб додати тренера, перейдіть за його реферальним посиланням.
              </p>
            ) : (
              <div className="space-y-3">
                {trainers.map((tr) => (
                  <div
                    key={tr.id}
                    className="bg-surface-card p-4 rounded-2xl flex items-center justify-between gap-3 border border-outline"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-base text-on-surface truncate">
                        {tr.user_info.full_name}
                      </div>
                      <div className="text-xs text-on-surface-muted">
                        {tr.user_info.username ? `@${tr.user_info.username}` : 'без username'}
                      </div>
                      <div className="text-[11px] text-on-surface-subtle mt-1">
                        {tr.can_view_history_after
                          ? `Доступ до тренувань з ${new Date(tr.can_view_history_after).toLocaleDateString('uk-UA')}`
                          : 'Доступ до всієї історії'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveTrainer(tr.trainer_id)}
                      className="px-3 py-1.5 border border-danger/30 bg-danger/8 text-danger rounded-lg text-xs font-medium hover:bg-danger/15 transition flex-shrink-0"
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
              <div className="flex flex-col items-center justify-center py-14 text-center space-y-4">
                <div className="h-16 w-16 rounded-full border border-outline bg-surface-elevated flex items-center justify-center">
                  <GraduationCap className="h-7 w-7 text-on-surface-muted" strokeWidth={1.5} />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-headline-md-mobile font-semibold text-on-surface">
                    Станьте тренером
                  </h2>
                  <p className="text-on-surface-muted text-sm max-w-xs">
                    Ви зможете запрошувати учнів, створювати для них тренування та слідкувати за прогресом.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleBecomeTrainer}
                  className="px-6 py-2.5 bg-primary hover:opacity-90 text-on-primary rounded-xl text-sm font-semibold transition"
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
                      <span className="w-2 h-2 rounded-full bg-warning animate-pulse" />
                      <h3 className="text-label-sm font-semibold text-warning">
                        Зараз у залі{' '}
                        <span className="font-mono tabular-nums">({liveSessions.length})</span>
                      </h3>
                    </div>
                    <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1">
                      {liveSessions.map((ls) => (
                        <button
                          key={ls.session_id}
                          type="button"
                          onClick={() => setDirectSessionId(ls.session_id)}
                          className="flex-shrink-0 w-48 p-3 rounded-2xl bg-surface-card border border-warning/40 hover:border-warning/60 text-left transition space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-on-surface truncate">
                              {ls.student_name}
                            </span>
                            <span className="text-[11px] font-mono text-warning tabular-nums flex-shrink-0">
                              {ls.completed_sets}/{ls.total_sets}
                            </span>
                          </div>
                          <p className="text-[11px] text-on-surface-muted truncate">{ls.title}</p>
                          {ls.current_exercise_name && (
                            <p className="text-[11px] text-on-surface-subtle truncate inline-flex items-center gap-1 max-w-full">
                              <ArrowRight className="h-3 w-3 flex-shrink-0" strokeWidth={1.5} />
                              <span className="truncate">{ls.current_exercise_name}</span>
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
                    <h3 className="text-label-sm font-semibold text-on-surface px-1">
                      На перевірку{' '}
                      <span className="font-mono text-on-surface-subtle tabular-nums">
                        ({unreviewedSessions.length})
                      </span>
                    </h3>
                    <div className="space-y-2">
                      {unreviewedSessions.slice(0, 5).map((item) => (
                        <button
                          key={item.session_id}
                          type="button"
                          onClick={() => setDirectSessionId(item.session_id)}
                          className="w-full p-3.5 rounded-2xl bg-surface-card border border-outline hover:border-outline-strong text-left transition space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-on-surface truncate">
                              {item.student_name}{' '}
                              <span className="text-on-surface-muted font-normal">
                                · {item.title}
                              </span>
                            </p>
                            <span className="font-mono text-[11px] text-on-surface-subtle tabular-nums flex-shrink-0">
                              {new Date(item.planned_date + 'T00:00:00').toLocaleDateString('uk-UA', {
                                day: 'numeric',
                                month: 'short',
                              })}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono tabular-nums">
                            <span className="px-1.5 py-0.5 rounded bg-success/10 text-success font-medium">
                              {item.completed_sets}/{item.planned_sets} підх.
                            </span>
                            {item.extra_sets > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-surface-elevated text-on-surface border border-outline font-medium">
                                +{item.extra_sets} дод.
                              </span>
                            )}
                            {item.avg_rpe_delta != null && (
                              <span
                                className={`px-1.5 py-0.5 rounded font-medium ${
                                  item.avg_rpe_delta >= 0.8
                                    ? 'bg-danger/10 text-danger'
                                    : item.avg_rpe_delta <= -0.8
                                    ? 'bg-surface-elevated text-on-surface-muted'
                                    : 'bg-surface-elevated text-on-surface-subtle'
                                }`}
                              >
                                ΔRPE {item.avg_rpe_delta > 0 ? '+' : ''}
                                {formatNum(item.avg_rpe_delta)}
                              </span>
                            )}
                            {item.feedback_rating != null && (
                              <span className="px-1.5 py-0.5 rounded bg-surface-elevated text-on-surface font-sans font-medium">
                                Самопочуття{' '}
                                <span className="font-mono tabular-nums">{item.feedback_rating}/5</span>
                              </span>
                            )}
                          </div>
                          {item.feedback_comment && (
                            <p className="text-[11px] text-on-surface-muted truncate inline-flex items-center gap-1 max-w-full">
                              <MessageSquare className="h-3 w-3 flex-shrink-0 text-on-surface-subtle" strokeWidth={1.5} />
                              <span className="truncate">{item.feedback_comment}</span>
                            </p>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2 relative">
                  <div className="relative flex-1">
                    <Search
                      className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-subtle pointer-events-none"
                      strokeWidth={1.5}
                    />
                    <input
                      type="text"
                      placeholder="Пошук учня..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full h-10 bg-surface-card border border-outline rounded-xl pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="px-3 h-10 bg-primary hover:opacity-90 text-on-primary rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition shrink-0"
                    title="Копіювати посилання для запрошення"
                  >
                    <UserPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Інвайт</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRegenerateInvite}
                    disabled={regeneratingInvite}
                    className="h-10 w-10 bg-surface-elevated hover:border-outline-strong border border-outline rounded-xl flex items-center justify-center text-on-surface-muted hover:text-primary transition shrink-0 disabled:opacity-50"
                    title="Згенерувати нове посилання"
                    aria-label="Згенерувати нове посилання"
                  >
                    {regeneratingInvite ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
                    )}
                  </button>
                  {copiedMsg && (
                    <div className="absolute -top-9 right-0 bg-surface-elevated text-success text-xs px-2.5 py-1 rounded-lg border border-success/35 shadow-xl inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>{copiedMsg}</span>
                    </div>
                  )}
                </div>

                {sortedStudents.length === 0 ? (
                  <p className="text-sm text-on-surface-subtle">Учнів поки немає.</p>
                ) : (
                  <div className="space-y-2.5">
                    {sortedStudents.map((st) => (
                      <div
                        key={st.id}
                        className="bg-surface-card p-3.5 rounded-2xl flex items-center justify-between gap-2 border border-outline hover:border-outline-strong cursor-pointer transition"
                        onClick={() => {
                          setStudentView('training');
                          setSelectedStudent(st);
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative flex-shrink-0">
                            <div className="w-10 h-10 bg-surface-elevated border border-outline rounded-full flex items-center justify-center text-on-surface font-semibold">
                              {(st.user_info.full_name || '?').charAt(0).toUpperCase()}
                            </div>
                            {st.has_active_session && (
                              <div className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-warning border-2 border-surface-card rounded-full animate-pulse" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-sm text-on-surface truncate">
                                {st.user_info.full_name}
                              </span>
                              {(st.unreviewed_count || 0) > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-surface-elevated border border-outline-strong text-on-surface font-mono text-[10px] font-semibold tabular-nums flex-shrink-0">
                                  {st.unreviewed_count} нов.
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-on-surface-muted truncate">
                              {st.has_active_session && st.active_session_id ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDirectSessionId(st.active_session_id!);
                                  }}
                                  className="text-warning hover:underline font-medium inline-flex items-center gap-1"
                                >
                                  <Play className="h-3 w-3 fill-current" strokeWidth={1.75} />
                                  <span>
                                    {st.active_session_title || 'Активне'}{' '}
                                    <span className="font-mono tabular-nums">
                                      ({st.active_completed_sets ?? 0}/{st.active_total_sets ?? 0})
                                    </span>
                                  </span>
                                </button>
                              ) : (
                                <>
                                  {st.user_info.username ? `@${st.user_info.username}` : 'без username'}
                                  {st.can_view_history_after && (
                                    <span className="ml-2 text-on-surface-subtle font-mono tabular-nums">
                                      · з {new Date(st.can_view_history_after).toLocaleDateString('uk-UA')}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleRemoveStudent(st.student_id, e)}
                            className="h-8 w-8 flex items-center justify-center rounded-lg text-on-surface-dim hover:text-danger transition"
                            title="Видалити учня"
                            aria-label="Видалити учня"
                          >
                            <X className="h-4 w-4" strokeWidth={1.5} />
                          </button>
                          <ChevronRight className="h-4 w-4 text-on-surface-dim" strokeWidth={1.5} />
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
