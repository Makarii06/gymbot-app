import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { CalendarPickerModal, getDayStatusStyle } from '../components/modals/CalendarPickerModal';
import { SessionDetailModal } from '../components/sessions/SessionDetailModal';
import { TrainingSession } from '../types';
import { getNextDefaultTitle } from '../utils/naming';

const toDateStr = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const startOfWeek = (base: Date, offset = 0): Date => {
  const d = new Date(base);
  d.setHours(0, 0, 0, 0);
  const dow = d.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff + offset * 7);
  return d;
};

const getWeekDays = (base: Date, weekOffset: number): Date[] => {
  const mon = startOfWeek(base, weekOffset);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + i);
    return d;
  });
};

const DAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const MONTHS_SHORT = ['Січ', 'Лют', 'Бер', 'Кві', 'Тра', 'Чер', 'Лип', 'Сер', 'Вер', 'Жов', 'Лис', 'Гру'];

const statusColor = (status: string) => {
  if (status === 'IN_PROGRESS') return 'text-amber-400';
  if (status === 'DONE') return 'text-emerald-400';
  return 'text-blue-400';
};

const statusBg = (status: string) => {
  if (status === 'IN_PROGRESS') return 'bg-amber-900/20 border-amber-800/50';
  if (status === 'DONE') return 'bg-emerald-900/10 border-emerald-800/30';
  return 'bg-slate-900 border-slate-800';
};

const statusIcon = (status: string) => {
  if (status === 'IN_PROGRESS') return '▶';
  if (status === 'DONE') return '✓';
  return '📅';
};

const statusLabel = (status: string) => {
  if (status === 'IN_PROGRESS') return 'Активне';
  if (status === 'DONE') return 'Завершено';
  return 'Заплановано';
};

interface TrainingPageProps {
  studentId?: number;
}

export const TrainingPage: React.FC<TrainingPageProps> = ({ studentId }) => {
  const queryClient = useQueryClient();
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date(today));
  const [weekOffset, setWeekOffset] = useState(0);

  const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [openSessionId, setOpenSessionId] = useState<number | null>(null);
  const [sessionNewlyCreated, setSessionNewlyCreated] = useState(false);
  const [sessionDefaultTitle, setSessionDefaultTitle] = useState('');

  const weekDays = getWeekDays(today, weekOffset);
  const weekStart = toDateStr(weekDays[0]);
  const weekEnd = toDateStr(weekDays[6]);

  const { data: sessions = [], isLoading: loading } = useQuery({
    queryKey: ['sessions', studentId ?? 'me', weekStart, weekEnd],
    queryFn: () => {
      const params = { date_from: weekStart, date_to: weekEnd };
      return studentId ? api.getStudentSessions(studentId, params) : api.getSessions(params);
    },
  });

  const sessionsMap = useMemo(() => {
    const map: Record<string, TrainingSession[]> = {};
    for (const s of sessions) {
      const key = s.planned_date;
      if (!map[key]) map[key] = [];
      map[key].push(s);
    }
    return map;
  }, [sessions]);

  useEffect(() => {
    const selStr = toDateStr(selectedDate);
    const inWeek = weekDays.some((d) => toDateStr(d) === selStr);
    if (!inWeek) {
      const base = startOfWeek(today, 0);
      const selMon = startOfWeek(selectedDate, 0);
      const diff = Math.round((selMon.getTime() - base.getTime()) / (7 * 24 * 3600 * 1000));
      setWeekOffset(diff);
    }
  }, [selectedDate]);

  const invalidateSessions = () => {
    queryClient.invalidateQueries({ queryKey: ['sessions'] });
  };

  const selectedSessions = sessionsMap[toDateStr(selectedDate)] || [];
  const activeSession = sessions.find((s) => s.status === 'IN_PROGRESS');

  const handleCreateSessionInstant = async () => {
    if (isCreatingSession) return;
    setIsCreatingSession(true);
    try {
      const defaultTitle = getNextDefaultTitle(
        selectedSessions.map((s) => s.title),
        'Тренування'
      );
      const created = await api.createSession({
        title: defaultTitle,
        planned_date: toDateStr(selectedDate),
        rest_duration_seconds: 90,
        assign_to_student_id: studentId,
        is_editable_by_student: !studentId,
        start_immediately: false,
        notify_student: false,
      });
      queryClient.setQueryData(['session', created.id], created);
      invalidateSessions();
      setSessionDefaultTitle(defaultTitle);
      setSessionNewlyCreated(true);
      setOpenSessionId(created.id);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setIsCreatingSession(false);
    }
  };

  const isSameMonth = weekDays[0].getMonth() === weekDays[6].getMonth();
  const weekLabel = isSameMonth
    ? `${weekDays[0].getDate()}–${weekDays[6].getDate()} ${MONTHS_SHORT[weekDays[0].getMonth()]}`
    : `${weekDays[0].getDate()} ${MONTHS_SHORT[weekDays[0].getMonth()]} – ${weekDays[6].getDate()} ${MONTHS_SHORT[weekDays[6].getMonth()]}`;

  return (
    <div className="bg-slate-950 text-white">
      <div className="sticky top-0 z-30 bg-slate-950 border-b border-slate-800 pb-2">
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <button
            onClick={() => setWeekOffset((w) => w - 1)}
            className="w-8 h-8 rounded-xl bg-slate-800 flex items-center justify-center text-gray-400 hover:text-white transition text-lg"
          >
            ‹
          </button>

          <button
            onClick={() => setIsMonthPickerOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 rounded-xl border border-slate-700 text-sm font-semibold text-gray-300 hover:text-white hover:bg-slate-700 transition"
          >
            <span className="text-base">📅</span>
            <span>{weekLabel}</span>
          </button>

          <button
            onClick={() => setWeekOffset((w) => w + 1)}
            className="w-8 h-8 rounded-xl bg-slate-800 flex items-center justify-center text-gray-400 hover:text-white transition text-lg"
          >
            ›
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 px-3">
          {weekDays.map((d, i) => {
            const dateStr = toDateStr(d);
            const isSelected = dateStr === toDateStr(selectedDate);
            const isToday = dateStr === toDateStr(today);
            const statuses = (sessionsMap[dateStr] || []).map((s) => s.status);
            const { cellClass, dots } = getDayStatusStyle({ isSelected, isToday, statuses });

            return (
              <button
                key={i}
                onClick={() => setSelectedDate(new Date(d))}
                className={`flex flex-col items-center py-1.5 rounded-xl transition ${cellClass}`}
              >
                <span
                  className={`text-[9px] font-bold uppercase ${
                    isSelected ? 'text-blue-100' : 'text-current opacity-70'
                  }`}
                >
                  {DAYS_SHORT[i]}
                </span>
                <span className="text-sm font-bold leading-snug">{d.getDate()}</span>
                <div className="h-1 flex gap-0.5 mt-0.5">
                  {dots.slice(0, 3).map((dotClass, di) => (
                    <div
                      key={di}
                      className={`w-1 h-1 rounded-full ${isSelected ? 'bg-white/90' : dotClass}`}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 space-y-3 pb-4">
        {activeSession &&
          toDateStr(new Date(activeSession.planned_date + 'T00:00:00')) !== toDateStr(selectedDate) && (
            <button
              onClick={() => setOpenSessionId(activeSession.id)}
              className="w-full flex items-center gap-3 p-3.5 bg-amber-900/20 border border-amber-700/50 rounded-2xl text-left hover:bg-amber-900/30 transition"
            >
              <span className="text-xl animate-pulse">▶</span>
              <div>
                <p className="text-sm font-bold text-amber-400">Активне тренування</p>
                <p className="text-xs text-amber-500/80">{activeSession.title}</p>
              </div>
              <span className="ml-auto text-amber-400 text-sm">Відкрити →</span>
            </button>
          )}

        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold text-gray-500 uppercase tracking-widest">
            {toDateStr(selectedDate) === toDateStr(today)
              ? 'Сьогодні'
              : selectedDate.toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          {loading && (
            <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          )}
        </div>

        {selectedSessions.length === 0 && !loading && (
          <div className="flex flex-col items-center py-10 text-center">
            <div className="text-5xl mb-4 opacity-20">🏋️</div>
            <p className="text-gray-600 text-sm">Тренувань немає на цей день</p>
            <button
              onClick={handleCreateSessionInstant}
              disabled={isCreatingSession}
              className="mt-4 px-5 py-2.5 bg-amber-600 hover:bg-amber-500 rounded-2xl text-sm font-bold transition disabled:opacity-60"
            >
              {isCreatingSession ? '⏳ Створення...' : '+ Додати тренування'}
            </button>
          </div>
        )}

        {selectedSessions.map((session) => (
          <button
            key={session.id}
            onClick={() => {
              setSessionNewlyCreated(false);
              setSessionDefaultTitle('');
              setOpenSessionId(session.id);
            }}
            className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border text-left transition hover:brightness-110 ${statusBg(
              session.status
            )}`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg flex-shrink-0 ${
                session.status === 'IN_PROGRESS'
                  ? 'bg-amber-900/30'
                  : session.status === 'DONE'
                  ? 'bg-emerald-900/20'
                  : 'bg-slate-800'
              }`}
            >
              {session.status === 'IN_PROGRESS' ? (
                <span className="animate-pulse">▶</span>
              ) : (
                statusIcon(session.status)
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-white truncate">{session.title}</p>
                {session.trainer_id && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-fuchsia-500/15 text-fuchsia-300 flex-shrink-0">
                    🤝
                  </span>
                )}
              </div>
              <p className={`text-xs mt-0.5 ${statusColor(session.status)}`}>
                {statusLabel(session.status)}
                {session.status === 'DONE' && session.started_at && session.finished_at && (
                  <span className="text-gray-500 ml-1.5">
                    ·{' '}
                    {Math.round(
                      (new Date(
                        session.finished_at.endsWith('Z') ? session.finished_at : session.finished_at + 'Z'
                      ).getTime() -
                        new Date(
                          session.started_at.endsWith('Z') ? session.started_at : session.started_at + 'Z'
                        ).getTime()) /
                        60000
                    )}{' '}
                    хв
                  </span>
                )}
              </p>
            </div>

            {session.status === 'IN_PROGRESS' ? (
              <span className="text-amber-400 text-sm font-bold flex-shrink-0 animate-pulse">
                Продовжити →
              </span>
            ) : (
              <span className="text-gray-600 text-sm flex-shrink-0">›</span>
            )}
          </button>
        ))}
      </div>

      <button
        onClick={handleCreateSessionInstant}
        disabled={isCreatingSession}
        className="fixed bottom-24 right-4 w-14 h-14 rounded-full bg-amber-600 hover:bg-amber-500 shadow-lg shadow-amber-900/40 flex items-center justify-center text-2xl font-light transition z-30 disabled:opacity-60"
        aria-label="Нове тренування"
      >
        {isCreatingSession ? '…' : '+'}
      </button>

      <CalendarPickerModal
        isOpen={isMonthPickerOpen}
        onClose={() => setIsMonthPickerOpen(false)}
        selected={selectedDate}
        onSelect={(d) => setSelectedDate(d)}
        studentId={studentId}
      />

      <SessionDetailModal
        isOpen={!!openSessionId}
        onClose={() => {
          setOpenSessionId(null);
          setSessionNewlyCreated(false);
          setSessionDefaultTitle('');
        }}
        sessionId={openSessionId}
        onSwitchSession={(nextId) => {
          setSessionNewlyCreated(false);
          setSessionDefaultTitle('');
          setOpenSessionId(nextId);
        }}
        isNewlyCreated={sessionNewlyCreated}
        initialDefaultTitle={sessionDefaultTitle}
        onUpdate={invalidateSessions}
      />
    </div>
  );
};
