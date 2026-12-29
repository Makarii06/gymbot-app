import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { CalendarPickerModal, getDayStatusStyle } from '../components/modals/CalendarPickerModal';
import { TemplateSelectorModal } from '../components/modals/TemplateSelectorModal';
import { SessionDetailModal } from '../components/sessions/SessionDetailModal';
import { SessionPreviewCard } from '../components/sessions/SessionPreviewCard';
import { toast } from '../components/ui/ToastProvider';
import { haptic } from '../hooks/useTelegram';
import { TrainingSession, WorkoutDay } from '../types';
import { getLocalTodayStr, isNightWindow, toLocalDateStr } from '../utils/dates';
import { getNextDefaultTitle } from '../utils/naming';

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
  const [isTemplateSelectorOpen, setIsTemplateSelectorOpen] = useState(false);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [startingSessionId, setStartingSessionId] = useState<number | null>(null);
  const [openSessionId, setOpenSessionId] = useState<number | null>(null);
  const [sessionNewlyCreated, setSessionNewlyCreated] = useState(false);
  const [sessionDefaultTitle, setSessionDefaultTitle] = useState('');

  const weekSwipeStartX = useRef<number | null>(null);

  const weekDays = getWeekDays(today, weekOffset);
  const weekStart = toLocalDateStr(weekDays[0]);
  const weekEnd = toLocalDateStr(weekDays[6]);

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
    const selStr = toLocalDateStr(selectedDate);
    const inWeek = weekDays.some((d) => toLocalDateStr(d) === selStr);
    if (!inWeek) {
      const base = startOfWeek(today, 0);
      const selMon = startOfWeek(selectedDate, 0);
      const diff = Math.round((selMon.getTime() - base.getTime()) / (7 * 24 * 3600 * 1000));
      setWeekOffset(diff);
    }
  }, [selectedDate]);

  const invalidateSessions = () => {
    queryClient.invalidateQueries({ queryKey: ['sessions'] });
    queryClient.invalidateQueries({ queryKey: ['active-session'] });
  };

  const selectedSessions = sessionsMap[toLocalDateStr(selectedDate)] || [];
  const activeSession = sessions.find((s) => s.status === 'IN_PROGRESS');
  const isTodaySelected = toLocalDateStr(selectedDate) === toLocalDateStr(today);

  const handleOpenSession = (sessionId: number) => {
    setSessionNewlyCreated(false);
    setSessionDefaultTitle('');
    setOpenSessionId(sessionId);
  };

  const handleQuickStartSession = async (session: TrainingSession, e: React.MouseEvent) => {
    e.stopPropagation();
    if (startingSessionId) return;
    setStartingSessionId(session.id);
    try {
      const updated = await api.startSession(session.id);
      haptic.medium();
      queryClient.setQueryData(['session', session.id], (old: any) =>
        old ? { ...old, ...updated } : old
      );
      invalidateSessions();
      handleOpenSession(session.id);
    } catch (err: any) {
      toast.error(`Помилка: ${err.message}`);
    } finally {
      setStartingSessionId(null);
    }
  };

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
        planned_date: toLocalDateStr(selectedDate),
        rest_duration_seconds: 90,
        assign_to_student_id: studentId,
        is_editable_by_student: !studentId,
        start_immediately: false,
        notify_student: false,
        client_today: getLocalTodayStr(),
        is_night_window: isNightWindow(),
      });
      queryClient.setQueryData(['session', created.id], created);
      invalidateSessions();
      setSessionDefaultTitle(defaultTitle);
      setSessionNewlyCreated(true);
      setOpenSessionId(created.id);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsCreatingSession(false);
    }
  };

  const handleCreateFromTemplate = async (day: WorkoutDay) => {
    setIsTemplateSelectorOpen(false);
    if (isCreatingSession) return;
    setIsCreatingSession(true);
    try {
      const created = await api.createSession({
        title: day.title,
        description: day.description || undefined,
        planned_date: toLocalDateStr(selectedDate),
        rest_duration_seconds: 90,
        from_workout_day_id: day.id,
        assign_to_student_id: studentId,
        is_editable_by_student: !studentId,
        start_immediately: false,
        notify_student: false,
        client_today: getLocalTodayStr(),
        is_night_window: isNightWindow(),
      });
      queryClient.setQueryData(['session', created.id], created);
      invalidateSessions();
      haptic.success();
      handleOpenSession(created.id);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsCreatingSession(false);
    }
  };

  const handleWeekTouchStart = (e: React.TouchEvent) => {
    weekSwipeStartX.current = e.touches[0].clientX;
  };

  const handleWeekTouchEnd = (e: React.TouchEvent) => {
    if (weekSwipeStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - weekSwipeStartX.current;
    weekSwipeStartX.current = null;
    if (Math.abs(dx) < 45) return;
    haptic.selection();
    setWeekOffset((w) => (dx < 0 ? w + 1 : w - 1));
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

        <div
          className="grid grid-cols-7 gap-1 px-3 touch-pan-y"
          onTouchStart={handleWeekTouchStart}
          onTouchEnd={handleWeekTouchEnd}
        >
          {weekDays.map((d, i) => {
            const dateStr = toLocalDateStr(d);
            const isSelected = dateStr === toLocalDateStr(selectedDate);
            const isToday = dateStr === toLocalDateStr(today);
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
        {activeSession && activeSession.planned_date !== toLocalDateStr(selectedDate) && (
          <button
            onClick={() => handleOpenSession(activeSession.id)}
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

        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-gray-500 uppercase tracking-widest truncate">
            {isTodaySelected
              ? 'Сьогодні'
              : selectedDate.toLocaleDateString('uk-UA', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
          </h2>
          <div className="flex items-center gap-2 flex-shrink-0">
            {!isTodaySelected && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(new Date(today));
                  setWeekOffset(0);
                }}
                className="px-2.5 py-1 rounded-full bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-[11px] font-bold text-blue-300 transition"
              >
                Сьогодні
              </button>
            )}
            {loading && (
              <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            )}
          </div>
        </div>

        {selectedSessions.length === 0 && !loading && (
          <div className="flex flex-col items-center py-10 text-center">
            <div className="text-5xl mb-4 opacity-20">🏋️</div>
            <p className="text-gray-500 text-sm">Тренувань немає на цей день</p>
            <div className="flex items-center gap-2 mt-4">
              <button
                onClick={() => setIsTemplateSelectorOpen(true)}
                disabled={isCreatingSession}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-2xl text-sm font-bold text-blue-300 transition disabled:opacity-60"
              >
                📋 З шаблону
              </button>
              <button
                onClick={handleCreateSessionInstant}
                disabled={isCreatingSession}
                className="px-5 py-2.5 bg-amber-600 hover:bg-amber-500 rounded-2xl text-sm font-bold text-white transition disabled:opacity-60"
              >
                {isCreatingSession ? '⏳ Створення...' : '+ Нове'}
              </button>
            </div>
          </div>
        )}

        {selectedSessions.map((session) => (
          <SessionPreviewCard
            key={session.id}
            session={session}
            isTrainerView={!!studentId}
            starting={startingSessionId === session.id}
            onOpen={handleOpenSession}
            onQuickStart={handleQuickStartSession}
          />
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

      <TemplateSelectorModal
        isOpen={isTemplateSelectorOpen}
        onClose={() => setIsTemplateSelectorOpen(false)}
        onSelect={handleCreateFromTemplate}
        studentId={studentId}
        zIndex={260}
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
