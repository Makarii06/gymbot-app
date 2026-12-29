import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { haptic } from '../../hooks/useTelegram';
import type { WorkoutDay } from '../../types';
import { getLocalTodayStr, isNightWindow, toLocalDateStr } from '../../utils/dates';
import { toast } from '../ui/ToastProvider';
import { CalendarPickerModal } from './CalendarPickerModal';
import { PopupModal } from './PopupModal';

interface ScheduleTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  workoutDay: WorkoutDay | null;
  defaultStudentId?: number | null;
  onScheduled?: (sessionId: number) => void;
  zIndex?: number;
}

export const ScheduleTemplateModal: React.FC<ScheduleTemplateModalProps> = ({
  isOpen,
  onClose,
  workoutDay,
  defaultStudentId = null,
  onScheduled,
  zIndex = 320,
}) => {
  const queryClient = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: api.getMe, enabled: isOpen });
  const { data: students = [] } = useQuery({
    queryKey: ['my-students'],
    queryFn: api.getMyStudents,
    enabled: isOpen && !!me?.is_trainer,
  });

  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [studentId, setStudentId] = useState<number | null>(defaultStudentId ?? null);
  const [notifyStudent, setNotifyStudent] = useState(true);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      setSelectedDate(d);
      setStudentId(defaultStudentId ?? null);
      setNotifyStudent(true);
    }
  }, [isOpen, defaultStudentId, workoutDay?.id]);

  if (!workoutDay) return null;

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const created = await api.createSession({
        title: workoutDay.title,
        description: workoutDay.description || undefined,
        planned_date: toLocalDateStr(selectedDate),
        from_workout_day_id: workoutDay.id,
        assign_to_student_id: studentId || undefined,
        is_editable_by_student: !studentId,
        notify_student: !!studentId && notifyStudent,
        start_immediately: false,
        client_today: getLocalTodayStr(),
        is_night_window: isNightWindow(),
      });
      queryClient.setQueryData(['session', created.id], created);
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      haptic.success();
      onClose();
      onScheduled?.(created.id);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PopupModal
        isOpen={isOpen}
        onClose={onClose}
        title="📅 Запланувати тренування"
        zIndex={zIndex}
      >
        <div className="space-y-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5">
            <p className="text-xs text-gray-500">Шаблон</p>
            <p className="text-sm font-bold text-white truncate">{workoutDay.title}</p>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
              Дата
            </p>
            <button
              type="button"
              onClick={() => setIsDatePickerOpen(true)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white hover:border-blue-500/50 transition"
            >
              <span>
                {selectedDate.toLocaleDateString('uk-UA', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'long',
                })}
              </span>
              <span className="text-gray-400">📅</span>
            </button>
          </div>

          {me?.is_trainer && students.length > 0 && (
            <div className="space-y-2">
              <div>
                <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                  Для кого
                </p>
                <select
                  value={studentId ?? ''}
                  onChange={(e) =>
                    setStudentId(e.target.value === '' ? null : Number(e.target.value))
                  }
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-teal-500"
                >
                  <option value="">Для себе</option>
                  {students.map((st) => (
                    <option key={st.student_id} value={st.student_id}>
                      👤 {st.user_info.full_name}
                    </option>
                  ))}
                </select>
              </div>

              {studentId != null && (
                <label className="flex items-center gap-2.5 px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyStudent}
                    onChange={(e) => setNotifyStudent(e.target.checked)}
                    className="w-4 h-4 rounded accent-teal-500"
                  />
                  <span className="text-xs text-gray-300">
                    📩 Надіслати учню сповіщення в Telegram
                  </span>
                </label>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="w-full py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm transition disabled:opacity-50"
          >
            {submitting ? '⏳ Планування...' : '✓ Запланувати'}
          </button>
        </div>
      </PopupModal>

      <CalendarPickerModal
        isOpen={isDatePickerOpen}
        onClose={() => setIsDatePickerOpen(false)}
        selected={selectedDate}
        studentId={studentId ?? undefined}
        onSelect={(d) => setSelectedDate(d)}
        zIndex={zIndex + 20}
      />
    </>
  );
};
