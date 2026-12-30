import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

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
                ? 'bg-surface-elevated/95 border-danger/40 text-on-surface'
                : item.kind === 'success'
                ? 'bg-surface-elevated/95 border-success/35 text-on-surface'
                : 'bg-surface-elevated/95 border-outline-strong text-on-surface';
            const icon =
              item.kind === 'error' ? (
                <AlertCircle className="h-4 w-4 text-danger flex-shrink-0" strokeWidth={1.75} />
              ) : item.kind === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-success flex-shrink-0" strokeWidth={1.75} />
              ) : (
                <Info className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.75} />
              );
            return (
              <div
                key={item.id}
                onClick={() => {
                  toastItems = toastItems.filter((t) => t.id !== item.id);
                  emitToasts();
                }}
                className={`pointer-events-auto max-w-sm w-full px-3.5 py-2.5 rounded-xl border backdrop-blur-md shadow-2xl flex items-center gap-2.5 text-xs font-medium cursor-pointer transition ${styleClass}`}
              >
                {icon}
                <span className="flex-1 min-w-0 break-words leading-snug">{item.message}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirm dialog */}
      {confirmReq && (
        <div
          className="fixed inset-0 z-[9998] bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4 pointer-events-auto"
          data-modal-layer=""
          data-modal-z={9998}
          onClick={() => resolveCurrentConfirm(false)}
        >
          <div
            className="w-full max-w-xs bg-surface-card border border-outline rounded-2xl p-5 shadow-2xl space-y-4 text-on-surface"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-on-surface leading-snug">
                {confirmReq.title}
              </h3>
              {confirmReq.message && (
                <p className="text-xs text-on-surface-muted leading-relaxed">
                  {confirmReq.message}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => resolveCurrentConfirm(false)}
                className="flex-1 py-2.5 rounded-xl border border-outline bg-surface-elevated hover:border-outline-strong text-xs font-semibold text-on-surface transition"
              >
                {confirmReq.cancelLabel || 'Скасувати'}
              </button>
              <button
                type="button"
                onClick={() => resolveCurrentConfirm(true)}
                className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition ${
                  confirmReq.danger
                    ? 'border border-danger/35 bg-danger/12 text-danger hover:bg-danger/20'
                    : 'bg-primary text-on-primary hover:opacity-90'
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
