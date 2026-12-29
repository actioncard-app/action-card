import { useLayoutEffect } from 'react';

// Editors can overlap. Recheck after the React commit so App can first start saving
// the latest card to session storage, even when the last editor just closed.
let blockers = 0;
function blockReload() {
  blockers++;
  return () => {
    blockers--;
    if (!blockers) queueMicrotask(idleNow);
  };
}

export function useUpdateBlocker(active: boolean) {
  useLayoutEffect(() => active ? blockReload() : undefined, [active]);
}

/** Writes must finish even if the user leaves the screen that started them. */
export async function duringWrite<T>(work: () => Promise<T>): Promise<T> {
  const release = blockReload();
  try { return await work(); } finally { release(); }
}

let pending = false;
let isBusy: () => boolean = () => false;
const tryReload = () => {
  if (!pending || blockers || isBusy()) return;
  try { sessionStorage.setItem(UPDATE_RELOAD, '1'); } catch { return; }
  pending = false;
  window.location.reload();
};
/** Set just before an app-update reload, so only that reload reopens the card that was open. */
export const UPDATE_RELOAD = 'letterscan-update-reload';

export function onNeedReload() { pending = true; tryReload(); }
export function setBusyCheck(fn: () => boolean) { isBusy = fn; }
/** Call when the app becomes idle (e.g. OCR finished). */
export function idleNow() { tryReload(); }
export const updatePending = () => pending;
