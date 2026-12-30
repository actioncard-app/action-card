// Opt-in local App Privacy Lock (4- or 6-digit passcode stored as salted hash + optional iOS Face ID / Touch ID bridge).
// Off by default; never stores plaintext passcodes and never sends anything off the device.
import type { Store } from './limits';

export interface AppLockConfig {
  enabled: boolean;
  algorithm?: 'fb' | 'sha256' | 'pbkdf2-v1';
  failures?: number;
  retryAt?: number;
  unreadable?: boolean;
  digits: 4 | 6;
  salt: string;
  hash: string;
  biometrics: boolean;
  lockOnBackground: boolean;
}

export const RESET_KEY = 'letterscan.reset.v1';
export function resetMarker() {
  try { return localStorage.getItem(RESET_KEY); } catch { return null; }
}

export const APP_LOCK_KEY = 'letterscan.applock.v1';

export function pinChanged(previous: AppLockConfig, next: AppLockConfig): boolean {
  return next.enabled && (!previous.enabled || previous.hash !== next.hash || previous.salt !== next.salt
    || previous.digits !== next.digits || !!previous.unreadable !== !!next.unreadable);
}
const GRACE_MS = 5_000;

const defaultStore = (): Store | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

export const EMPTY_APPLOCK: AppLockConfig = {
  enabled: false,
  digits: 4,
  salt: '',
  hash: '',
  biometrics: false,
  lockOnBackground: true,
};

export function loadAppLock(s: Store | null = defaultStore()): AppLockConfig {
  try {
    if (!s) throw new Error();
    const raw = s.getItem(APP_LOCK_KEY);
    if (raw === null) return { ...EMPTY_APPLOCK };
    const v = JSON.parse(raw);
    if (typeof v.enabled !== 'boolean' || ![4, 6].includes(v.digits)
      || typeof v.biometrics !== 'boolean' || typeof v.lockOnBackground !== 'boolean') throw new Error();
    if (!v.enabled && v.hash === '' && v.salt === '') return { ...EMPTY_APPLOCK };
    if (!v.enabled || typeof v.hash !== 'string' || typeof v.salt !== 'string' || !v.salt
      || !/^(fb:[a-f0-9]{14}|(?:sha256|pbkdf2-v1):[a-f0-9]{64})$/.test(v.hash)
      || [v.retryAt, v.failures].some(n => n !== undefined && (!Number.isSafeInteger(n) || n < 0))) throw new Error();
    const algorithm = v.hash.split(':')[0];
    if (algorithm === 'pbkdf2-v1' && !/^[a-f0-9]{32}$/.test(v.salt)) throw new Error();
    if (v.algorithm !== undefined && v.algorithm !== algorithm) throw new Error();
    return { ...v, algorithm, unreadable: false };
  } catch {
    return { ...EMPTY_APPLOCK, enabled: true, unreadable: true };
  }
}

export function saveAppLock(cfg: AppLockConfig, s: Store | null = defaultStore()): void {
  if (!s || cfg.unreadable) throw new Error('Lock storage unavailable');
  s.setItem(APP_LOCK_KEY, JSON.stringify(cfg));
}

export function isValidPasscode(code: string, digits?: 4 | 6): boolean {
  if (!/^\d+$/.test(code)) return false;
  if (digits) return code.length === digits;
  return code.length === 4 || code.length === 6;
}

function makeSalt(): string {
  return hex(crypto.getRandomValues(new Uint8Array(16)));
}

const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

/** Legacy records only. */
function fallbackHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'fb:' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export async function hashPasscode(code: string, salt: string, algorithm: AppLockConfig['algorithm'] = 'pbkdf2-v1'): Promise<string> {
  const payload = `letterscan-lock-v1:${salt}:${code}`;
  if (algorithm === 'fb') return fallbackHash(payload);
  const encode = (s: string) => new TextEncoder().encode(s);
  const rounds = 100_000;
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      if (algorithm === 'sha256') return 'sha256:' + hex(new Uint8Array(await subtle.digest('SHA-256', encode(payload))));
      const key = await subtle.importKey('raw', encode(code), 'PBKDF2', false, ['deriveBits']);
      const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encode(salt), iterations: rounds }, key, 256);
      return 'pbkdf2-v1:' + hex(new Uint8Array(bits));
    } catch { /* use the same algorithm below */ }
  }
  const { sha256, derivePortable } = await import('./portableHash');
  if (algorithm === 'sha256') return 'sha256:' + hex(sha256(encode(payload)));
  return 'pbkdf2-v1:' + hex(await derivePortable(encode(code), encode(salt), rounds));
}

export async function enableAppLock(
  code: string,
  opts: { biometrics?: boolean; lockOnBackground?: boolean } = {},
  s: Store | null = defaultStore(),
): Promise<AppLockConfig> {
  if (!isValidPasscode(code)) throw new Error('Passcode must be 4 or 6 digits');
  const salt = makeSalt();
  const hash = await hashPasscode(code, salt);
  const cfg: AppLockConfig = {
    enabled: true,
    digits: code.length === 6 ? 6 : 4,
    salt,
    hash, algorithm: 'pbkdf2-v1',
    biometrics: !!opts.biometrics,
    lockOnBackground: opts.lockOnBackground !== false,
  };
  saveAppLock(cfg, s);
  return cfg;
}

export const retryDelay = (failures: number) => Math.min(60_000, 1000 * 2 ** (failures - 1));
let verifying = false;
export async function verifyPasscode(code: string, s: Store | null = defaultStore()): Promise<boolean> {
  const cfg = loadAppLock(s);
  if (verifying || !cfg.enabled || cfg.unreadable || (cfg.retryAt ?? 0) > Date.now() || !isValidPasscode(code, cfg.digits)) return false;
  verifying = true;
  try {
    const ok = await hashPasscode(code, cfg.salt, cfg.algorithm) === cfg.hash;
    if (loadAppLock(s).hash !== cfg.hash) return false;
    const failures = ok ? 0 : (cfg.failures ?? 0) + 1;
    saveAppLock({ ...cfg, failures, retryAt: ok ? 0 : Date.now() + retryDelay(failures) }, s);
    return ok;
  } finally { verifying = false; }
}

export function disableAppLock(s: Store | null = defaultStore()): AppLockConfig {
  const cfg = { ...EMPTY_APPLOCK };
  saveAppLock(cfg, s);
  return cfg;
}

/** Let the lock screen report a failed erase. Only release the PIN after deletion succeeds. */
export async function resetForgottenPin(clearData: () => Promise<void>): Promise<void> {
  await clearData();
  if ('caches' in window) await caches.delete('share-target').catch(() => {});
  try { localStorage.removeItem('actioncard.settings.v1'); } catch { /* ignore */ }
  // Publish before disabling the PIN so a lock event can never reveal a stale tab.
  localStorage.setItem(RESET_KEY, String(Date.now()));
  disableAppLock();
  location.reload();
}

export function updateAppLockOptions(
  patch: Partial<Pick<AppLockConfig, 'biometrics' | 'lockOnBackground'>>,
  s: Store | null = defaultStore(),
): AppLockConfig {
  const cur = loadAppLock(s);
  const next = { ...cur, ...patch };
  saveAppLock(next, s);
  return next;
}

/** Decide whether returning from background should re-lock the app (ignores brief camera/file-picker switches < 5s). */
export function shouldRelockAfterBackground(cfg: AppLockConfig, hiddenAtMs: number | null, nowMs: number): boolean {
  if (!cfg.enabled || !cfg.lockOnBackground || hiddenAtMs === null) return false;
  return nowMs - hiddenAtMs >= GRACE_MS;
}
