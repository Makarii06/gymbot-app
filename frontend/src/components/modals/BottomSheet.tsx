import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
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
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px] transition-opacity pointer-events-auto"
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
          className={`fixed bottom-0 left-0 right-0 mx-auto w-full max-w-md bg-surface-card border-t border-outline rounded-t-2xl text-on-surface shadow-2xl flex flex-col outline-none pointer-events-auto ${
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
            <Drawer.Handle preventCycle={expandable} className="w-10 h-1 rounded-full bg-outline-strong" />
          </div>

          {/* Заголовок */}
          {headerContent ? (
            <div
              className="px-4 pt-0.5 pb-3 border-b border-outline flex-shrink-0"
              onTouchStart={handleHeaderTouchStart}
              onTouchEnd={handleHeaderTouchEnd}
            >
              <Drawer.Title className="sr-only">{title || 'Деталі'}</Drawer.Title>
              {headerContent}
            </div>
          ) : (
            <div
              className="flex items-center gap-2 px-5 pt-0.5 pb-3 border-b border-outline flex-shrink-0"
              onTouchStart={handleHeaderTouchStart}
              onTouchEnd={handleHeaderTouchEnd}
            >
              {titleNode ? (
                <>
                  <Drawer.Title className="sr-only">{title || 'Деталі'}</Drawer.Title>
                  <div className="flex-1 min-w-0">{titleNode}</div>
                </>
              ) : (
                <Drawer.Title className="font-semibold text-headline-md-mobile tracking-tight text-on-surface truncate flex-1">
                  {title}
                </Drawer.Title>
              )}
              {headerCenter && <div className="flex-shrink-0">{headerCenter}</div>}
              {expandable && (
                <button
                  type="button"
                  onClick={handleToggleExpand}
                  className="h-8 w-8 flex items-center justify-center rounded-lg border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong transition flex-shrink-0"
                  aria-label={isExpanded ? 'Згорнути' : 'Розгорнути'}
                  title={isExpanded ? 'Згорнути' : 'Розгорнути'}
                >
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              )}
              {!hideCloseButton && (
                <button
                  type="button"
                  onClick={closeHandler}
                  className="h-8 w-8 flex items-center justify-center rounded-lg border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong transition flex-shrink-0"
                  aria-label="Закрити"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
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
            <div className="flex-shrink-0 border-t border-outline bg-surface-card/95 backdrop-blur-md px-4 py-3 tg-safe-bottom">
              {footer}
            </div>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
};
