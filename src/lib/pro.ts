// "LetterScan Pro": auto-renewable monthly or yearly subscription (subscription group 'LetterScan Pro') (StoreKit via @capgo/native-purchases), iOS app only.
// Free Core vs Pro split (Benji, 31 Oct 2026): see src/lib/limits.ts. Pro: unlimited scans, multi-page letters, full
// step plan + reply templates, natural voices, unlimited history + backup, PDF/share/calendar, custom reminders, payment
// QR reading, themes. 7-day free trial (App Store introductory offer). Nothing here talks to a server of ours; there is none.
//
// Product: the real auto-renewable subscription com.benjiferguson.letterscan.pro.monthly (App Store Connect subscription
// 6829004577, group 'LetterScan Pro'). The price comes from StoreKit at run time, so a price change in App Store Connect
// needs no new build. The purchase itself is tested only in TestFlight/sandbox on a real iPhone.
import { isNative } from './native';

// The signed iOS workflow enables subscriptions by default. Web builds can omit the flag.
export const PRO_ENABLED = import.meta.env?.VITE_PRO_ENABLED === 'true'; // ?. : unit tests run outside Vite

export const PRO_PRODUCT_ID = 'com.benjiferguson.letterscan.pro.monthly'; // auto-renewable subscription, ONE_MONTH (App Store Connect id 6829004577)
export const PRO_YEARLY_ID = 'com.benjiferguson.letterscan.pro.yearly'; // auto-renewable subscription, ONE_YEAR (same group)
export type Plan = 'year' | 'month';
/** Plans offered on the paywall, yearly first. Prices always come from the App Store. */
export const PLANS: readonly Plan[] = ['year', 'month'];
export const PLAN_PRODUCT: Record<Plan, string> = { year: PRO_YEARLY_ID, month: PRO_PRODUCT_ID };
const PRO_IDS: readonly string[] = [PRO_PRODUCT_ID, PRO_YEARLY_ID];
/** Apple's standard Terms of Use (EULA), linked from the paywall and Settings (guideline 3.1.2). */
export const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
export const MANAGE_SUBS_URL = 'https://apps.apple.com/account/subscriptions';
const CACHE = 'actioncard.pro.v1';
const MOCK = 'actioncard.pro.mock'; // test hook, honoured on the web build only (never in the iOS app)

export type BuyResult = 'purchased' | 'cancelled' | 'pending' | 'unavailable';
/** price: StoreKit's localised price string. trial: the 7-day free trial is offered to this Apple ID (StoreKit's
 *  introductory offer is a free trial and the account is confirmed eligible). */
export interface ProProduct { price: string | null; trial: boolean }

interface Mock { price?: string; yearPrice?: string; trial?: boolean; result?: BuyResult; restore?: boolean }
const mock = (): Mock | null => {
  if (isNative() || !PRO_ENABLED) return null;
  try { const m = localStorage.getItem(MOCK); return m ? (JSON.parse(m) as Mock) : null; } catch { return null; }
};

/** Pro can be bought here: the iOS app (or the web test mock). On the web the paywall only explains where to get it. */
export const proPurchasable = () => PRO_ENABLED && (isNative() || !!mock());

// The legacy "owned" marker has no expiry and is valid only for the web test mock.
let livePlan: Plan | null | undefined;
let liveExpiry: number | undefined;
let revision = 0;
let applied = 0;
export function proExpiry(): number {
  if (!PRO_ENABLED) return 0;
  if (liveExpiry !== undefined) return liveExpiry;
  try {
    const value = localStorage.getItem(CACHE);
    if (mock()) return value === 'owned' ? Infinity : 0;
    const expiry = Number(value);
    return isNative() && Number.isFinite(expiry) ? expiry : 0;
  } catch { return 0; }
}
export const proOwnedCached = () => proExpiry() > Date.now();

export function activeProPlan(): Plan | null {
  if (!proOwnedCached()) return null;
  if (livePlan !== undefined) return livePlan;
  try {
    const cached = localStorage.getItem(CACHE + '.plan');
    return cached === 'month' || cached === 'year' ? cached : null;
  } catch { return null; }
}

function setExpiry(expiry: number, plan: Plan | null = null, request = ++revision) {
  // Ignore late results only when a newer purchase or successful query has already won.
  if (request < applied) return proOwnedCached();
  applied = request;
  liveExpiry = expiry;
  livePlan = plan;
  try {
    localStorage.setItem(CACHE, expiry === Infinity ? 'owned' : String(expiry));
    if (plan) localStorage.setItem(CACHE + '.plan', plan);
    else localStorage.removeItem(CACHE + '.plan');
  } catch { /* memory only */ }
  return proOwnedCached();
}

async function plugin() {
  const m = await import('@capgo/native-purchases');
  return { NP: m.NativePurchases, SUBS: m.PURCHASE_TYPE.SUBS };
}

export interface EntitlementLike { productIdentifier?: string; revocationDate?: string | null; expirationDate?: string | null; gracePeriodExpirationDate?: string | null; isActive?: boolean | null; subscriptionState?: string }
/** Effective end of a verified Pro entitlement, including StoreKit billing grace. */
export function activeEntitlement(purchases: readonly EntitlementLike[], now = Date.now()) {
  let plan: Plan | null = null;
  let expiry = 0;
  for (const p of purchases) {
    if (!PRO_IDS.includes(p.productIdentifier ?? '') || p.revocationDate
      || p.subscriptionState === 'expired' || p.subscriptionState === 'revoked') continue;
    let end = Date.parse(p.expirationDate ?? '');
    // StoreKit still returns this entitlement, but the plugin derives isActive from the original expiry.
    if (p.subscriptionState === 'inGracePeriod') {
      end = p.gracePeriodExpirationDate != null ? Date.parse(p.gracePeriodExpirationDate) : end + 16 * 86_400_000;
    } else if (p.isActive === false) continue;
    if (end > now && end > expiry) {
      expiry = end;
      plan = p.productIdentifier === PRO_PRODUCT_ID ? 'month' : 'year';
    }
  }
  return { expiry, plan };
}

export function entitlementExpiry(purchases: readonly EntitlementLike[], now = Date.now()) {
  return activeEntitlement(purchases, now).expiry;
}

export const isProEntitled = (purchases: readonly EntitlementLike[], now = Date.now()) =>
  entitlementExpiry(purchases, now) > now;

async function queryEntitlements() {
  const started = ++revision;
  const { NP, SUBS } = await plugin();
  const { purchases } = await NP.getPurchases({ productType: SUBS, onlyCurrentEntitlements: true });
  const { expiry, plan } = activeEntitlement(purchases);
  return setExpiry(expiry, plan, started);
}

export async function listenForProChanges(sync: () => void) {
  const { NP } = await plugin();
  return NP.addListener('transactionUpdated', tx => {
    if (!PRO_IDS.includes(tx.productIdentifier)) return;
    if (tx.revocationDate || tx.subscriptionState === 'revoked') {
      setExpiry(0);
      sync();
    }
    void refreshPro().then(sync);
  });
}

export async function refreshPro(): Promise<boolean> {
  if (!PRO_ENABLED || !isNative()) return proOwnedCached();
  try { return await queryEntitlements(); } catch { return proOwnedCached(); }
}

/** Localised price from the App Store (never hard-coded: Apple sets it per storefront from Ben's price choice). */
export async function proProduct(plan: Plan = 'month'): Promise<ProProduct> {
  const mk = mock();
  if (mk) return { price: (plan === 'year' ? mk.yearPrice : mk.price) ?? null, trial: !!mk.trial };
  if (!isNative()) return { price: null, trial: false };
  try {
    const { NP, SUBS } = await plugin();
    const { product } = await NP.getProduct({ productIdentifier: PLAN_PRODUCT[plan], productType: SUBS });
    return { price: product?.priceString ?? null, trial: offersFreeTrial(product) };
  } catch { return { price: null, trial: false }; }
}

export interface IntroLike { introductoryPrice?: { price?: number } | null; introEligibility?: number }
/** StoreKit says the product has a free-trial introductory offer (price 0) and the user is confirmed eligible (2). */
export const offersFreeTrial = (p: IntroLike | null | undefined): boolean =>
  !!p?.introductoryPrice && p.introductoryPrice.price === 0 && p.introEligibility === 2;

export async function buyPro(plan: Plan = 'month'): Promise<BuyResult> {
  if (!PRO_ENABLED) return 'unavailable';
  const mk = mock();
  if (mk) { const r = mk.result ?? 'purchased'; if (r === 'purchased') setExpiry(Infinity, plan); return r; }
  if (!isNative()) return 'unavailable';
  try {
    const { NP, SUBS } = await plugin();
    const { isBillingSupported } = await NP.isBillingSupported();
    if (!isBillingSupported) return 'unavailable';
    const tx = await NP.purchaseProduct({ productIdentifier: PLAN_PRODUCT[plan], productType: SUBS, quantity: 1 });
    if (tx?.transactionId) {
      // the new transaction itself, or StoreKit's refreshed entitlements, must show an active subscription
      const active = activeEntitlement([tx]);
      const ok = active.expiry ? setExpiry(active.expiry, active.plan) : await queryEntitlements();
      return ok ? 'purchased' : 'unavailable';
    }
    return 'cancelled';
  } catch (e) {
    return purchaseFailure(e);
  }
}

export function purchaseFailure(error: unknown): BuyResult {
  const msg = String((error as Error)?.message ?? error);
  return /pending/i.test(msg) ? 'pending' : /cancel/i.test(msg) ? 'cancelled' : 'unavailable';
}

/** "Restore purchases" (required by App Review): syncs with the App Store, then re-reads entitlements. */
export async function restorePro(): Promise<boolean | 'unavailable'> {
  if (!PRO_ENABLED) return 'unavailable';
  const mk = mock();
  if (mk) return setExpiry(mk.restore ? Infinity : 0, mk.restore ? activeProPlan() : null);
  if (!isNative()) return 'unavailable';
  try {
    const { NP } = await plugin();
    await NP.restorePurchases();
    return await queryEntitlements();
  } catch { return 'unavailable'; }
}

// ---- Pro extras (local only) ----
export const THEMES = ['default', 'ocean', 'forest', 'plum'] as const;
export type Theme = (typeof THEMES)[number];
/** Reminder schedules (days before the deadline, 0 = on the day). The first one is the free default. */
export const REMINDER_PRESETS: readonly (readonly number[])[] = [[3, 0], [7, 3, 1, 0], [14, 7, 3, 0], [1, 0]];
export const DEFAULT_REMINDERS = REMINDER_PRESETS[0];
