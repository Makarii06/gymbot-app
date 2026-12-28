import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  accent: string;
}> = [
  {
    key: 'reps',
    label: 'Повтори',
    hint: 'кількість або діапазон 8-12',
    accent: 'text-blue-400',
  },
  {
    key: 'weight',
    label: 'Вага (кг)',
    hint: 'навантаження в кілограмах',
    accent: 'text-emerald-400',
  },
  {
    key: 'duration',
    label: 'Час (сек)',
    hint: 'тривалість у секундах',
    accent: 'text-cyan-400',
  },
  {
    key: 'rpe',
    label: 'RPE',
    hint: 'важкість за шкалою 1–10',
    accent: 'text-violet-400',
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
            ? 'bg-violet-500/15 text-violet-300 border-violet-500/35 hover:bg-violet-500/25'
            : 'bg-slate-800 text-gray-400 border-slate-700 hover:text-gray-200 hover:border-slate-600'
        } ${disabled ? 'opacity-40 cursor-default' : 'cursor-pointer'}`}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <rect x="2" y="2.5" width="3" height="11" rx="0.8" stroke="currentColor" strokeWidth="1.4" />
          <rect x="6.5" y="2.5" width="3" height="11" rx="0.8" stroke="currentColor" strokeWidth="1.4" />
          <rect x="11" y="2.5" width="3" height="11" rx="0.8" stroke="currentColor" strokeWidth="1.4" />
        </svg>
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
              className="fixed w-60 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-1.5 space-y-1 text-white"
              style={{ top: menuPos.top, left: menuPos.left, animation: 'fadeInScale 0.14s ease-out' }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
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
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition ${
                      isOn ? 'bg-slate-800/90 text-white' : 'hover:bg-slate-800/60 text-gray-400'
                    } ${isLastActive ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center text-xs font-bold flex-shrink-0 transition ${
                        isOn
                          ? 'bg-blue-600/25 border-blue-500/50 text-blue-300'
                          : 'bg-slate-900 border-slate-700 text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-xs font-semibold leading-tight ${isOn ? item.accent : 'text-gray-300'}`}>
                        {item.label}
                      </p>
                      <p className="text-[10px] text-gray-500 leading-tight mt-0.5">{item.hint}</p>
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
