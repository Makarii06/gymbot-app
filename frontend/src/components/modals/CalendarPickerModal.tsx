import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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
  if (hasActive) dots.push('bg-warning');
  if (hasDone) dots.push('bg-success');
  if (hasPlanned) dots.push('bg-on-surface-muted');

  if (isSelected) {
    return {
      cellClass: `bg-primary text-on-primary border border-primary ${
        isToday ? 'ring-1 ring-outline-strong ring-offset-1 ring-offset-surface' : ''
      }`,
      dots: dots.length > 0 ? dots : [],
    };
  }

  let base = 'text-on-surface-muted hover:bg-surface-elevated border border-transparent';
  if (hasActive) {
    base = 'bg-warning/12 text-warning border border-warning/35 hover:bg-warning/20';
  } else if (hasDone) {
    base = 'bg-surface-elevated text-on-surface border border-outline-strong hover:border-primary/40';
  } else if (hasPlanned) {
    base = 'bg-surface-card text-on-surface-muted border border-outline hover:border-outline-strong';
  } else if (isToday) {
    base = 'bg-surface-elevated text-primary border border-outline-strong';
  }

  const todayRing = isToday ? 'ring-1 ring-primary/50 ring-inset' : '';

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
      className="fixed inset-0 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4 pointer-events-auto"
      style={{ zIndex }}
      data-modal-layer=""
      data-modal-z={zIndex}
      onClick={onClose}
    >
      <div
        className="bg-surface-card border border-outline rounded-2xl w-full max-w-xs shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-outline">
          <button
            type="button"
            onClick={() => setViewDate(new Date(year, month - 1, 1))}
            className="h-9 w-9 rounded-lg border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong transition flex items-center justify-center"
            aria-label="Попередній місяць"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <span className="font-semibold text-sm text-on-surface">
            {MONTHS_UA[month]} <span className="font-mono tabular-nums">{year}</span>
          </span>
          <button
            type="button"
            onClick={() => setViewDate(new Date(year, month + 1, 1))}
            className="h-9 w-9 rounded-lg border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong transition flex items-center justify-center"
            aria-label="Наступний місяць"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="grid grid-cols-7 text-center text-[11px] text-on-surface-subtle font-medium pt-3 px-3">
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
                className={`h-10 rounded-lg font-mono text-sm font-semibold tabular-nums transition flex flex-col items-center justify-center gap-0.5 ${
                  isDisabled
                    ? 'opacity-25 cursor-not-allowed text-on-surface-dim border border-transparent'
                    : cellClass
                }`}
              >
                <span className="leading-none">{day}</span>
                {dots.length > 0 && (
                  <div className="flex items-center gap-0.5 h-1">
                    {dots.slice(0, 3).map((dotClass, di) => (
                      <span
                        key={di}
                        className={`w-1 h-1 rounded-full ${isSelected ? 'bg-on-primary/70' : dotClass}`}
                      />
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="px-3 pb-3 flex items-center justify-between gap-2 border-t border-outline pt-2.5">
          <div className="flex items-center gap-2.5 text-[10px] text-on-surface-muted">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-success" />
              Виконано
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-on-surface-muted" />
              План
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-warning" />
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
            className="text-[11px] font-medium text-on-surface px-2.5 py-1 rounded-lg border border-outline bg-surface-elevated hover:border-outline-strong transition flex-shrink-0"
          >
            Сьогодні
          </button>
        </div>
      </div>
    </div>
  );
};
