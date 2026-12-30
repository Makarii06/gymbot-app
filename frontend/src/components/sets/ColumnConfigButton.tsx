import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, SlidersHorizontal } from 'lucide-react';
import { haptic } from '../../hooks/useTelegram';
import { countActiveColumns, SetColumns } from '../../utils/format';

interface ColumnConfigButtonProps {
  cols: SetColumns;
  onChange: (next: SetColumns) => void;
  disabled?: boolean;
}

const COLUMN_ITEMS: Array<{
  key: keyof SetColumns;
  label: string;
  hint: string;
}> = [
  {
    key: 'reps',
    label: 'Повтори',
    hint: 'кількість або діапазон 8-12',
  },
  {
    key: 'weight',
    label: 'Вага (кг)',
    hint: 'навантаження в кілограмах',
  },
  {
    key: 'duration',
    label: 'Час (сек)',
    hint: 'тривалість у секундах',
  },
  {
    key: 'rpe',
    label: 'RPE',
    hint: 'важкість за шкалою 1–10',
  },
];

export const ColumnConfigButton: React.FC<ColumnConfigButtonProps> = ({
  cols,
  onChange,
  disabled = false,
}) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  const activeCount = countActiveColumns(cols);
  const hasExtra = cols.duration || cols.rpe || !cols.reps || !cols.weight;

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled || !btnRef.current) return;
    haptic.selection();
    const rect = btnRef.current.getBoundingClientRect();
    const menuWidth = 240;
    const estHeight = 224;
    const top =
      rect.bottom + estHeight + 8 > window.innerHeight
        ? Math.max(8, rect.top - estHeight - 6)
        : rect.bottom + 6;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    setMenuPos({ top, left });
  };

  const closeMenu = () => setMenuPos(null);

  const handleToggle = (key: keyof SetColumns) => {
    const currentlyOn = cols[key];
    if (currentlyOn && activeCount <= 1) return;
    haptic.light();
    onChange({ ...cols, [key]: !currentlyOn });
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={handleOpen}
        disabled={disabled}
        title="Налаштувати колонки"
        aria-label="Налаштувати колонки"
        className={`w-7 h-7 flex-shrink-0 rounded-lg border flex items-center justify-center transition ${
          hasExtra
            ? 'bg-surface-elevated border-primary/45 text-primary'
            : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-primary hover:border-outline-strong'
        } ${disabled ? 'opacity-40 cursor-default' : 'cursor-pointer'}`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>

      {menuPos &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] pointer-events-auto"
            onClick={(e) => {
              e.stopPropagation();
              closeMenu();
            }}
          >
            <div
              className="fixed w-60 bg-surface-elevated border border-outline-strong rounded-xl shadow-2xl p-1.5 space-y-1 text-on-surface"
              style={{ top: menuPos.top, left: menuPos.left, animation: 'fadeInScale 0.14s ease-out' }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className="px-2.5 pt-1 pb-0.5 text-[11px] font-medium text-on-surface-subtle">
                Колонки підходів
              </p>
              {COLUMN_ITEMS.map((item) => {
                const isOn = cols[item.key];
                const isLastActive = isOn && activeCount <= 1;
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={isLastActive}
                    onClick={() => handleToggle(item.key)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition ${
                      isOn ? 'bg-surface-card text-on-surface' : 'hover:bg-surface-card/70 text-on-surface-muted'
                    } ${isLastActive ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition ${
                        isOn
                          ? 'bg-primary border-primary text-on-primary'
                          : 'bg-surface border-outline text-transparent'
                      }`}
                    >
                      <Check className="h-3 w-3" strokeWidth={2.5} />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-xs font-semibold leading-tight ${isOn ? 'text-on-surface' : 'text-on-surface-muted'}`}>
                        {item.label}
                      </p>
                      <p className="text-[10px] text-on-surface-subtle leading-tight mt-0.5">{item.hint}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
