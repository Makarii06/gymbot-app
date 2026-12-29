import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

type ToastListener = (items: ToastItem[]) => void;
type ConfirmListener = (req: ConfirmRequest | null) => void;

let nextToastId = 1;
let toastItems: ToastItem[] = [];
let toastListeners: ToastListener[] = [];
let confirmQueue: ConfirmRequest[] = [];
let confirmListeners: ConfirmListener[] = [];

const emitToasts = () => {
  const snapshot = [...toastItems];
  toastListeners.forEach((fn) => fn(snapshot));
};

const emitConfirm = () => {
  const head = confirmQueue[0] || null;
  confirmListeners.forEach((fn) => fn(head));
};

const pushToast = (kind: ToastKind, message: string, durationMs = 2800) => {
  const id = nextToastId++;
  toastItems = [...toastItems, { id, kind, message }];
  emitToasts();
  window.setTimeout(() => {
    toastItems = toastItems.filter((t) => t.id !== id);
    emitToasts();
  }, durationMs);
};

export const toast = {
  success: (message: string) => pushToast('success', message),
  error: (message: string) => pushToast('error', message, 3600),
  info: (message: string) => pushToast('info', message),
};

export const confirmAction = (options: ConfirmOptions): Promise<boolean> => {
  return new Promise((resolve) => {
    confirmQueue = [...confirmQueue, { ...options, resolve }];
    emitConfirm();
  });
};

const resolveCurrentConfirm = (value: boolean) => {
  const [current, ...rest] = confirmQueue;
  confirmQueue = rest;
  emitConfirm();
  current?.resolve(value);
};

export const ToastViewport: React.FC = () => {
  const [items, setItems] = useState<ToastItem[]>(toastItems);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(confirmQueue[0] || null);

  useEffect(() => {
    toastListeners.push(setItems);
    confirmListeners.push(setConfirmReq);
    return () => {
      toastListeners = toastListeners.filter((fn) => fn !== setItems);
      confirmListeners = confirmListeners.filter((fn) => fn !== setConfirmReq);
    };
  }, []);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      {/* Toasts */}
      {items.length > 0 && (
        <div
          className="fixed top-3 left-0 right-0 z-[9999] flex flex-col items-center gap-2 px-4 pointer-events-none tg-safe-top"
          aria-live="polite"
        >
          {items.map((item) => {
            const styleClass =
              item.kind === 'error'
                ? 'bg-red-950/95 border-red-500/50 text-red-100'
                : item.kind === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                : 'bg-slate-900/95 border-slate-700 text-slate-100';
            const icon = item.kind === 'error' ? '⚠️' : item.kind === 'success' ? '✓' : 'ℹ️';
            return (
              <div
                key={item.id}
                onClick={() => {
                  toastItems = toastItems.filter((t) => t.id !== item.id);
                  emitToasts();
                }}
                className={`pointer-events-auto max-w-sm w-full px-4 py-2.5 rounded-2xl border backdrop-blur-md shadow-2xl flex items-center gap-2.5 text-xs font-semibold cursor-pointer transition ${styleClass}`}
              >
                <span className="flex-shrink-0">{icon}</span>
                <span className="flex-1 min-w-0 break-words leading-snug">{item.message}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirm dialog */}
      {confirmReq && (
        <div
          className="fixed inset-0 z-[9998] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto"
          data-modal-layer=""
          data-modal-z={9998}
          onClick={() => resolveCurrentConfirm(false)}
        >
          <div
            className="w-full max-w-xs bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-white leading-snug">{confirmReq.title}</h3>
              {confirmReq.message && (
                <p className="text-xs text-gray-400 leading-relaxed">{confirmReq.message}</p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => resolveCurrentConfirm(false)}
                className="flex-1 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-gray-200 transition"
              >
                {confirmReq.cancelLabel || 'Скасувати'}
              </button>
              <button
                type="button"
                onClick={() => resolveCurrentConfirm(true)}
                className={`flex-1 py-2.5 rounded-2xl text-xs font-bold text-white transition ${
                  confirmReq.danger
                    ? 'bg-red-600 hover:bg-red-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {confirmReq.confirmLabel || 'Підтвердити'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
};
