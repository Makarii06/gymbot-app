import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTelegramBackButton } from '../../hooks/useTelegram';

interface MediaLightboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  media: any[]; // [{id, url, media_type}]
  initialIdx?: number;
  zIndex?: number;
}

export const MediaLightboxModal: React.FC<MediaLightboxModalProps> = ({
  isOpen,
  onClose,
  media,
  initialIdx = 0,
  zIndex = 1000,
}) => {
  const [idx, setIdx] = useState(initialIdx);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  useTelegramBackButton(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setIdx(initialIdx);
    }
  }, [isOpen, initialIdx]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(0, i - 1));
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(media.length - 1, i + 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, media.length]);

  if (!isOpen || media.length === 0) return null;

  const safeIdx = Math.min(idx, media.length - 1);
  const current = media[safeIdx];

  const prev = () => setIdx((i) => Math.max(0, i - 1));
  const next = () => setIdx((i) => Math.min(media.length - 1, i + 1));

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = touchStartX.current - e.changedTouches[0].clientX;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    // Свайп вниз — закрити лайтбокс
    if (dy > 75 && dy > Math.abs(dx)) {
      onClose();
      return;
    }
    // Горизонтальний свайп — перемикання медіа
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      dx > 0 ? next() : prev();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black flex flex-col tg-safe-top tg-safe-bottom pointer-events-auto"
      style={{ zIndex }}
      data-modal-layer=""
      data-modal-z={zIndex}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top bar */}
      <div className="flex-shrink-0 flex items-center justify-between px-4 py-3">
        <span className="font-mono text-xs text-on-surface-muted tabular-nums">
          {safeIdx + 1} / {media.length}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="w-10 h-10 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-white hover:bg-black/80 transition"
          aria-label="Закрити"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Media */}
      <div
        className="flex-1 flex items-center justify-center relative overflow-hidden"
        onClick={onClose}
      >
        {current.media_type === 'image' ? (
          <img
            src={current.url}
            alt=""
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-full object-contain select-none"
            draggable={false}
          />
        ) : (
          <video
            src={current.url}
            controls
            autoPlay
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-full"
          />
        )}

        {/* Left / Right arrows */}
        {safeIdx > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              prev();
            }}
            className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 border border-white/15 text-white flex items-center justify-center hover:bg-black/80 transition"
            aria-label="Попереднє медіа"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.75} />
          </button>
        )}
        {safeIdx < media.length - 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              next();
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 border border-white/15 text-white flex items-center justify-center hover:bg-black/80 transition"
            aria-label="Наступне медіа"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Dot indicators */}
      {media.length > 1 && (
        <div className="flex-shrink-0 flex justify-center gap-1.5 py-3">
          {media.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIdx(i)}
              className={`w-2 h-2 rounded-full transition ${
                i === safeIdx ? 'bg-white' : 'bg-white/30'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
};
