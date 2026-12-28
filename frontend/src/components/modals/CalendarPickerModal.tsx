import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { useTelegramBackButton } from '../../hooks/useTelegram';

const DAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const MONTHS_UA = [
  'Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
  'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень',
];

export const toDateStr = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export interface DayStatusStyle {
  cellClass: string;
  dots: string[];
}

export function getDayStatusStyle({
  isSelected,
  isToday,
  statuses,
}: {
  isSelected: boolean;
  isToday: boolean;
  statuses: string[];
}): DayStatusStyle {
  const hasActive = statuses.includes('IN_PROGRESS');
  const hasDone = statuses.includes('DONE');
  const hasPlanned = statuses.includes('PLANNED');

  const dots: string[] = [];
  if (hasActive) dots.push('bg-amber-400');
  if (hasDone) dots.push('bg-emerald-400');
  if (hasPlanned) dots.push('bg-indigo-300');

  if (isSelected) {
    return {
      cellClass: `bg-blue-600 text-white shadow-md border border-blue-500 ${
        isToday ? 'ring-2 ring-amber-300/90 ring-inset' : ''
      }`,
      dots: dots.length > 0 ? dots : [],
    };
  }

  let base = 'text-gray-300 hover:bg-slate-800 border border-transparent';
  if (hasActive) {
    base = 'bg-amber-500/20 text-amber-200 border border-amber-500/40 hover:bg-amber-500/30';
  } else if (hasDone) {
    base = 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/35 hover:bg-emerald-500/30';
  } else if (hasPlanned) {
    base = 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40 hover:bg-indigo-500/35';
  } else if (isToday) {
    base = 'bg-slate-800/80 text-amber-300 border border-transparent hover:bg-slate-700';
  }

  const todayRing = isToday ? 'ring-2 ring-amber-400/80 ring-inset' : '';

  return {
    cellClass: `${base} ${todayRing}`.trim(),
    dots,
  };
}

interface CalendarPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selected: Date;
  onSelect: (d: Date) => void;
  studentId?: number;
  maxDate?: Date;
  zIndex?: number;
}

export const CalendarPickerModal: React.FC<CalendarPickerModalProps> = ({
  isOpen,
  onClose,
  selected,
  onSelect,
  studentId,
  maxDate,
  zIndex = 500,
}) => {
  const [viewDate, setViewDate] = useState(
    () => new Date(selected.getFullYear(), selected.getMonth(), 1)
  );

  useTelegramBackButton(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setViewDate(new Date(selected.getFullYear(), selected.getMonth(), 1));
    }
  }, [isOpen, selected]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const monthStart = toDateStr(new Date(year, month, 1));
  const monthEnd = toDateStr(new Date(year, month + 1, 0));

  const { data: monthSessions = [] } = useQuery({
    queryKey: ['sessions', studentId ?? 'me', monthStart, monthEnd],
    queryFn: () => {
      const params = { date_from: monthStart, date_to: monthEnd };
      return studentId ? api.getStudentSessions(studentId, params) : api.getSessions(params);
    },
    enabled: isOpen,
  });

  const statusesByDate = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const s of monthSessions) {
      if (!map[s.planned_date]) map[s.planned_date] = [];
      if (!map[s.planned_date].includes(s.status)) {
        map[s.planned_date].push(s.status);
      }
    }
    return map;
  }, [monthSessions]);

  if (!isOpen) return null;

  const firstDow = new Date(year, month, 1).getDay();
  const prefixDays = firstDow === 0 ? 6 : firstDow - 1;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = toDateStr(new Date());
  const selectedStr = toDateStr(selected);
  const maxDateStr = maxDate ? toDateStr(maxDate) : null;

  const cells: (number | null)[] = [
    ...Array(prefixDays).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto"
      style={{ zIndex }}
      data-modal-layer=""
      data-modal-z={zIndex}
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-xs shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-slate-800">
          <button
            type="button"
            onClick={() => setViewDate(new Date(year, month - 1, 1))}
            className="w-9 h-9 rounded-xl bg-slate-800 text-gray-400 hover:text-white transition flex items-center justify-center text-lg"
          >
            ‹
          </button>
          <span className="font-bold text-sm text-white">
            {MONTHS_UA[month]} {year}
          </span>
          <button
            type="button"
            onClick={() => setViewDate(new Date(year, month + 1, 1))}
            className="w-9 h-9 rounded-xl bg-slate-800 text-gray-400 hover:text-white transition flex items-center justify-center text-lg"
          >
            ›
          </button>
        </div>

        <div className="grid grid-cols-7 text-center text-[10px] text-gray-500 font-bold pt-3 px-3">
          {DAYS_SHORT.map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1 p-3">
          {cells.map((day, i) => {
            if (!day) return <div key={i} />;
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(
              2,
              '0'
            )}`;
            const isToday = dateStr === todayStr;
            const isSelected = dateStr === selectedStr;
            const isDisabled = maxDateStr !== null && dateStr > maxDateStr;
            const statuses = statusesByDate[dateStr] || [];
            const { cellClass, dots } = getDayStatusStyle({ isSelected, isToday, statuses });

            return (
              <button
                key={i}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return;
                  onSelect(new Date(year, month, day));
                  onClose();
                }}
                className={`h-10 rounded-xl text-sm font-semibold transition flex flex-col items-center justify-center gap-0.5 ${
                  isDisabled ? 'opacity-25 cursor-not-allowed text-gray-500 border border-transparent' : cellClass
                }`}
              >
                <span className="leading-none">{day}</span>
                {dots.length > 0 && (
                  <div className="flex items-center gap-0.5 h-1">
                    {dots.slice(0, 3).map((dotClass, di) => (
                      <span
                        key={di}
                        className={`w-1 h-1 rounded-full ${isSelected ? 'bg-white/90' : dotClass}`}
                      />
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="px-3 pb-3 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
          <div className="flex items-center gap-2.5 text-[10px] text-gray-400">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Виконано
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-indigo-400" />
              План
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Активне
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              now.setHours(0, 0, 0, 0);
              onSelect(now);
              onClose();
            }}
            className="text-[11px] font-semibold text-blue-400 hover:text-blue-300 px-2 py-1 rounded-lg bg-blue-500/10 transition flex-shrink-0"
          >
            Сьогодні
          </button>
        </div>
      </div>
    </div>
  );
};
