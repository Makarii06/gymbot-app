import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy } from 'lucide-react';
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
        className={`w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center font-mono text-xs font-semibold tabular-nums transition ${
          isWarmup
            ? 'bg-surface-elevated text-on-surface-muted border border-outline-strong'
            : 'bg-surface text-on-surface-muted border border-outline'
        } ${canOpen ? 'hover:text-primary hover:border-outline-strong cursor-pointer' : 'cursor-default opacity-80'}`}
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
              className="fixed w-52 bg-surface-elevated border border-outline-strong rounded-xl shadow-2xl p-1.5 space-y-1 text-on-surface"
              style={{ top: menuPos.top, left: menuPos.left, animation: 'fadeInScale 0.14s ease-out' }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => handleSelectWarmup(false)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-left transition ${
                  !isWarmup
                    ? 'bg-surface-card border-outline-strong text-on-surface'
                    : 'border-transparent hover:bg-surface-card/70 text-on-surface-muted'
                }`}
              >
                <span className="w-6 h-6 rounded-md bg-surface border border-outline flex items-center justify-center text-xs font-mono font-semibold tabular-nums text-on-surface-muted flex-shrink-0">
                  {workIndex || 1}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold leading-tight">Робочий підхід</p>
                </div>
                {!isWarmup && <Check className="h-3.5 w-3.5 text-primary flex-shrink-0" strokeWidth={2.25} />}
              </button>

              <button
                type="button"
                onClick={() => handleSelectWarmup(true)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-left transition ${
                  isWarmup
                    ? 'bg-surface-card border-outline-strong text-on-surface'
                    : 'border-transparent hover:bg-surface-card/70 text-on-surface-muted'
                }`}
              >
                <span className="w-6 h-6 rounded-md bg-surface border border-outline-strong flex items-center justify-center text-xs font-mono font-semibold text-on-surface-muted flex-shrink-0">
                  Р
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold leading-tight">Розминочний</p>
                  <p className="text-[10px] text-on-surface-subtle leading-tight mt-0.5">не йде в статистику</p>
                </div>
                {isWarmup && <Check className="h-3.5 w-3.5 text-primary flex-shrink-0" strokeWidth={2.25} />}
              </button>

              {onDuplicate && (
                <>
                  <div className="h-px bg-outline my-1" />
                  <button
                    type="button"
                    onClick={handleDuplicate}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs text-on-surface-muted hover:bg-surface-card/70 hover:text-on-surface transition"
                  >
                    <span className="w-6 flex items-center justify-center flex-shrink-0">
                      <Copy className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.5} />
                    </span>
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
