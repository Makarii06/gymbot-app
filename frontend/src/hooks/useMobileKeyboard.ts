import { useEffect } from 'react';

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
]);

function isTextInput(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function findScrollableParent(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight + 2
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function scrollActiveInputIntoView(): void {
  const el = document.activeElement;
  if (!isTextInput(el)) return;

  const vv = window.visualViewport;
  const vpTop = (vv?.offsetTop ?? 0) + 64;
  const vpBottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - 24;
  const rect = el.getBoundingClientRect();

  // Якщо поле вже повністю видиме у безпечній зоні — не прокручуємо (верхні поля лишаються на місці)
  if (rect.top >= vpTop && rect.bottom <= vpBottom) return;

  const desiredTop = vpTop + (vpBottom - vpTop) * 0.45;
  const delta = rect.top - desiredTop;

  const scrollParent = findScrollableParent(el);
  if (scrollParent) {
    scrollParent.scrollBy({ top: delta, behavior: 'smooth' });
  } else {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

/**
 * 1) Відстежує висоту екранної клавіатури через VisualViewport і задає CSS-змінну --kb-inset.
 * 2) При фокусі на полі, перекритому клавіатурою/шапкою, плавно прокручує його у видиму зону.
 * 3) При ручному вертикальному скролі (touchmove) ховає клавіатуру (blur), не чіпаючи програмний скрол.
 */
export function useMobileKeyboard(): void {
  useEffect(() => {
    const timers: number[] = [];
    const clearTimers = () => {
      while (timers.length > 0) {
        const id = timers.pop();
        if (id !== undefined) window.clearTimeout(id);
      }
    };

    const scheduleScrollCheck = () => {
      clearTimers();
      timers.push(window.setTimeout(scrollActiveInputIntoView, 140));
      timers.push(window.setTimeout(scrollActiveInputIntoView, 340));
    };

    const updateKeyboardInset = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const kbHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty(
        '--kb-inset',
        kbHeight > 80 ? `${Math.round(kbHeight)}px` : '0px'
      );
      if (kbHeight > 80 && isTextInput(document.activeElement)) {
        scrollActiveInputIntoView();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isTextInput(e.target as Element | null)) {
        scheduleScrollCheck();
      }
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!isTextInput(document.activeElement)) {
          const vv = window.visualViewport;
          if (!vv || window.innerHeight - vv.height - vv.offsetTop <= 80) {
            document.documentElement.style.setProperty('--kb-inset', '0px');
          }
        }
      }, 120);
    };

    let touchStartY = 0;
    let touchStartTarget: Node | null = null;
    let touchMoved = false;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      touchStartY = e.touches[0].clientY;
      touchStartTarget = e.target as Node | null;
      touchMoved = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (touchMoved || e.touches.length !== 1) return;
      const dy = Math.abs(e.touches[0].clientY - touchStartY);
      if (dy <= 14) return;
      touchMoved = true;

      const active = document.activeElement;
      if (!isTextInput(active)) return;

      // Дозволяємо прокручувати текст усередині багаторядкового textarea без закриття клавіатури
      if (
        active.tagName === 'TEXTAREA' &&
        active.scrollHeight > active.clientHeight + 2 &&
        touchStartTarget &&
        active.contains(touchStartTarget)
      ) {
        return;
      }

      active.blur();
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateKeyboardInset);
    vv?.addEventListener('scroll', updateKeyboardInset);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });

    return () => {
      clearTimers();
      vv?.removeEventListener('resize', updateKeyboardInset);
      vv?.removeEventListener('scroll', updateKeyboardInset);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.documentElement.style.setProperty('--kb-inset', '0px');
    };
  }, []);
}
