import React, { useEffect } from 'react';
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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-slate-950 flex justify-center"
      style={{ zIndex }}
    >
      <div className="w-full max-w-md h-[100dvh] bg-slate-950 text-white flex flex-col tg-safe-top">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-800/80 flex-shrink-0">
          <div className="flex-1 min-w-0">
            {titleNode ? (
              titleNode
            ) : (
              <h2 className="font-bold text-base tracking-wide text-white truncate">
                {title}
              </h2>
            )}
          </div>
          {headerCenter && <div className="flex-shrink-0">{headerCenter}</div>}
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-gray-400 hover:text-white hover:bg-slate-700 transition flex-shrink-0"
            aria-label="Закрити"
          >
            ✕
          </button>
        </div>

        <div
          className="flex-1 overflow-y-auto overscroll-contain"
          style={{ paddingBottom: 'var(--kb-inset, 0px)' }}
        >
          {children}
        </div>

        {footer && (
          <div className="flex-shrink-0 border-t border-slate-800 bg-slate-950/95 backdrop-blur-sm px-4 py-3 tg-safe-bottom">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
