import { useEffect, useRef } from 'react';

const getTg = (): any => (window as any).Telegram?.WebApp;

export const haptic = {
  light: () => {
    try {
      getTg()?.HapticFeedback?.impactOccurred('light');
    } catch {
      /* ignore outside Telegram */
    }
  },
  medium: () => {
    try {
      getTg()?.HapticFeedback?.impactOccurred('medium');
    } catch {
      /* ignore */
    }
  },
  success: () => {
    try {
      getTg()?.HapticFeedback?.notificationOccurred('success');
    } catch {
      /* ignore */
    }
  },
  warning: () => {
    try {
      getTg()?.HapticFeedback?.notificationOccurred('warning');
    } catch {
      /* ignore */
    }
  },
  selection: () => {
    try {
      getTg()?.HapticFeedback?.selectionChanged();
    } catch {
      /* ignore */
    }
  },
};

// Стек активних обробників нативної кнопки "Назад" Telegram
const backStack: Array<{ id: symbol; onClose: () => void }> = [];

function syncTelegramBackButton() {
  const tg = getTg();
  if (!tg?.BackButton) return;
  if (backStack.length > 0) {
    tg.BackButton.show();
  } else {
    tg.BackButton.hide();
  }
}

let listenerRegistered = false;
function ensureGlobalBackListener() {
  if (listenerRegistered) return;
  const tg = getTg();
  if (!tg?.BackButton?.onClick) return;
  listenerRegistered = true;
  tg.BackButton.onClick(() => {
    const top = backStack[backStack.length - 1];
    if (top) {
      top.onClose();
    }
  });
}

/**
 * Прив'язує нативну кнопку Back у Telegram до верхньої відкритої модалки.
 */
export function useTelegramBackButton(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    ensureGlobalBackListener();
    const id = Symbol('tg-back');
    const entry = {
      id,
      onClose: () => onCloseRef.current(),
    };
    backStack.push(entry);
    syncTelegramBackButton();

    return () => {
      const idx = backStack.findIndex((item) => item.id === id);
      if (idx !== -1) backStack.splice(idx, 1);
      syncTelegramBackButton();
    };
  }, [isOpen]);
}
