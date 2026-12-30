import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTelegramBackButton } from '../../hooks/useTelegram';

interface FullscreenModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  titleNode?: React.ReactNode;
  children: React.ReactNode;
  zIndex?: number;
  headerCenter?: React.ReactNode;
  footer?: React.ReactNode;
}

export const FullscreenModal: React.FC<FullscreenModalProps> = ({
  isOpen,
  onClose,
  title = '',
  titleNode,
  children,
  zIndex = 100,
  headerCenter,
  footer,
}) => {
  useTelegramBackButton(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const layers = document.querySelectorAll('[data-modal-layer]');
      for (const el of layers) {
        const layerZ = Number(el.getAttribute('data-modal-z'));
        if (Number.isFinite(layerZ) && layerZ > zIndex) {
          return;
        }
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, zIndex]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 bg-surface flex justify-center pointer-events-auto"
      style={{ zIndex }}
      data-modal-layer=""
      data-modal-z={zIndex}
    >
      <div className="w-full max-w-md h-[100dvh] bg-surface text-on-surface flex flex-col tg-safe-top">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-outline bg-surface/95 backdrop-blur-md flex-shrink-0">
          <div className="flex-1 min-w-0">
            {titleNode ? (
              titleNode
            ) : (
              <h2 className="font-semibold text-headline-md-mobile tracking-tight text-on-surface truncate">
                {title}
              </h2>
            )}
          </div>
          {headerCenter && <div className="flex-shrink-0">{headerCenter}</div>}
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 flex items-center justify-center rounded-lg border border-outline bg-surface-elevated text-on-surface-muted hover:text-primary hover:border-outline-strong transition flex-shrink-0"
            aria-label="Закрити"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div
          className="flex-1 overflow-y-auto overscroll-contain"
          style={{ paddingBottom: 'var(--kb-inset, 0px)' }}
        >
          {children}
        </div>

        {footer && (
          <div className="flex-shrink-0 border-t border-outline bg-surface/95 backdrop-blur-md px-4 py-3 tg-safe-bottom">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
