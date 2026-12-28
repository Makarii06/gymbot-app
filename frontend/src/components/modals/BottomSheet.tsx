import React, { useEffect, useRef, useState } from 'react';
import { Drawer } from 'vaul';
import { useTelegramBackButton } from '../../hooks/useTelegram';

let lockedBodyCount = 0;
let previousBodyOverflow = '';

const hasHigherModalLayer = (zIndex: number): boolean => {
  if (typeof document === 'undefined') return false;
  const layers = document.querySelectorAll('[data-modal-layer]');
  for (const el of layers) {
    const layerZ = Number(el.getAttribute('data-modal-z'));
    if (Number.isFinite(layerZ) && layerZ > zIndex) {
      return true;
    }
  }
  return false;
};

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  titleNode?: React.ReactNode;
  headerContent?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  zIndex?: number;
  fullHeight?: boolean;
  expandable?: boolean;
  headerCenter?: React.ReactNode;
  hideCloseButton?: boolean;
  onRequestClose?: () => void;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title = '',
  titleNode,
  headerContent,
  children,
  footer,
  zIndex = 150,
  fullHeight = false,
  expandable = false,
  headerCenter,
  hideCloseButton = false,
  onRequestClose,
}) => {
  const closeHandler = onRequestClose || onClose;
  useTelegramBackButton(isOpen, closeHandler);

  const [isExpanded, setIsExpanded] = useState(false);
  const swipeStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setIsExpanded(false);
      return;
    }
    if (lockedBodyCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    lockedBodyCount += 1;
    return () => {
      lockedBodyCount = Math.max(0, lockedBodyCount - 1);
      if (lockedBodyCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [isOpen]);

  const safeTopHeight =
    'calc(96dvh - var(--tg-safe-area-inset-top, 0px) - var(--tg-content-safe-area-inset-top, 0px))';
  const safeTopMaxHeight =
    'calc(100dvh - var(--tg-safe-area-inset-top, 0px) - var(--tg-content-safe-area-inset-top, 0px) - 12px)';

  const expandedNow = fullHeight || isExpanded;

  const sizeStyle: React.CSSProperties = expandedNow
    ? { height: safeTopHeight, maxHeight: safeTopMaxHeight }
    : expandable
    ? { height: '62dvh', maxHeight: '62dvh' }
    : {};

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    if (!expandable) return;
    swipeStartYRef.current = e.touches[0].clientY;
  };

  const handleHeaderTouchEnd = (e: React.TouchEvent) => {
    if (!expandable || swipeStartYRef.current === null) return;
    const deltaUp = swipeStartYRef.current - e.changedTouches[0].clientY;
    swipeStartYRef.current = null;
    if (deltaUp > 28 && !isExpanded) {
      setIsExpanded(true);
    }
  };

  const handleToggleExpand = () => {
    if (!expandable) return;
    setIsExpanded((v) => !v);
  };

  return (
    <Drawer.Root
      open={isOpen}
      modal={false}
      repositionInputs={false}
      onOpenChange={(open) => {
        if (!open) closeHandler();
      }}
      shouldScaleBackground={false}
    >
      <Drawer.Portal>
        {isOpen && (
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity pointer-events-auto"
            style={{ zIndex }}
            onClick={closeHandler}
            aria-hidden="true"
          />
        )}
        <Drawer.Content
          aria-describedby={undefined}
          data-modal-layer=""
          data-modal-z={zIndex}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (hasHigherModalLayer(zIndex)) {
              e.preventDefault();
            }
          }}
          className={`fixed bottom-0 left-0 right-0 mx-auto w-full max-w-md bg-slate-950 border-t border-slate-800 rounded-t-3xl text-white shadow-2xl flex flex-col outline-none pointer-events-auto ${
            expandable ? 'transition-[height,max-height] duration-300 ease-out' : ''
          } ${fullHeight || expandable ? '' : 'max-h-[92dvh]'}`}
          style={{
            zIndex: zIndex + 1,
            ...sizeStyle,
          }}
        >
          {/* Бабл-хендл для свайпу вниз / розгортання */}
          <div
            className="pt-2.5 pb-1.5 flex justify-center flex-shrink-0 cursor-grab active:cursor-grabbing"
            onTouchStart={handleHeaderTouchStart}
            onTouchEnd={handleHeaderTouchEnd}
            onClick={expandable ? handleToggleExpand : undefined}
          >
            <Drawer.Handle preventCycle={expandable} className="w-10 h-1.5 rounded-full bg-slate-700" />
          </div>

          {/* Заголовок */}
          {headerContent ? (
            <div
              className="px-4 pt-0.5 pb-3 border-b border-slate-800/80 flex-shrink-0"
              onTouchStart={handleHeaderTouchStart}
              onTouchEnd={handleHeaderTouchEnd}
            >
              <Drawer.Title className="sr-only">{title || 'Деталі'}</Drawer.Title>
              {headerContent}
            </div>
          ) : (
            <div
              className="flex items-center gap-2 px-5 pt-0.5 pb-3 border-b border-slate-800/80 flex-shrink-0"
              onTouchStart={handleHeaderTouchStart}
              onTouchEnd={handleHeaderTouchEnd}
            >
              {titleNode ? (
                <>
                  <Drawer.Title className="sr-only">{title || 'Деталі'}</Drawer.Title>
                  <div className="flex-1 min-w-0">{titleNode}</div>
                </>
              ) : (
                <Drawer.Title className="font-bold text-base tracking-wide text-white truncate flex-1">
                  {title}
                </Drawer.Title>
              )}
              {headerCenter && <div className="flex-shrink-0">{headerCenter}</div>}
              {expandable && (
                <button
                  type="button"
                  onClick={handleToggleExpand}
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-gray-400 hover:text-white hover:bg-slate-700 transition flex-shrink-0"
                  aria-label={isExpanded ? 'Згорнути' : 'Розгорнути'}
                  title={isExpanded ? 'Згорнути' : 'Розгорнути'}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    {isExpanded ? (
                      <path
                        d="M4 10L8 6L12 10"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        transform="rotate(180 8 8)"
                      />
                    ) : (
                      <path
                        d="M4 10L8 6L12 10"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                </button>
              )}
              {!hideCloseButton && (
                <button
                  onClick={closeHandler}
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-gray-400 hover:text-white hover:bg-slate-700 transition flex-shrink-0"
                  aria-label="Закрити"
                >
                  ✕
                </button>
              )}
            </div>
          )}

          {/* Прокручуваний контент */}
          <div
            className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${
              fullHeight ? '' : expandable ? 'px-5 pt-4 flex flex-col' : 'px-5 pt-4 space-y-4'
            }`}
            style={{
              paddingBottom: footer
                ? 'var(--kb-inset, 0px)'
                : fullHeight
                ? 'calc(2rem + var(--kb-inset, 0px) + var(--tg-safe-area-inset-bottom, 0px))'
                : 'calc(2rem + var(--kb-inset, 0px))',
            }}
          >
            {children}
          </div>

          {footer && (
            <div className="flex-shrink-0 border-t border-slate-800 bg-slate-950/95 backdrop-blur-sm px-4 py-3 tg-safe-bottom">
              {footer}
            </div>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
};
