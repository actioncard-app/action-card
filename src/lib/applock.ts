// Opt-in local App Privacy Lock (4- or 6-digit passcode stored as salted hash + optional iOS Face ID / Touch ID bridge).
// Off by default; never stores plaintext passcodes and never sends anything off the device.
import type { Store } from './limits';

export interface AppLockConfig {
  enabled: boolean;
  digits: 4 | 6;
  salt: string;
  hash: string;
  biometrics: boolean;
  lockOnBackground: boolean;
}

const KEY = 'letterscan.applock.v1';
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
    const raw = s?.getItem(KEY);
    if (!raw) return { ...EMPTY_APPLOCK };
    const v = JSON.parse(raw) as Partial<AppLockConfig>;
    if (!v || typeof v.enabled !== 'boolean') return { ...EMPTY_APPLOCK };
    return {
      enabled: v.enabled && !!v.hash && !!v.salt,
      digits: v.digits === 6 ? 6 : 4,
      salt: typeof v.salt === 'string' ? v.salt : '',
      hash: typeof v.hash === 'string' ? v.hash : '',
      biometrics: !!v.biometrics,
      lockOnBackground: v.lockOnBackground !== false,
    };
  } catch {
    return { ...EMPTY_APPLOCK };
  }
}

export function saveAppLock(cfg: AppLockConfig, s: Store | null = defaultStore()): void {
  try { s?.setItem(KEY, JSON.stringify(cfg)); } catch { /* private mode */ }
}

export function isValidPasscode(code: string, digits?: 4 | 6): boolean {
  if (!/^\d+$/.test(code)) return false;
  if (digits) return code.length === digits;
  return code.length === 4 || code.length === 6;
}

function makeSalt(): string {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

/** Deterministic fallback hash for non-secure HTTP contexts where crypto.subtle is unavailable. */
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

export async function hashPasscode(code: string, salt: string): Promise<string> {
  const payload = `letterscan-lock-v1:${salt}:${code}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      return 'sha256:' + Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch { /* fall through */ }
  return fallbackHash(payload);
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
    hash,
    biometrics: !!opts.biometrics,
    lockOnBackground: opts.lockOnBackground !== false,
  };
  saveAppLock(cfg, s);
  return cfg;
}

export async function verifyPasscode(code: string, s: Store | null = defaultStore()): Promise<boolean> {
  const cfg = loadAppLock(s);
  if (!cfg.enabled || !cfg.hash || !cfg.salt) return true;
  if (!isValidPasscode(code, cfg.digits)) return false;
  const candidate = await hashPasscode(code, cfg.salt);
  return candidate === cfg.hash;
}

export function disableAppLock(s: Store | null = defaultStore()): AppLockConfig {
  const cfg = { ...EMPTY_APPLOCK };
  saveAppLock(cfg, s);
  return cfg;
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
