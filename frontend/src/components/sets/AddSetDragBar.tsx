import React, { useRef, useState } from 'react';
import { haptic } from '../../hooks/useTelegram';
import { countActiveColumns, SetColumns } from '../../utils/format';

interface AddSetDragBarProps {
  onAddSets: (count: number) => Promise<void> | void;
  previewReps?: string;
  previewWeight?: string;
  previewDur?: string;
  previewRpe?: string;
  cols: SetColumns;
  nextWorkIndex: number;
  hasExistingSets: boolean;
  adding?: boolean;
}

const DRAG_THRESHOLD_PX = 14;
const STEP_PX = 34;
const MAX_COUNT = 8;

const pluralSets = (n: number): string => {
  if (n === 1) return 'підхід';
  if (n >= 2 && n <= 4) return 'підходи';
  return 'підходів';
};

export const AddSetDragBar: React.FC<AddSetDragBarProps> = ({
  onAddSets,
  previewReps,
  previewWeight,
  previewDur,
  previewRpe,
  cols,
  nextWorkIndex,
  hasExistingSets,
  adding = false,
}) => {
  const activeColCount = countActiveColumns(cols);
  const compactExtraClass = activeColCount >= 3 ? 'w-12 flex-shrink-0' : 'flex-1 min-w-0';
  const [dragCount, setDragCount] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [crossedThreshold, setCrossedThreshold] = useState(false);

  const startYRef = useRef(0);
  const crossedRef = useRef(false);
  const dragCountRef = useRef(0);
  const activePointerIdRef = useRef<number | null>(null);

  const resetDragState = () => {
    activePointerIdRef.current = null;
    crossedRef.current = false;
    dragCountRef.current = 0;
    setIsDragging(false);
    setCrossedThreshold(false);
    setDragCount(0);
  };

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (adding || e.button > 0) return;
    startYRef.current = e.clientY;
    crossedRef.current = false;
    dragCountRef.current = 0;
    activePointerIdRef.current = e.pointerId;
    setIsDragging(true);
    setCrossedThreshold(false);
    setDragCount(0);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    const dy = e.clientY - startYRef.current;

    if (dy >= DRAG_THRESHOLD_PX) {
      crossedRef.current = true;
      setCrossedThreshold(true);
      const next = Math.min(MAX_COUNT, Math.floor((dy - DRAG_THRESHOLD_PX) / STEP_PX) + 1);
      if (next !== dragCountRef.current) {
        dragCountRef.current = next;
        setDragCount(next);
        haptic.selection();
      }
    } else if (crossedRef.current) {
      if (dragCountRef.current !== 0) {
        dragCountRef.current = 0;
        setDragCount(0);
      }
    }
  };

  const handleDragPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const count = dragCountRef.current;
    resetDragState();
    if (!adding && count > 0) {
      haptic.success();
      onAddSets(count);
    }
  };

  const handleDragPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    resetDragState();
  };

  const handleCenterClick = () => {
    if (adding || isDragging) return;
    haptic.light();
    onAddSets(1);
  };

  const dragHandleClass = `w-11 flex-shrink-0 rounded-xl border select-none flex items-center justify-center text-xs transition ${
    adding
      ? 'bg-slate-800/40 border-slate-800 text-gray-600 cursor-wait'
      : isDragging
      ? 'bg-blue-600/25 border-blue-500/60 text-blue-300 cursor-ns-resize'
      : 'bg-slate-900/60 border-dashed border-slate-700/80 text-gray-500 hover:text-blue-400 hover:border-blue-500/50 cursor-ns-resize'
  }`;

  return (
    <div className="space-y-1" data-vaul-no-drag>
      <div className="flex items-stretch gap-1.5">
        {/* Ліва вузька зона перетягування */}
        {hasExistingSets && (
          <div
            role="button"
            tabIndex={-1}
            data-vaul-no-drag
            aria-label="Потягніть вниз щоб додати кілька підходів"
            title="Потягніть вниз щоб додати кілька підходів"
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={handleDragPointerUp}
            onPointerCancel={handleDragPointerCancel}
            style={{ touchAction: 'none' }}
            className={dragHandleClass}
          >
            ↕
          </div>
        )}

        {/* Широка центральна кнопка — тільки клік, вільний скрол */}
        <button
          type="button"
          onClick={handleCenterClick}
          disabled={adding}
          className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 transition select-none ${
            adding
              ? 'bg-slate-800/60 border-slate-700 text-gray-500 cursor-wait'
              : dragCount > 0
              ? 'bg-blue-600/20 border-blue-500/60 text-blue-300'
              : crossedThreshold
              ? 'bg-slate-800/60 border-slate-700 text-gray-400'
              : 'bg-transparent border-dashed border-slate-700/80 text-gray-400 hover:text-blue-400 hover:border-blue-500/50 hover:bg-blue-900/10'
          }`}
        >
          {adding ? (
            <>
              <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
              <span>Додавання...</span>
            </>
          ) : dragCount > 0 ? (
            <span>
              + Додати {dragCount} {pluralSets(dragCount)}
            </span>
          ) : crossedThreshold ? (
            <span>Відпустіть для скасування</span>
          ) : (
            <>
              <span className="text-base leading-none">+</span>
              <span>підхід</span>
            </>
          )}
        </button>

        {/* Права вузька зона перетягування */}
        {hasExistingSets && (
          <div
            role="button"
            tabIndex={-1}
            data-vaul-no-drag
            aria-label="Потягніть вниз щоб додати кілька підходів"
            title="Потягніть вниз щоб додати кілька підходів"
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={handleDragPointerUp}
            onPointerCancel={handleDragPointerCancel}
            style={{ touchAction: 'none' }}
            className={dragHandleClass}
          >
            ↕
          </div>
        )}
      </div>

      {dragCount > 0 && (
        <div className="space-y-1 pointer-events-none">
          {Array.from({ length: dragCount }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl border border-dashed border-blue-500/40 bg-blue-950/25 text-xs text-blue-300/80"
            >
              <span className="w-7 text-center font-mono font-bold text-blue-400/90 flex-shrink-0">
                {nextWorkIndex + i}
              </span>
              {cols.reps && (
                <span className="flex-1 min-w-0 text-center">{previewReps || 'повт'}</span>
              )}
              {cols.reps && cols.weight && (
                <span className="text-blue-400/40 text-xs flex-shrink-0 w-3 text-center">×</span>
              )}
              {cols.weight && (
                <span className="flex-1 min-w-0 text-center">{previewWeight || 'кг'}</span>
              )}
              {cols.duration && (
                <span className={`${compactExtraClass} text-center text-cyan-300/80`}>
                  {previewDur || 'с'}
                </span>
              )}
              {cols.rpe && (
                <span className={`${compactExtraClass} text-center text-violet-300/80`}>
                  {previewRpe || 'RPE'}
                </span>
              )}
              <span className="w-7 flex-shrink-0" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
