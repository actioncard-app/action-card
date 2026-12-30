import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import App from '../src/App';
import CardView from '../src/components/CardView';
import { PrivacyLockPanel } from '../src/components/LockScreen';
import { buildBackup, parseBackup, newCards, newRenewals } from '../src/lib/backup';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import { cardToPdf, cardsToPdf } from '../src/lib/pdf';
import { extractRules, regenerateActions } from '../src/lib/extract';
import { applyReceived } from '../src/lib/receipt';
import { keepEdits } from '../src/lib/pages';
import { allowedStages, validRenewal } from '../src/lib/renewals';
import { cancelAllReminders, reconcileCardReminders, checkBiometricAvailable } from '../src/lib/native';
import { retryDelay, hashPasscode } from '../src/lib/applock';
import { parseManualAmount, canReadReply } from '../src/lib/saved';
import { tv11 } from '../src/lib/v11-copy';
import { makeT } from '../src/lib/i18n';
// Unit tests for LetterScan v1.1 offline Pro features & the 3 Astra bug fixes.
import {
  canAddRenewal,
  countScan,
  FREE_RENEWALS,
  FREE_SCANS,
  scansLeft,
  scansUsed,
  shouldCountScan,
  type Store,
} from '../src/lib/limits';
import {
  cardStatus,
  createManualSavedCard,
  dashboardGroups,
  filterCards,
  groupCards,
  isCardDone,
} from '../src/lib/saved';
import {
  cancelCardReminders,
  cancelRenewalReminders,
  notifIdsForKey,
  scheduleDeadlineReminders,
  scheduleFollowUpReminder,
  scheduleRenewalReminders,
  setNotifDriverForTests,
  type NotifDriver,
  scheduleDeadlineReminderResult,
} from '../src/lib/native';
import { readFileSync } from 'node:fs';
import { stopSpeaking } from '../src/lib/speech';
import {
  buildRenewalIcs,
  defaultActByDate,
  groupRenewals,
  loadRenewals,
  removeRenewal,
  RENEWAL_CATEGORIES,
  RENEWAL_REMINDER_DAYS,
  setRenewalStatus,
  shiftIsoDate,
  upsertRenewal,
  type RenewalItem,
} from '../src/lib/renewals';
import {
  buildGoalReply,
  followUpDateIso,
  REPLY_GOAL_OPTIONS,
  replyGoalLabel,
} from '../src/lib/reply-goals';
import {
  disableAppLock,
  enableAppLock,
  isValidPasscode,
  loadAppLock,
  shouldRelockAfterBackground,
  updateAppLockOptions,
  verifyPasscode,
} from '../src/lib/applock';
import { LANGS, REPLY_GOALS, type ActionCard, type CardStatus, type SavedCard } from '../src/lib/types';

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; }
  else { fail++; console.error('FAIL:', name, detail); }
}

function memStore(): Store {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
  };
}

function makeCard(id: string, deadline: string | null, opts: { status?: CardStatus; createdAt?: number; title?: string; sender?: string; ref?: string; amount?: number; followUpIso?: string | null; ocrText?: string } = {}): SavedCard {
  const card: ActionCard = {
    id,
    createdAt: opts.createdAt ?? 1000,
    mode: 'rules',
    userLanguage: 'en',
    docLanguage: { value: 'de', snippet: null, confidence: 'high' },
    docType: { value: 'utility_bill', snippet: null, confidence: 'high' },
    deadline: { value: deadline, snippet: deadline, confidence: deadline ? 'high' : null, kind: 'deadline' },
    amount: { value: opts.amount ? { amount: opts.amount, currency: 'EUR' } : null, snippet: null, confidence: opts.amount ? 'high' : null },
    reference: { value: opts.ref ?? null, snippet: null, confidence: opts.ref ? 'high' : null },
    nextAction: { text: 'Pay the bill.' },
    reply: { docLang: 'de', docText: 'Hallo', userText: 'Hello' },
    datesSeen: [],
    ocrText: opts.ocrText ?? 'Stromrechnung 85,00 EUR',
    ocrConfidence: 92,
    status: opts.status,
    title: opts.title,
    sender: opts.sender,
    followUpIso: opts.followUpIso,
  };
  return { id, createdAt: opts.createdAt ?? 1000, card, thumbnail: '' };
}

async function main() {
  // ---- 1. Bug fix #1: unreadable/empty OCR scans do not burn free quota ----
  ok('shouldCountScan false for empty string', shouldCountScan('') === false);
  ok('shouldCountScan false for whitespace/newlines', shouldCountScan('   \n\t  ') === false);
  ok('shouldCountScan false for null/undefined', shouldCountScan(null) === false && shouldCountScan(undefined) === false);
  ok('shouldCountScan true for recognized text', shouldCountScan('Factura 87,45 EUR') === true);
  {
    const s = memStore();
    const now = new Date(2026, 11, 18);
    if (shouldCountScan('   ')) countScan(now, s);
    ok('empty OCR does not consume free scan', scansUsed(now, s) === 0 && scansLeft(now, s) === FREE_SCANS);
    if (shouldCountScan('Rechnung Nr. 123')) countScan(now, s);
    ok('readable OCR consumes exactly 1 free scan', scansUsed(now, s) === 1 && scansLeft(now, s) === FREE_SCANS - 1);
  }

  // ---- 2. Bug fix #2: paid/resolved items never show as overdue + legacy backward compatibility ----
  {
    const now = new Date(2026, 11, 18); // 2026-12-18
    const legacy = makeCard('legacy-overdue', '2026-12-10'); // no status field (legacy)
    const paidPast = makeCard('paid-past', '2026-12-01', { status: 'paid', createdAt: 2000 });
    const resolvedPast = makeCard('resolved-past', '2026-11-20', { status: 'resolved', createdAt: 3000 });
    const upcoming = makeCard('up-1', '2026-12-25', { status: 'action_required' });
    const waiting = makeCard('wait-1', '2026-12-22', { status: 'waiting' });
    const noDl = makeCard('nodl', null);

    ok('legacy card defaults cleanly to action_required', cardStatus(legacy.card) === 'action_required' && !isCardDone(legacy.card));
    ok('paid & resolved cards are done', isCardDone(paidPast.card) && isCardDone(resolvedPast.card));

    const g = groupCards([legacy, paidPast, resolvedPast, upcoming, waiting, noDl], now);
    ok('overdue contains ONLY active overdue card (excludes paid & resolved)', g.overdue.map((x) => x.id).join(',') === 'legacy-overdue', g.overdue.map((x) => x.id).join(','));
    ok('done contains paid and resolved cards (newest first)', g.done.map((x) => x.id).join(',') === 'resolved-past,paid-past');
    ok('upcoming contains active upcoming cards in deadline order', g.upcoming.map((x) => x.id).join(',') === 'wait-1,up-1');
    ok('none contains active cards without deadline', g.none.map((x) => x.id).join(',') === 'nodl');
  }

  // ---- 3. Bug fix #3: local notification scheduling & cancellation ----
  {
    const cancelled: number[] = [];
    const scheduled: { id: number; at: number }[] = [];
    const mockDriver: NotifDriver = {
      checkPermissions: async () => ({ display: 'granted' }),
      requestPermissions: async () => ({ display: 'granted' }),
      cancel: async (opts) => { cancelled.push(...opts.notifications.map((n) => n.id)); },
      schedule: async (opts) => { scheduled.push(...opts.notifications.map((n) => ({ id: n.id, at: n.schedule.at.getTime() }))); },
    };
    setNotifDriverForTests(mockDriver);
    const now = new Date(2026, 11, 18, 8, 0, 0).getTime();
    const sc = makeCard('card-notif-1', '2026-12-28');
    const n1 = await scheduleDeadlineReminders(sc.card, 'Bill', 'Due soon', 'Due today', [7, 3, 0], now);
    ok('scheduleDeadlineReminders schedules 3 future alerts', n1 === 3 && scheduled.length === 3);

    const nFu = await scheduleFollowUpReminder(sc.card.id, '2026-12-25', 'Bill', 'Follow up', now);
    ok('scheduleFollowUpReminder schedules 1 future alert', nFu === 1 && scheduled.length === 4);

    cancelled.length = 0;
    await cancelCardReminders(sc.card.id);
    const expectedIds = [...notifIdsForKey(sc.card.id, 6), ...notifIdsForKey(`followup:${sc.card.id}`, 2)];
    ok('cancelCardReminders cancels all deadline + follow-up slots', expectedIds.every((id) => cancelled.includes(id)));

    // Renewal multi-stage reminders & cancellation
    scheduled.length = 0;
    cancelled.length = 0;
    const nRen = await scheduleRenewalReminders('ren-1', '2027-09-01', RENEWAL_REMINDER_DAYS, 'Passport', (d) => `${d}d`, now);
    ok('scheduleRenewalReminders schedules all 6 future stages (180/90/60/30/14/7)', nRen === 6 && scheduled.length === 6);
    await cancelRenewalReminders('ren-1');
    const renIds = notifIdsForKey('renewal:ren-1', 8);
    ok('cancelRenewalReminders cancels all renewal slots', renIds.every((id) => cancelled.includes(id)));
    setNotifDriverForTests(null);
  }

  // ---- 4. Paperwork dashboard, search & manual obligation ----
  {
    const now = new Date(2026, 11, 18);
    const c1 = makeCard('d1', '2026-12-10', { status: 'action_required', title: 'Electricity Bill', sender: 'Iberdrola', ref: 'IB-998', amount: 87.45 });
    const c2 = makeCard('d2', '2026-12-30', { status: 'disputed', title: 'Parking Fine', sender: 'Stadt Berlin', ref: 'AZ-55' });
    const c3 = makeCard('d3', '2026-12-27', { status: 'replied', title: 'Hotel Refund', sender: 'Hotel Lumiere' });
    const c4 = makeCard('d4', '2026-12-05', { status: 'paid', title: 'Gas Bill', sender: 'Vattenfall' });
    const all = [c1, c2, c3, c4];

    const dg = dashboardGroups(all, now);
    ok('dashboardGroups counts needsAction=2, waiting=1, done=1, overdueCount=1',
      dg.needsAction.length === 2 && dg.waiting.length === 1 && dg.done.length === 1 && dg.overdueCount === 1);
    ok('filterCards by needs_action', filterCards(all, 'needs_action', '').length === 2);
    ok('filterCards by waiting includes replied', filterCards(all, 'waiting', '').map((x) => x.id).join(',') === 'd3');
    ok('filterCards by done includes paid', filterCards(all, 'done', '').map((x) => x.id).join(',') === 'd4');
    ok('filterCards search matches sender', filterCards(all, 'all', 'iberdrola').map((x) => x.id).join(',') === 'd1');
    ok('filterCards search matches reference', filterCards(all, 'all', 'AZ-55').map((x) => x.id).join(',') === 'd2');

    const manual = createManualSavedCard({
      title: 'Apartment Lease Deposit',
      sender: 'Hausverwaltung',
      docType: 'rental_move_in',
      deadlineIso: '2027-01-15',
      amount: 1200,
      currency: 'EUR',
      reference: 'LEASE-42',
      status: 'action_required',
      notes: 'Transfer before key handover',
      userLanguage: 'en',
    });
    ok('createManualSavedCard creates valid backward-compatible SavedCard',
      manual.card.manual === true &&
      manual.card.title === 'Apartment Lease Deposit' &&
      manual.card.deadline.value === '2027-01-15' &&
      manual.card.amount.value?.amount === 1200 &&
      manual.thumbnail.startsWith('data:image/svg+xml'));
  }

  // ---- 5. Renewal & expiry tracker ----
  {
    const s = memStore();
    ok('RENEWAL_CATEGORIES has all 8 categories', RENEWAL_CATEGORIES.length === 8);
    ok('shiftIsoDate subtracts days accurately', shiftIsoDate('2027-06-01', -90) === '2027-03-03');
    ok('defaultActByDate for passport is 180 days before expiry', defaultActByDate('2027-09-01', 'passport') === shiftIsoDate('2027-09-01', -180));

    const r1: RenewalItem = {
      id: 'r1',
      createdAt: 100,
      category: 'visa',
      title: 'Student Visa',
      issuer: 'Germany',
      expiryDate: '2027-02-01',
      actByDate: '2026-12-25', // within 30 days of 2026-12-18 -> urgent
      reminderDays: [180, 90, 60, 30, 14, 7],
      status: 'active',
    };
    const r2: RenewalItem = {
      id: 'r2',
      createdAt: 200,
      category: 'passport',
      title: 'US Passport',
      expiryDate: '2028-05-01',
      actByDate: '2027-11-03', // > 30 days -> upcoming
      reminderDays: [180, 90, 60, 30, 14, 7],
      status: 'active',
    };
    upsertRenewal(r1, s);
    upsertRenewal(r2, s);
    ok('loadRenewals returns both items', loadRenewals(s).length === 2);

    const gr1 = groupRenewals(loadRenewals(s), new Date(2026, 11, 18));
    ok('groupRenewals puts near act-by in urgent and far in upcoming', gr1.urgent.length === 1 && gr1.upcoming.length === 1 && gr1.renewed.length === 0);

    setRenewalStatus('r1', 'renewed', s);
    const gr2 = groupRenewals(loadRenewals(s), new Date(2026, 11, 18));
    ok('marked renewed moves item out of urgent into renewed', gr2.urgent.length === 0 && gr2.renewed.length === 1);

    const ics = buildRenewalIcs(r1);
    ok('buildRenewalIcs produces valid VCALENDAR with both Act-by and Expiry VEVENTs',
      ics.includes('BEGIN:VCALENDAR') && ics.includes('Act by: Student Visa') && ics.includes('Expires: Student Visa'));

    removeRenewal('r1', s);
    ok('removeRenewal deletes item cleanly', loadRenewals(s).length === 1);

    ok('canAddRenewal: Free allows 1, blocks 2nd; Pro allows unlimited',
      FREE_RENEWALS === 1 &&
      canAddRenewal(false, 0, true) === true &&
      canAddRenewal(false, 1, true) === false &&
      canAddRenewal(true, 10, true) === true);
  }

  // ---- 6. Guided reply goals across all 6 rule languages + UI-only fallback ----
  {
    const base = makeCard('rep-1', '2026-12-25', { ref: 'INV-7788', amount: 87.45 }).card;
    ok('6 reply goals defined', REPLY_GOALS.length === 6 && REPLY_GOAL_OPTIONS.length === 6);
    for (const lang of LANGS) {
      for (const goal of REPLY_GOALS) {
        const cardInLang: ActionCard = { ...base, userLanguage: lang, docLanguage: { ...base.docLanguage, value: lang }, reply: { ...base.reply, docLang: lang } };
        const built = buildGoalReply(cardInLang, goal, lang);
        ok(`buildGoalReply ${lang}/${goal} non-empty and includes reference`,
          built.docText.trim().length > 20 && built.userText.trim().length > 20 && built.docText.includes('INV-7788'),
          `${lang}/${goal}`);
      }
    }
    // UI-only language ('tr', 'ar') falls back cleanly to English label & userText
    const fallback = buildGoalReply({ ...base, reply: { ...base.reply, docLang: 'fr' } }, 'more_time', 'ar');
    ok('UI-only language falls back cleanly to English userText while keeping French docText',
      fallback.docLang === 'fr' && fallback.docText.includes('Objet') && fallback.userText.includes('Subject: Request for deadline extension'));
    ok('replyGoalLabel localizes extra UI languages', replyGoalLabel('installments', 'tr') === 'Taksitle öde');
    ok('replyGoalLabel falls back for unknown languages', replyGoalLabel('installments', 'xx') === 'Pay in installments');
    ok('followUpDateIso adds 7 and 14 days accurately',
      followUpDateIso(7, new Date(2026, 11, 18)) === '2026-12-25' &&
      followUpDateIso(14, new Date(2026, 11, 18)) === '2027-01-01');
  }

  // ---- 7. App privacy lock ----
  {
    const s = memStore();
    ok('lock disabled by default', loadAppLock(s).enabled === false);
    ok('isValidPasscode validates 4 and 6 digits only',
      isValidPasscode('1234') && isValidPasscode('123456') && !isValidPasscode('123') && !isValidPasscode('12a4') && !isValidPasscode('12345'));

    const cfg = await enableAppLock('2580', { biometrics: true, lockOnBackground: true }, s);
    ok('enableAppLock stores salted hash, never plaintext', cfg.enabled && cfg.digits === 4 && /^pbkdf2-v1:[0-9a-f]{64}$/.test(cfg.hash) && !('pin' in cfg) && !('code' in cfg) && cfg.salt.length >= 16);
    ok('verifyPasscode accepts right PIN and rejects wrong PIN',
      (await verifyPasscode('2580', s)) === true &&
      (await verifyPasscode('0000', s)) === false &&
      (await verifyPasscode('258012', s)) === false);

    const cfg6 = await enableAppLock('135790', { biometrics: false, lockOnBackground: true }, s);
    ok('6-digit passcode works', cfg6.digits === 6 && (await verifyPasscode('135790', s)) === true && (await verifyPasscode('135791', s)) === false);

    const upd = updateAppLockOptions({ lockOnBackground: false }, s);
    ok('updateAppLockOptions persists', upd.lockOnBackground === false && loadAppLock(s).lockOnBackground === false);

    ok('shouldRelockAfterBackground respects 5s grace period',
      shouldRelockAfterBackground(cfg, 10_000, 12_000) === false &&
      shouldRelockAfterBackground(cfg, 10_000, 16_000) === true &&
      shouldRelockAfterBackground(upd, 10_000, 20_000) === false);

    disableAppLock(s);
    ok('disableAppLock disables lock cleanly', loadAppLock(s).enabled === false);
  }


  const throws = (work: () => unknown) => { try { work(); return false; } catch { return true; } };
  {
    for (const raw of ['1', 'xQz', '!?', 'ZZZZ', '... 1 !']) {
      ok('No charge for noise ' + raw, !shouldCountScan(extractRules(raw, { userLanguage: 'en', ocrConfidence: 5 }).ocrText));
    }
    for (const raw of ['Pay £5', 'Due 15/05', 'Paid', '发票']) ok('Short document ' + raw, shouldCountScan(raw));
    for (const raw of ['1,234.56', '1.234,56', '1234.56', '1234,56']) ok('Parse ' + raw, parseManualAmount(raw) === 1234.56);
    for (const raw of ['0', '0.00', '0,00']) ok('Allow zero balance ' + raw, parseManualAmount(raw) === 0);
    for (const raw of ['-1', '1,23,4', 'junk']) ok('Reject ' + raw, parseManualAmount(raw) === null);
    const manual = createManualSavedCard({ title: 'Test', amount: 1234.56, docType: 'utility_bill', userLanguage: 'en', deadlineIso: '2020-01-01' });
    ok('Manual card initialized with reply', !!manual.card.reply.docText);
    ok('Localized amount search', filterCards([manual], 'all', '1.234,56').length === 1);
    const prev: ActionCard = { ...manual.card, status: 'paid', sender: 'Office', replyGoal: 'installments', repliedAt: 123, followUpIso: '2027-01-05', followUpDismissed: false };
    const merged = keepEdits(prev, makeCard('other', null).card);
    for (const key of ['status','title','sender','manual','replyGoal','repliedAt','followUpIso','followUpDismissed'] as const) ok('keepEdits ' + key, merged[key] === prev[key]);
    const html = renderToStaticMarkup(createElement(CardView, {
      current: { ...manual, saved: true, card: prev }, onSteps: async () => {}, onChange() {}, onSave: async () => {}, onNew() {},
    }));
    ok('Paid manual CardView suppresses deadlines and photo controls', !/summary-days|days-left|remind-btn|add-page-btn|class="thumb"/.test(html));
    ok('Paid PDF includes status without overdue count', cardToPdf(prev).output().includes('Paid') && !cardToPdf(prev).output().includes('days ago'));
    const waiting = makeCard('wait', '2030-01-01', { status: 'waiting', followUpIso: '2024-02-29' });
    const now = new Date(2025, 1, 1);
    ok('Waiting follow-up surfaces without inflating needs action', groupCards([waiting], now).overdue.length === 1 && dashboardGroups([waiting], now).overdueCount === 0);
    ok('Lapsed user retains saved drafts and history', canReadReply(prev, true) && canReadReply({ ...prev, reply: { ...prev.reply, edited: true } }, true));
    ok('New Free scan still gates templates', !canReadReply(manual.card, true));
    const changed = regenerateActions({ ...prev, docLanguage: { ...prev.docLanguage, value: 'fr' }, amount: { ...prev.amount, value: { amount: 55, currency: 'EUR' } } });
    ok('Goal, amount and language stay synchronized', changed.reply.docLang === 'fr' && changed.reply.docText.includes('55') && changed.reply.docText.includes('Objet') && !changed.reply.edited);
    const uncertain = { ...prev, amount: { ...prev.amount, edited: false, confidence: 'low' as const } };
    ok('Uncertain money omitted from replies', !buildGoalReply(uncertain, 'installments', 'en').docText.includes('234'));
    ok('Hand edits survive regeneration', regenerateActions({ ...changed, reply: { ...changed.reply, edited: true, docText: 'mine' } }).reply.docText === 'mine');
  }

  {
    const renewal: RenewalItem = { id: 'visa', title: 'Travel permit', createdAt: 1, status: 'active', category: 'visa',
      actByDate: '2028-03-01', expiryDate: '2028-06-01', reminderDays: [180, 30, 7], documentNumber: 'omit-number', notes: 'omit-notes' };
    let writes = 0;
    const unreadable = { getItem() { throw Error(); }, setItem() { writes++; } };
    const full = { getItem: () => null, setItem() { throw Error(); } };
    ok('Read failure never overwrites renewals', throws(() => upsertRenewal(renewal, unreadable)) && !writes);
    ok('Quota failure is visible', throws(() => upsertRenewal(renewal, full)));
    ok('Corrupt array rejected before write', throws(() => upsertRenewal(renewal, { getItem: () => '[null]', setItem() { writes++; } })) && !writes);
    ok('Act-by validation', !validRenewal({ ...renewal, actByDate: '2028-06-02' }) && validRenewal({ ...renewal, actByDate: renewal.expiryDate }));
    ok('Empty selection and Free stages', !allowedStages([], false).length && allowedStages(renewal.reminderDays, true).join() === '30,7');
    const ics = buildRenewalIcs({ ...renewal, title: 'é🚀'.repeat(60) + ',;\\\r\ntext' });
    ok('RFC folding by octet and final CRLF', ics.endsWith('\r\n') && ics.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75));
    ok('Calendar escaping and privacy', ics.replace(/\r\n /g, '').includes('\\,\\;\\\\\\ntext') && !ics.includes('omit-'));
    ok('Exactly selected alarms', (ics.match(/BEGIN:VALARM/g) ?? []).length === 3 && ics.includes('TRIGGER:-P180D') && !buildRenewalIcs({ ...renewal, reminderDays: [] }).includes('VALARM'));
    const saved = makeCard('v1', null);
    const requested = makeCard('opt-in', '2032-06-03');
    requested.card.deadlineReminder = { iso: '2032-06-03', days: [3, 0] };
    const optIn = parseBackup(JSON.stringify(await buildBackup([requested], DEFAULT_SETTINGS)));
    ok('Deadline reminder choice survives restore', newCards(optIn, [])[0].card.deadlineReminder?.days.join() === '3,0');
    saved.photo = new Blob(['sample'], { type: 'image/jpeg' });
    const file = await buildBackup([saved], DEFAULT_SETTINGS, new Date(), [renewal]);
    const restored = parseBackup(JSON.stringify(file));
    ok('Backup includes renewals and photo', restored.renewals[0].notes === renewal.notes && await newCards(restored, [])[0].photo?.text() === 'sample');
    ok('Merge by ID without duplicate or overwrite', !newRenewals(restored, [renewal]).length && newRenewals({ ...restored, renewals: [renewal, renewal] }, []).length === 1);
    ok('Old backup without renewals', !parseBackup(JSON.stringify({ ...file, renewals: undefined })).renewals.length);
    ok('Combined PDF contains renewals', cardsToPdf([saved], 'en', new Date(), [renewal]).output().includes(renewal.title));
    for (const patch of [{status:'unknown'}, {manual:1}, {replyGoal:'bad'}, {repliedAt:-1}, {followUpDismissed:1}, {followUpIso:'2025-02-29'}, {deadline:{}}, {docType:{value:'bad'}}, {reply:{}}, {datesSeen:[null]}, {pages:[{}]}, {amount:{value:'NaN'}}]) {
      ok('Reject malformed card ' + Object.keys(patch)[0], throws(() => parseBackup(JSON.stringify({ ...file, cards: [{ ...saved, photo: undefined, card: { ...saved.card, ...patch } }] }))));
    }
    for (const patch of [{category:'foo'}, {status:'bad'}, {expiryDate:'2028-02-31'}, {reminderDays:[8]}, {actByDate:'2030-01-01'}]) {
      ok('Reject malformed renewal ' + Object.keys(patch)[0], throws(() => parseBackup(JSON.stringify({ ...file, renewals: [{ ...renewal, ...patch }] }))));
    }
    ok('Unreadable lock fails closed', loadAppLock(unreadable).enabled && !await verifyPasscode('1234', unreadable));
    ok('Lock setup propagates write errors', await enableAppLock('1234', {}, full).then(() => false, () => true));
  }

  {
    const s = memStore(), key = 'letterscan.applock.v1';
    s.setItem(key, '{');
    ok('Malformed lock requires recovery', loadAppLock(s).unreadable === true && !await verifyPasscode('1234', s));
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: s });
    try {
      const html = renderToStaticMarkup(createElement(App));
      ok('Locked App renders no background', html.includes('lock-screen') && html.includes('forgot-pin') && !html.includes('tab-scan'));
    } finally {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
    const cfg = await enableAppLock('1234', {}, s);
    ok('New algorithm persisted', loadAppLock(s).algorithm === 'pbkdf2-v1');
    const panel = renderToStaticMarkup(createElement(PrivacyLockPanel, { cfg, userLanguage: 'en', onLockNow() {}, onLockChange() {} }));
    ok('Lock now exposed, unsupported biometrics hidden', panel.includes('applock-now-btn') && !panel.includes('applock-bio-toggle') && !(await checkBiometricAvailable()).available);
    await verifyPasscode('1111', s);
    ok('Backoff survives reload and blocks immediate retry', loadAppLock(s).retryAt! > Date.now() && !await verifyPasscode('1234', s) && retryDelay(2) > retryDelay(1) && retryDelay(100) === 60000);
    const oldSha = await hashPasscode('1234', cfg.salt, 'sha256');
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
    try {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
      s.setItem(key, JSON.stringify(cfg));
      ok('Portable verification matches WebCrypto', await verifyPasscode('1234', s));
      s.setItem(key, JSON.stringify({ ...cfg, algorithm: undefined, hash: oldSha }));
      ok('Legacy SHA verified without subtle', await verifyPasscode('1234', s));
    } finally { Object.defineProperty(globalThis, 'crypto', descriptor); }
    s.setItem(key, JSON.stringify({ ...cfg, algorithm: undefined, hash: await hashPasscode('1234', cfg.salt, 'fb') }));
    ok('Legacy fallback verified with subtle present', await verifyPasscode('1234', s));
    s.setItem(key, JSON.stringify({ ...cfg, algorithm: 'fb' }));
    ok('Algorithm mismatch fails closed', loadAppLock(s).unreadable === true);
  }

  {
    type Alert = Parameters<NotifDriver['schedule']>[0]['notifications'][number];
    const pending = new Map<number, Alert>(), cancelled: number[] = [];
    const granted = async () => ({ display: 'granted' });
    const driver: NotifDriver = {
      checkPermissions: granted, requestPermissions: granted,
      getPending: async () => ({ notifications: [...pending.values()] }),
      schedule: async ({ notifications }) => { for (const n of notifications) pending.set(n.id, n); },
      cancel: async ({ notifications }) => { for (const { id } of notifications) { cancelled.push(id); pending.delete(id); } },
    };
    setNotifDriverForTests(driver);
    const old = makeCard('upgrade-example', '2030-01-01', { followUpIso: '2030-01-02' }).card;
    let hash = 7;
    for (const c of old.id) hash = (31 * hash + c.charCodeAt(0)) | 0;
    const legacy = Math.abs(hash) % 1_000_000 * 10 + 1;
    const follow = notifIdsForKey('followup:' + old.id)[0];
    old.deadline.calc = { anchor: 'receipt', ruleSnippet: 'within 7 days', n: 7, unit: 'day', business: false, direction: 'after', base: null, resultIso: null };
    await reconcileCardReminders(old, applyReceived(old, '2030-02-01', 'DE'));
    ok('Receipt recalculation preserves follow-up cancellation scope', cancelled.includes(legacy) && !cancelled.includes(follow));
    cancelled.length = 0;
    await reconcileCardReminders(old, { ...old, deadline: { ...old.deadline, value: '2031-01-01' } });
    ok('Deadline edit cancels independent v1 IDs but keeps follow-up', cancelled.includes(legacy) && cancelled.includes(legacy + 5) && !cancelled.includes(follow));
    cancelled.length = 0;
    await reconcileCardReminders(old, { ...old, followUpIso: null });
    ok('No reminder only cancels follow-up', cancelled.includes(follow) && !cancelled.includes(legacy));
    for (const status of ['paid', 'resolved'] as const) {
      cancelled.length = 0;
      await reconcileCardReminders(old, { ...old, status });
      ok('Completion cancels both generations ' + status, cancelled.includes(legacy) && cancelled.includes(follow) && cancelled.includes(notifIdsForKey(old.id)[0]));
    }
    cancelled.length = 0;
    await reconcileCardReminders(undefined, makeCard('new', null).card, old.id);
    ok('Replacement cancels legacy and follow-up', cancelled.includes(legacy) && cancelled.includes(follow));
    const now = +new Date(2029, 11, 30, 12);
    ok('Short lead time gets a future alert', await scheduleRenewalReminders('soon', '2030-01-01', [30,7], 'Soon', String, now) === 1);
    ok('No stages means no alert', await scheduleRenewalReminders('soon', '2030-01-01', [], 'Soon', String, now) === 0 && !pending.size);
    await scheduleFollowUpReminder('Aa', '2030-01-01', 'A', '', now);
    await scheduleFollowUpReminder('BB', '2030-01-01', 'B', '', now);
    ok('Hash collisions do not replace another owner', pending.size === 2);
    await cancelCardReminders('Aa');
    ok('Colliding owners cancel independently', pending.size === 1 && [...pending.values()][0].title === 'B');
    await cancelAllReminders();
    await Promise.all(Array.from({ length: 100 }, (_, i) => scheduleFollowUpReminder('id-' + i, shiftIsoDate('2030-01-01', 99 - i), 'test', 'body', now)));
    ok('64 soonest retained out of 100', pending.size === 64 && Math.max(...[...pending.values()].map(p => +p.schedule.at)) === +new Date(2030, 0, 64, 9));
    await cancelAllReminders();
    ok('Clear includes unsaved alerts', pending.size === 0);
    setNotifDriverForTests({ ...driver, schedule: async () => {} });
    ok('Unconfirmed schedule does not report success', !await scheduleFollowUpReminder('missing', '2030-01-01', '', '', now));
    setNotifDriverForTests({ ...driver, requestPermissions: async () => ({ display: 'denied' }), checkPermissions: async () => ({ display: 'denied' }) });
    ok('Permission denied returns zero', !await scheduleFollowUpReminder('denied', '2030-01-01', '', '', now));
    setNotifDriverForTests(null);
    ok('Web returns zero', !await scheduleFollowUpReminder('web', '2030-01-01', '', '', now));
  }

  // ---- QA polish (Human Tester v1.1): manual card heading, hard-to-read banner, replied follow-up, copy ----
  {
    const view = (card: ActionCard, saved = true) => renderToStaticMarkup(createElement(CardView, {
      current: { id: card.id, createdAt: card.createdAt, card, thumbnail: '', saved }, onSteps: async () => {}, onChange() {}, onSave: async () => {}, onNew() {},
    }));
    const manual = createManualSavedCard({ title: 'Electricity bill March', docType: 'utility_bill', userLanguage: 'en' });
    const mh = view(manual.card);
    ok('Manual card heading shows the user title', /data-testid="card-type">Electricity bill March</.test(mh));
    ok('Manual card shows the document type as subtitle', mh.includes('card-manual-type'));
    const replied = { ...manual.card, status: 'replied' as const, repliedAt: 5 };
    ok('Replied card without follow-up keeps the 7/14-day choices', view(replied).includes('followup-box'));
    ok('Declining a follow-up stays dismissed on reopen', !view({ ...replied, followUpDismissed: true }).includes('followup-box'));
    ok('Replied card with follow-up hides the choices', !view({ ...replied, followUpIso: '2030-01-01' }).includes('followup-box'));
    ok('Paid card does not show follow-up choices', !view({ ...replied, status: 'paid' as const }).includes('followup-box'));
    const blank = makeCard('blank', null);
    const blankCard: ActionCard = { ...blank.card, ocrText: '' };
    delete (blankCard as { manual?: boolean }).manual;
    ok('Blank scan shows hard-to-read banner near the top', view(blankCard, false).includes('hard-to-read'));
    ok('Manual card never shows hard-to-read banner', !mh.includes('hard-to-read'));
    const readable = extractRules('Sehr geehrte Damen und Herren, bitte zahlen Sie 87,45 EUR bis zum 25.12.2026.', { userLanguage: 'en' });
    ok('Readable scan has no hard-to-read banner', shouldCountScan(readable.ocrText) && !view(readable, false).includes('hard-to-read'));
    ok('New v1.1 copy in English', tv11('en', 'title_required') === 'Enter a title.' && tv11('en', 'lock_save_passcode') === 'Save passcode' && tv11('en', 'lock_wait', { n: 5 }) === 'Try again in 5s' && /4/.test(tv11('en', 'lock_setup_short', { n: 4 })));
    ok('About shows LetterScan 1.2', makeT('en')('about_1_app').startsWith('LetterScan 1.2') && makeT('de')('about_1_app').startsWith('LetterScan 1.2'));
    ok('CardView with empty thumbnail emits no src=""', !view(readable, false).includes('src=""'));
  }


  // ---- Build 168: iOS "Remind me" did nothing (Capacitor plugin proxy returned from async function), feedback, TTS stop ----
  {
    type N = { id: number; schedule: { at: Date }; extra?: { owner: string } };
    const pending = new Map<number, N>();
    const calls: string[] = [];
    let perm = 'prompt';
    let answer = 'granted';
    const driver: NotifDriver = {
      checkPermissions: async () => { calls.push('check'); return { display: perm }; },
      requestPermissions: async () => { calls.push('request'); perm = answer; return { display: perm }; },
      getPending: async () => ({ notifications: [...pending.values()] }),
      schedule: async ({ notifications }) => { for (const n of notifications) pending.set(n.id, n as N); },
      cancel: async ({ notifications }) => { for (const { id } of notifications) pending.delete(id); },
    };
    setNotifDriverForTests(driver);
    // Hotel cancellation letter: scanned Mon 21 Dec 2026 13:45, deadline Thu 24 Dec 2026 (3 days away)
    const now = new Date(2026, 11, 21, 13, 45).getTime();
    const hotel = makeCard('hotel-cancel-fr', '2026-12-24').card;
    const r1 = await scheduleDeadlineReminderResult(hotel, 'Hotel', 'soon', 'today', [3, 0], now);
    ok('Remind me, deadline 3 days away: schedules at least 1 reminder', r1.status === 'set' && r1.count >= 1 && pending.size >= 1);
    ok('Remind me asks for notification permission when status is prompt', calls.includes('request'));
    ok('Remind me reports the next reminder time (24 Dec 09:00)', r1.at[0] === new Date(2026, 11, 24, 9).getTime());
    // Same letter later on the deadline day (after 9:00): still one reminder a couple of hours ahead
    pending.clear();
    const late = new Date(2026, 11, 24, 14, 0).getTime();
    const r2 = await scheduleDeadlineReminderResult(hotel, 'Hotel', 'soon', 'today', [3, 0], late);
    ok('Remind me on the deadline day after 9:00 still schedules a reminder later that day', r2.status === 'set' && r2.at[0] > late && r2.at[0] < new Date(2026, 11, 24, 23, 59).getTime());
    // Deadline tomorrow, preset only [3]: falls back to the morning of the deadline
    pending.clear();
    const r3 = await scheduleDeadlineReminderResult(makeCard('tomorrow', '2026-12-22').card, 'X', 'soon', 'today', [3], now);
    ok('Remind me, deadline tomorrow: falls back to 9:00 on the deadline day', r3.status === 'set' && r3.at[0] === new Date(2026, 11, 22, 9).getTime());
    const appointment = (appointmentTime: string, when: number) => scheduleDeadlineReminderResult({
      ...hotel, deadline: { ...hotel.deadline, kind: 'appointment', appointmentTime },
    }, 'Visit', 'soon', 'today', [0], when);
    const at = (h: number, m = 0) => new Date(2026, 11, 24, h, m).getTime();
    ok('Afternoon appointment uses a two-hour lead', (await appointment('14:35', now)).at[0] === at(12, 35));
    ok('Morning appointment clamps to seven', (await appointment('08:15', now)).at[0] === at(7));
    ok('Early appointment reminder precedes the visit', (await appointment('06:15', now)).at[0] < at(6, 15));
    const short = await appointment('08:15', at(8, 10));
    ok('Short lead fallback still precedes appointment', short.at[0] > at(8, 10) && short.at[0] < at(8, 15));
    ok('Past appointment never schedules', (await appointment('08:15', at(8, 15))).status === 'past');
    ok('Midnight appointment never schedules after midnight', !(await appointment('00:00', now)).at.some(t => t >= at(0)));
    ok('Invalid appointment time uses date-only behavior', (await appointment('25:00', now)).at[0] === at(9));
    // Permission denied -> clear reason
    pending.clear(); perm = 'denied'; answer = 'denied';
    const r4 = await scheduleDeadlineReminderResult(hotel, 'Hotel', 'soon', 'today', [3, 0], now);
    ok('Remind me with notifications denied reports "denied" and schedules nothing', r4.status === 'denied' && r4.count === 0 && pending.size === 0);
    // Past deadline -> clear reason
    perm = 'granted';
    const r5 = await scheduleDeadlineReminderResult(makeCard('past', '2026-12-10').card, 'X', 'soon', 'today', [3, 0], now);
    ok('Remind me with a past deadline reports "past"', r5.status === 'past' && r5.count === 0);
    // Driver throws -> failed, not a silent hang
    setNotifDriverForTests({ ...driver, getPending: async () => { throw new Error('boom'); } });
    const r6 = await scheduleDeadlineReminderResult(hotel, 'Hotel', 'soon', 'today', [3, 0], now);
    ok('Remind me reports "failed" when the native call errors', r6.status === 'failed');
    setNotifDriverForTests(null);
    ok('Reminder feedback copy: denied / past / failed / set', tv11('en', 'rem_denied') === 'Notifications are off for LetterScan — turn them on in iPhone Settings.' && /passed/.test(tv11('en', 'rem_past')) && /try again/i.test(tv11('en', 'rem_failed')) && tv11('en', 'rem_set_for', { n: 1, when: 'X' }) === '1 reminder(s) set. Next reminder: X.');
    const native = readFileSync(new URL('../src/lib/native.ts', import.meta.url), 'utf8');
    ok('getNotifDriver never returns the Capacitor plugin proxy itself (would hang on .then)', !/return LocalNotifications as unknown as NotifDriver;/.test(native) && /checkPermissions: \(\) => plugin\.checkPermissions\(\)/.test(native));
    const card = readFileSync(new URL('../src/components/CardView.tsx', import.meta.url), 'utf8');
    ok('CardView shows reminder result next to Remind me and scrolls it into view', /showRemind\(/.test(card) && /scrollIntoView/.test(card) && /ref=\{remindStatusRef\}/.test(card));
    ok('CardView stops Read aloud when it unmounts', /useEffect\(\(\) => \(\) => stopSpeaking\(\), \[\]\)/.test(card));
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    ok('Tab switches (Scan/Saved/Settings) and card close stop Read aloud', (app.match(/stopSpeaking\(\)/g) ?? []).length >= 5);
    // stopSpeaking cancels web speech synthesis
    let cancels = 0;
    const g = globalThis as unknown as { window?: unknown; speechSynthesis?: unknown; SpeechSynthesisUtterance?: unknown };
    const hadWindow = 'window' in g;
    g.window = g; g.speechSynthesis = { cancel: () => { cancels++; } }; g.SpeechSynthesisUtterance = function () {};
    stopSpeaking();
    ok('stopSpeaking() cancels speech synthesis', cancels === 1);
    if (!hadWindow) delete g.window;
  }

  console.log(`v11-unit: ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
