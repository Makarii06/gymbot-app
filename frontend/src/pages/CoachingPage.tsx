import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { TrainerRelationship } from '../types';
import { StatisticsPage } from './StatisticsPage';
import { TrainingPage } from './TrainingPage';

export const CoachingPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'trainers' | 'students' | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<TrainerRelationship | null>(null);
  const [studentView, setStudentView] = useState<'training' | 'stats'>('training');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [regeneratingInvite, setRegeneratingInvite] = useState(false);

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

  const { data: inviteData } = useQuery({
    queryKey: ['invite-link'],
    queryFn: () => api.getInviteLink(false),
    enabled: !!user?.is_trainer,
  });

  const resolvedTab: 'trainers' | 'students' =
    activeTab ?? (user?.is_trainer ? 'students' : 'trainers');

  const handleBecomeTrainer = async () => {
    try {
      await api.becomeTrainer();
      queryClient.invalidateQueries({ queryKey: ['me'] });
      queryClient.invalidateQueries({ queryKey: ['my-students'] });
      queryClient.invalidateQueries({ queryKey: ['invite-link'] });
      setActiveTab('students');
    } catch {
      alert('Помилка при спробі стати тренером.');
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
      alert('Помилка генерації нового посилання.');
    } finally {
      setRegeneratingInvite(false);
    }
  };

  const handleRemoveTrainer = async (trainerId: number) => {
    if (!window.confirm('Дійсно відписатись від тренера?')) return;
    try {
      await api.removeTrainer(trainerId);
      queryClient.invalidateQueries({ queryKey: ['my-trainers'] });
    } catch {
      alert('Помилка видалення.');
    }
  };

  const handleRemoveStudent = async (studentId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Видалити учня зі списку?')) return;
    try {
      await api.removeStudent(studentId);
      queryClient.invalidateQueries({ queryKey: ['my-students'] });
    } catch {
      alert('Помилка видалення.');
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
      return 0;
    });
  }, [students, searchQuery]);

  if (loadingMe || loadingTrainers || (user?.is_trainer && loadingStudents)) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-8 h-8 border-2 border-fuchsia-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (selectedStudent) {
    return (
      <div className="flex flex-col h-full bg-slate-950 text-white pb-[70px]">
        <div className="flex items-center gap-2 p-4 border-b border-slate-800 bg-slate-900 shrink-0">
          <button
            onClick={() => setSelectedStudent(null)}
            className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-xl shrink-0 transition"
          >
            ‹
          </button>
          <div className="flex flex-1 gap-1 bg-slate-800 p-1 rounded-xl">
            <button
              onClick={() => setStudentView('training')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition truncate px-2 ${
                studentView === 'training' ? 'bg-blue-600 text-white shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Тренування: {selectedStudent.user_info.full_name}
            </button>
            <button
              onClick={() => setStudentView('stats')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition truncate px-2 ${
                studentView === 'stats' ? 'bg-teal-600 text-white shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Статистика
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {studentView === 'training' ? (
            <TrainingPage studentId={selectedStudent.student_id} />
          ) : (
            <StatisticsPage studentId={selectedStudent.student_id} />
          )}
        </div>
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
                        onClick={() => setSelectedStudent(st)}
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
                            <div className="font-semibold text-base truncate">{st.user_info.full_name}</div>
                            <div className="text-xs text-gray-400 truncate">
                              {st.user_info.username ? `@${st.user_info.username}` : 'без username'}
                              {st.can_view_history_after && (
                                <span className="ml-2 text-gray-500">
                                  · з {new Date(st.can_view_history_after).toLocaleDateString('uk-UA')}
                                </span>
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
    </div>
  );
};
