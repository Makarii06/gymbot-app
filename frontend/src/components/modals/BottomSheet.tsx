import React from 'react';
import { Drawer } from 'vaul';
import { useTelegramBackButton } from '../../hooks/useTelegram';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  zIndex?: number;
  fullHeight?: boolean;
  headerCenter?: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  children,
  zIndex = 150,
  fullHeight = false,
  headerCenter,
}) => {
  useTelegramBackButton(isOpen, onClose);

  return (
    <Drawer.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      shouldScaleBackground={false}
    >
      <Drawer.Portal>
        <Drawer.Overlay
          className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
          style={{ zIndex }}
        />
        <Drawer.Content
          className={`fixed bottom-0 left-0 right-0 mx-auto w-full max-w-md bg-slate-950 border-t border-slate-800 rounded-t-3xl text-white shadow-2xl flex flex-col outline-none ${
            fullHeight ? 'h-[96dvh]' : 'max-h-[92dvh]'
          }`}
          style={{ zIndex: zIndex + 1 }}
        >
          {/* Бабл-хендл для свайпу вниз */}
          <div className="pt-2.5 pb-1 flex justify-center flex-shrink-0 cursor-grab active:cursor-grabbing">
            <Drawer.Handle className="w-10 h-1.5 rounded-full bg-slate-700" />
          </div>

          {/* Заголовок */}
          <div className="flex items-center gap-2 px-5 pt-1 pb-3 border-b border-slate-800/80 flex-shrink-0">
            <Drawer.Title className="font-bold text-base tracking-wide text-white truncate flex-1">
              {title}
            </Drawer.Title>
            {headerCenter && <div className="flex-shrink-0">{headerCenter}</div>}
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-gray-400 hover:text-white hover:bg-slate-700 transition flex-shrink-0"
              aria-label="Закрити"
            >
              ✕
            </button>
          </div>

          {/* Прокручуваний контент */}
          <div
            className={`flex-1 overflow-y-auto ${
              fullHeight ? 'pb-24' : 'px-5 pt-4 pb-8 space-y-4'
            }`}
            style={{ paddingBottom: 'calc(2rem + var(--kb-inset, 0px))' }}
          >
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
};
