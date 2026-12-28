import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { haptic } from '../../hooks/useTelegram';

interface SetIndexBadgeProps {
  isWarmup: boolean;
  workIndex: number;
  disabled?: boolean;
  saving?: boolean;
  onSetWarmup?: (nextWarmup: boolean) => void;
  onDuplicate?: () => void;
}

export const SetIndexBadge: React.FC<SetIndexBadgeProps> = ({
  isWarmup,
  workIndex,
  disabled = false,
  saving = false,
  onSetWarmup,
  onDuplicate,
}) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  const canOpen = !disabled && !!onSetWarmup;

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canOpen || saving || !btnRef.current) return;
    haptic.selection();
    const rect = btnRef.current.getBoundingClientRect();
    const menuWidth = 208;
    const estHeight = onDuplicate ? 148 : 104;
    const top =
      rect.bottom + estHeight + 8 > window.innerHeight
        ? Math.max(8, rect.top - estHeight - 6)
        : rect.bottom + 6;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    setMenuPos({ top, left });
  };

  const closeMenu = () => setMenuPos(null);

  const handleSelectWarmup = (nextWarmup: boolean) => {
    closeMenu();
    if (nextWarmup === isWarmup || !onSetWarmup) return;
    haptic.light();
    onSetWarmup(nextWarmup);
  };

  const handleDuplicate = () => {
    closeMenu();
    haptic.light();
    onDuplicate?.();
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={handleOpen}
        disabled={saving || !canOpen}
        title={isWarmup ? 'Розминочний підхід (натисніть щоб змінити)' : 'Робочий підхід (натисніть щоб змінити)'}
        className={`w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center text-xs font-bold transition ${
          isWarmup
            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
            : 'bg-slate-800/80 text-gray-400 border border-slate-700/60 font-mono'
        } ${canOpen ? 'hover:text-white hover:border-slate-500 cursor-pointer' : 'cursor-default opacity-80'}`}
      >
        {saving ? (
          <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : isWarmup ? (
          'Р'
        ) : (
          workIndex
        )}
      </button>

      {menuPos &&
        createPortal(
          <div className="fixed inset-0 z-[9999] pointer-events-auto" onClick={closeMenu}>
            <div
              className="fixed w-52 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-1.5 space-y-1 text-white"
              style={{ top: menuPos.top, left: menuPos.left, animation: 'fadeInScale 0.14s ease-out' }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => handleSelectWarmup(false)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition ${
                  !isWarmup ? 'bg-blue-600/20 text-white' : 'hover:bg-slate-800 text-gray-300'
                }`}
              >
                <span className="w-6 h-6 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-mono font-bold text-gray-300 flex-shrink-0">
                  {workIndex || 1}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold leading-tight">Робочий підхід</p>
                </div>
                {!isWarmup && <span className="text-blue-400 text-xs font-bold">✓</span>}
              </button>

              <button
                type="button"
                onClick={() => handleSelectWarmup(true)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition ${
                  isWarmup ? 'bg-amber-500/15 text-amber-200' : 'hover:bg-slate-800 text-gray-300'
                }`}
              >
                <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-xs font-bold text-amber-300 flex-shrink-0">
                  Р
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold leading-tight">Розминочний</p>
                  <p className="text-[10px] text-gray-500 leading-tight mt-0.5">не йде в статистику</p>
                </div>
                {isWarmup && <span className="text-amber-300 text-xs font-bold">✓</span>}
              </button>

              {onDuplicate && (
                <>
                  <div className="h-px bg-slate-800 my-1" />
                  <button
                    type="button"
                    onClick={handleDuplicate}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs text-gray-300 hover:bg-slate-800 hover:text-white transition"
                  >
                    <span className="w-6 text-center text-sm flex-shrink-0">⧉</span>
                    <span className="font-medium">Дублювати підхід</span>
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
