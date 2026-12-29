import { useLayoutEffect, useRef } from 'react';

/** Keep keyboard focus in the dialog, including on WebKit versions without inert. */
export function useModalFocus(onDismiss: () => void, focusFirst = false) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);
  useLayoutEffect(() => { dismiss.current = onDismiss; }, [onDismiss]);

  useLayoutEffect(() => {
    const modal = ref.current!;
    const previous = document.activeElement;
    const controls = () => Array.from(modal.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]',
    )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
    const focusInitial = () => (focusFirst ? controls()[0] ?? modal : modal).focus();
    const contain = (event: FocusEvent) => {
      if (!modal.contains(event.target as Node)) focusInitial();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss.current();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        // Purchases can disable or replace controls while the dialog is open.
        const items = controls();
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = event.shiftKey ? (index <= 0 ? items.length - 1 : index - 1) : index + 1;
        (items[next] ?? items[0] ?? modal).focus();
      }
    };
    focusInitial();
    document.addEventListener('focusin', contain);
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('focusin', contain);
      document.removeEventListener('keydown', keydown);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [focusFirst]);
  return ref;
}
