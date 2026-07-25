import React from 'react';

interface PopupModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  zIndex?: number;
}

export const PopupModal: React.FC<PopupModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  zIndex = 150,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-end justify-center p-0 backdrop-blur-sm"
      style={{ zIndex }}
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-700/50 rounded-t-3xl w-full max-w-md text-white shadow-2xl flex flex-col"
        style={{
          animation: 'slideUp 0.25s ease-out',
          maxHeight: '92dvh',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky header */}
        <div className="flex justify-between items-center px-6 pt-5 pb-3 flex-shrink-0">
          <h3 className="font-bold text-base text-white">{title}</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-gray-400 hover:text-white hover:bg-slate-700 transition flex-shrink-0"
          >
            ✕
          </button>
        </div>
        {/* Scrollable content */}
        <div className="overflow-y-auto px-6 pb-8 space-y-4 flex-1">
          {children}
        </div>
      </div>
    </div>
  );
};
