import { CORE } from '../src/lib/i18n-core';
import { stepsFor } from '../src/lib/steps';
import { UiLang, makeT } from '../src/lib/i18n';
import { calcText, calcWarning } from '../src/lib/extract/relative';
import { purchaseFailure, entitlementExpiry, offersFreeTrial, PRO_PRODUCT_ID } from '../src/lib/pro';
import { followUpDateIso } from '../src/lib/reply-goals';
import { canReadReply } from '../src/lib/saved';
import { UI_LANGS } from '../src/lib/types';
import { tv11 } from '../src/lib/v11-copy';
import { cardToPdf, cardsToPdf, needsUnicode } from '../src/lib/pdf';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Capacitor } from '@capacitor/core';
import { resetMarker, pinChanged, EMPTY_APPLOCK, enableAppLock, loadAppLock, resetForgottenPin } from '../src/lib/applock';
import { linesToText } from '../src/lib/vision';
import { cleanOcr } from '../src/lib/extract/normalize';
import { LANG_SAMPLES } from '../src/lib/lang-samples';
import { localDateIso } from '../src/lib/renewals';
import { findDates } from '../src/lib/extract/dates';

// Check literals and dynamic RegExp patterns, including modules outside the startup path.
for (const file of readdirSync('src', { recursive: true })) {
  if (/\.[jt]sx?$/.test(file)) assert.doesNotMatch(readFileSync('src/' + file, 'utf8'), /\(\?<[!=]/, file);
}
const [date] = findDates('Due:\n10.O3.2026');
assert.equal(date.raw, '10.O3.2026');
assert.equal(date.start, 5);
assert.equal(date.iso, '2026-03-10');

const box = (text: string, x: number, y = 0) => ({ text, x, y, w: .2, h: .05, confidence: 1 });
const invoice = [box('123', .1), box('المبلغ', .7), box('Total', .1, .2), box('123', .7, .2)];
assert.equal(linesToText(invoice, 'ar'), 'المبلغ   123\nTotal   123');
assert.equal(linesToText(invoice), linesToText(invoice, 'ar'));
assert.equal(linesToText([box('42', .1), box('סכום', .7)]), 'סכום   42');

const rtlRow = (...parts: string[]) => linesToText(parts.map((part, i) => box(part, i / parts.length)), 'ar');
const splitAmount = rtlRow('EUR', '12', '345,67', 'المبلغ');
assert.equal(splitAmount, 'المبلغ   EUR   12   345,67');
const splitDate = rtlRow('03', '/', '04', '/', '2027', 'التاريخ');
assert.equal(findDates(cleanOcr(splitDate))[0].iso, '2027-04-03');
assert.equal(rtlRow('١٢', '٣٤٥', 'المبلغ', 'AC', '123', 'رقم'), 'رقم   AC   123   المبلغ   ١٢   ٣٤٥');
const scripts = '姓名\n张三\n你好\nराशि\nहिंदी\n١٢/٠٣/٢٠٢٧';
assert.equal(cleanOcr(scripts), scripts);
assert.equal(findDates(scripts)[0].iso, '2027-03-12');

const records = new Map<string, string>();
let reloads = 0;
Object.assign(globalThis, {
  window: {},
  location: { reload: () => reloads++ },
});
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => records.set(key, value),
  removeItem: (key: string) => records.delete(key),
} });
const lock = await enableAppLock('5284');
assert.ok(pinChanged(EMPTY_APPLOCK, lock));
assert.ok(pinChanged(lock, { ...lock, hash: 'changed' }));
assert.ok(!pinChanged(lock, { ...lock, failures: 2 }));
assert.ok(!pinChanged(lock, EMPTY_APPLOCK));
await assert.rejects(resetForgottenPin(async () => { throw new Error('transaction aborted'); }), /transaction aborted/);
assert.equal(loadAppLock().enabled, true);
assert.equal(loadAppLock().hash, lock.hash);
assert.equal(reloads, 0);
assert.equal(resetMarker(), null);
await resetForgottenPin(async () => {});
assert.equal(loadAppLock().enabled, false);
assert.equal(reloads, 1);
assert.ok(resetMarker());

// Install the mock bridge before speech.ts registers the plugin.
type Listener = (event: Record<string, unknown>) => void;
const listeners = new Map<string, Listener>();
Object.assign(Capacitor, {
  isNativePlatform: () => true,
  PluginHeaders: [{ name: 'NeuralSpeech', methods: [
    ...['status', 'stop', 'speak'].map(name => ({ name, rtype: 'promise' })),
    { name: 'addListener' }, { name: 'removeListener' },
  ] }],
  nativePromise: async (_plugin: string, method: string) =>
    method === 'status' ? { packs: { de: { installed: true } } } : { ok: true },
  nativeCallback: (_plugin: string, method: string, { eventName }: { eventName: string }, fn: Listener) => {
    if (method === 'addListener') listeners.set(eventName, fn);
    else listeners.delete(eventName);
    return eventName;
  },
});
const { speak } = await import('../src/lib/speech');
const results: (Error | undefined)[] = [];
const outcome = await speak('Guten Tag.', 'de-DE', error => results.push(error));
assert.equal(outcome.natural, true);
assert.equal(outcome.result, 'started');
assert.equal(results.length, 0);
const finish = listeners.get('neuralEnd')!;
listeners.get('neuralError')!({ message: 'Audio output unavailable' });
finish({ reason: 'finished' });
assert.equal(results.length, 1);
assert.equal(results[0]?.message, 'Audio output unavailable');
Object.assign(Capacitor, { isNativePlatform: () => false });
let utterance: SpeechSynthesisUtterance | undefined;
const web = {
  getVoices: () => [{ name: 'Test', lang: 'de-DE', voiceURI: 'test', localService: true }],
  cancel: () => {},
  speak: (u: SpeechSynthesisUtterance) => { utterance = u; },
};
Object.assign(globalThis, { speechSynthesis: web, SpeechSynthesisUtterance: class {} });
Object.assign(window, { speechSynthesis: web });
const webResult = await speak('Guten Tag.', 'de-DE', error => results.push(error));
assert.equal(webResult.result, 'started');
assert.ok(utterance?.onerror);
utterance.onerror({ error: 'audio-hardware' } as SpeechSynthesisErrorEvent);
assert.equal(results[1]?.message, 'audio-hardware');

utterance = undefined;
web.getVoices = () => [{ name: 'Cloud', lang: 'de-DE', voiceURI: 'cloud', localService: false }];
assert.equal((await speak('Private letter', 'de-DE')).result, 'no-voice');
assert.equal(utterance, undefined);

const { deliverFile, exportMessage } = await import('../src/lib/backup');
const { shareCancelled, setNotifDriverForTests, scheduleFollowUpReminder,
  cancelFollowUpReminder, backfillReminders, cancelAllReminders } = await import('../src/lib/native');
assert.equal(shareCancelled(new Error('Share canceled')), true);
assert.equal(shareCancelled(new Error('Error sharing item')), false);
const removed: string[] = [];
let shareFailure = 'Share canceled';
Object.assign(Capacitor, {
  isNativePlatform: () => true,
  PluginHeaders: [
    { name: 'Filesystem', methods: ['writeFile', 'deleteFile', 'readdir'].map(name => ({ name, rtype: 'promise' })) },
    { name: 'Share', methods: [{ name: 'share', rtype: 'promise' }] },
  ],
  nativePromise: async (_plugin: string, method: string, opts: { directory: string; path: string }) => {
    if (method === 'share') throw new Error(shareFailure);
    if (method === 'writeFile') return { uri: 'file:///cache/' + opts.path };
    if (method === 'deleteFile') removed.push(opts.directory + '/' + opts.path);
    if (method === 'readdir') {
      if (opts.directory === 'DOCUMENTS' && !opts.path) return { files: [{ name: 'Inbox', type: 'directory' }] };
      const names = opts.path ? ['private.jpg'] : ['other.dat', 'other.ics', 'letterscan-private.ics.bak', 'letterscan-renewal.ics', 'LetterScan-cards-2026-01-01.pdf'];
      return { files: names.map(name => ({ name, type: 'file' })) };
    }
  },
});
const deliverBackup = () => deliverFile(new Blob(['{}'], { type: 'application/json' }), 'LetterScan-backup-test.json');
const cancelled = await deliverBackup();
assert.equal(exportMessage(cancelled, 'Backup created', makeT('en')), 'Export cancelled.');
assert.equal(exportMessage(cancelled, 'Backup created', makeT('de')), 'Export abgebrochen.');
assert.equal(exportMessage(cancelled, 'Backup created', makeT('ar')), 'تم إلغاء التصدير.');
shareFailure = 'Error sharing item';
await assert.rejects(deliverBackup(), /Error sharing item/);
assert.deepEqual(removed, Array(2).fill('CACHE/LetterScan-backup-test.json'));
const { clearDocumentCopies } = await import('../src/lib/native');
await clearDocumentCopies();
assert.deepEqual(removed.slice(2).sort(), [
  'CACHE/LetterScan-cards-2026-01-01.pdf', 'CACHE/letterscan-renewal.ics', 'DOCUMENTS/Inbox/private.jpg', 'TEMPORARY/LetterScan-cards-2026-01-01.pdf', 'TEMPORARY/letterscan-renewal.ics',
]);
Object.assign(Capacitor, { isNativePlatform: () => false });
assert.equal(exportMessage('shared', 'Backup created', makeT('de')), 'Backup created');
assert.match(readFileSync('public/privacy.html', 'utf8'), /iPhone app contacts GitHub.*optional natural voices/);

type Driver = import('../src/lib/native').NotifDriver;
type Alert = Parameters<Driver['schedule']>[0]['notifications'][number];
const pending = new Map<number, Alert>();
const granted = async () => ({ display: 'granted' });
const driver: Driver = {
  checkPermissions: granted, requestPermissions: granted,
  getPending: async () => ({ notifications: [...pending.values()] }),
  schedule: async ({ notifications }) => { for (const n of notifications) pending.set(n.id, n); },
  cancel: async ({ notifications }) => { for (const n of notifications) pending.delete(n.id); },
};
setNotifDriverForTests(driver);
for (let i = 66; i > 0; --i) {
  await scheduleFollowUpReminder(String(i), String(2100 + i) + '-01-01', String(i), 'Follow up');
}
const scheduled = (title: string) => [...pending.values()].some(n => n.title === title);
assert.equal(pending.size, 64);
assert.ok(!scheduled('65') && !scheduled('66'));
await cancelFollowUpReminder('1');
assert.ok(scheduled('65'));
assert.equal(pending.size, 64);
pending.delete([...pending.values()].find(n => n.title === '2')!.id);
await backfillReminders();
assert.ok(scheduled('66'));
assert.equal(pending.size, 64);
await scheduleFollowUpReminder('later', '2200-01-01', 'Later', 'Follow up');
await cancelAllReminders();
await backfillReminders();
assert.equal(pending.size, 0);
setNotifDriverForTests(null);

const { extractRules, regenerateActions } = await import('../src/lib/extract');
const { addPage, classifyAddedPage, extractPages, readPageQr } = await import('../src/lib/pages');
const { applyReceived } = await import('../src/lib/receipt');
const { selectDeadline } = await import('../src/lib/extract/dates');
const { normalizeEn } = await import('../src/lib/tts/en-normalize');
const { parseManualAmount } = await import('../src/lib/saved');
const { moneyDirection, needsChecking, glossTerms } = await import('../src/lib/trust');
const { summaryParts } = await import('../src/lib/summary');
const { summaryText } = await import('../src/lib/share');
const { paymentDefaults, makeEpcPayload, parsePaymentQr, paymentMismatch } = await import('../src/lib/payqr');
const { PaymentBox, ReceivedBox } = await import('../src/components/V2Panels');
const { default: CardView } = await import('../src/components/CardView');
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const scan = (text: string) => extractRules(text, { userLanguage: 'en' });
type Card = ReturnType<typeof scan>;
const renderCard = (card: Card, lang: typeof UI_LANGS[number] = 'en') => renderToStaticMarkup(createElement(UiLang.Provider, { value: lang }, createElement(CardView, {
  current: { card, thumbnail: '', saved: false }, onChange() {}, async onSave() {}, async onSteps() {}, onNew() {},
})));
const share = (card: Card) => summaryText(card, 'Bill', String, String);
assert.equal(scan('Montant à payer : 1\u202f234,56 €').amount.value?.amount, 1234.56);
assert.equal(scan(splitAmount).amount.value?.amount, 12345.67);
assert.equal(scan('Amount due: €١٬٢٣٤٫٥٦').amount.value?.amount, 1234.56);
for (const [raw, amount] of [['CHF 1’234.56', 1234.56], ["1'234.50 CHF", 1234.5], ['€1,23,456.78', 123456.78], ['12,34,56,789.01 EUR', 123456789.01]] as const) {
  assert.equal(scan('Amount due: ' + raw).amount.value?.amount, amount, raw);
}
assert.equal(paymentDefaults(scan('Amount due: €1,23,456.78')).amount, '123456.78');
for (const raw of ['CHF 1’23.45', "1'23.45 CHF", '€1,23,45.67', '1,23,45.67 EUR', '€50.0001', '12.3456 EUR']) {
  assert.deepEqual(scan('Amount due: ' + raw).amountsSeen, [], raw);
}
assert.equal(CORE.core_pdf_pages.length, 18);
for (const [i, lang] of UI_LANGS.entries()) {
  assert.match(CORE.core_pdf_first[i], /10/, lang);
  assert.match(CORE.core_pdf_pages[i], /10/, lang);
  assert.match(CORE.core_pdf_pages[i], /\{m\}/, lang);
  assert.equal(makeT(lang)('core_pdf_pages', { m: 7 }), CORE.core_pdf_pages[i].replace('{m}', '7'), lang);
}
const pdfCard = { ...scan('Energy bill'), freePdfTotalPages: 7 };
const { parseBackup, BACKUP_KIND, BACKUP_VERSION } = await import('../src/lib/backup');
const savedPdf = parseBackup(JSON.stringify({ kind: BACKUP_KIND, version: BACKUP_VERSION,
  cards: [{ id: pdfCard.id, createdAt: pdfCard.createdAt, card: pdfCard, thumbnail: '' }] })).cards[0].card;
assert.match(renderCard(savedPdf), /data-testid="pdf-pages-note">Only page 1 of 7 was read/);
assert.doesNotMatch(renderCard(scan('Energy bill')), /pdf-pages-note/);

const { calendarTiming, appointmentTime } = await import('../src/lib/appointment');
const { buildIcs: appointmentIcs } = await import('../src/lib/share');
const restoreVisit = (time: unknown) => parseBackup(JSON.stringify({ kind: BACKUP_KIND, version: BACKUP_VERSION,
  cards: [{ id: pdfCard.id, createdAt: pdfCard.createdAt, card: { ...pdfCard,
    deadline: { ...pdfCard.deadline, value: '2027-12-31', kind: 'appointment', appointmentTime: time } } }] })).cards[0].card;
for (const invalid of [{}, ['08:30'], 900, null, '8:30', '24:00', '12:60', '12:00:00']) {
  const visit = restoreVisit(invalid);
  assert.equal(visit.deadline.appointmentTime, undefined);
  assert.doesNotThrow(() => renderCard(visit));
}
const visit = restoreVisit('23:35');
assert.match(appointmentIcs(visit, 'Visit')!, /DTSTART:20271231T233500\r\nDTEND:20280101T003500/);
const startDate = +new Date(2027, 11, 31, 23, 35);
assert.deepEqual(calendarTiming(visit.deadline.value!, appointmentTime(visit.deadline)),
  { startDate, endDate: startDate + 3600000, isAllDay: false });
visit.deadline.kind = 'expiry';
assert.match(appointmentIcs(visit, 'Visit')!, /DTSTART;VALUE=DATE:20271231/);
assert.equal(calendarTiming(visit.deadline.value!, appointmentTime(visit.deadline)).isAllDay, true);

const { duringWrite, isUpdateBlocked } = await import('../src/lib/update');
await duringWrite(async () => {
  assert.equal(isUpdateBlocked(), true);
  await duringWrite(async () => {});
  assert.equal(isUpdateBlocked(), true);
});
assert.equal(isUpdateBlocked(), false);
const savingMarkup = renderToStaticMarkup(createElement(CardView, {
  current: { card: pdfCard, thumbnail: '', saved: false }, saving: true,
  onChange() {}, onAddPage() {}, async onSave() {}, async onSteps() {}, onNew() {},
}));
for (const control of ['input', 'btn']) assert.match(savingMarkup, new RegExp('<[^>]*disabled[^>]*data-testid="add-page-' + control + '"'));

// A dismissed warning stops after classification. Only Add anyway may extend the card.
const finePage = { text: 'Bußgeldbescheid\nAktenzeichen: TEST-BG-270101\nBetrag: 35,00 EUR', confidence: 100 };
const debtPage = { text: 'Muster-Inkasso GmbH\nAktenzeichen: OTHER-8822\nSeite 2', confidence: 95 };
const fine = extractPages([finePage], 'en', 'de');
const originalFine = structuredClone(fine);
assert.equal(classifyAddedPage(fine, debtPage), 'different');
assert.equal(classifyAddedPage(fine, finePage), 'duplicate');
assert.deepEqual(fine, originalFine);
const fineMarkup = renderToStaticMarkup(createElement(CardView, {
  current: { card: fine, thumbnail: '', photo: new Blob(['original']), saved: true },
  onChange() {}, onAddPage() {}, async onSave() {}, async onSteps() {}, onNew() {},
}));
assert.doesNotMatch(fineMarkup, /data-testid="page-count"/);
assert.equal(fineMarkup.match(/class="page-thumb"/g)?.length, 1);
assert.match(fineMarkup, /data-testid="add-page-btn"/);
assert.deepEqual(addPage(fine, debtPage, 'de').pages, [finePage, debtPage]);
assert.deepEqual(fine, originalFine);

function checkCredit(line: string, amount: number, currency: string) {
  const bill = scan('Energy bill\n' + line);
  assert.deepEqual(bill.amount.value, { amount, currency }, line);
  assert.equal(bill.amount.credit, true, line);
  assert.equal(moneyDirection(bill).value, 'refund', line);
  assert.doesNotMatch(bill.nextAction.text, /\bpay\b/i);
  assert.deepEqual(stepsFor(bill), stepsFor(scan('Unknown document')), line);
  assert.equal(paymentDefaults(bill).amount, '');
  if (bill.amount.confidence === 'high') {
    assert.equal(summaryParts(bill, { date: String, money: String, type: 'Bill', lang: 'en' })[1].key, 'sum_refund', line);
  }
}
// Accounting signs and card payment instructions have different meanings.
for (const suffix of ['— pay by 20 January 2027', '- pay by 20 January 2027', 'credit card payments accepted',
  'credit/debit', 'credit or debit cards', 'Kreditkarte', 'carte de crédit', 'tarjeta de crédito', 'carta di credito', 'cartão de crédito']) {
  const bill = scan('Electricity bill\nAmount due: $100.00 ' + suffix);
  assert.equal(bill.amount.value?.amount, 100, suffix);
  assert.equal(moneyDirection(bill).value, 'pay', suffix);
}
for (const end of ['', '\rNext line', '\nNext line', ' | Account', '\tAccount']) checkCredit('Amount due: $100.00 -' + end, 100, 'USD');
assert.ok(!scan('Carte de crédit: €70.00').amount.credit);

for (const status of ['already applied', 'deducted', 'bereits verrechnet', 'abgezogen', 'déjà déduit', 'ya aplicado', 'già detratto', 'já deduzido']) {
  const refund = 'Refund: $20.00 ' + status;
  assert.equal(scan(refund).amount.value, null, status);
  const bill = scan(refund + '\nAmount due: $80.00');
  assert.equal(bill.amount.value?.amount, 80, status);
  assert.equal(moneyDirection(bill).value, 'pay', status);
}
assert.equal(scan('Credit applied: $20.00').amount.value, null);
assert.equal(scan('Refund: $20.00\nTotal to pay: $80.00').amount.value?.amount, 80);
for (const prior of ['Last bill', 'Previous bill', 'Prior bill', 'Vorherige Rechnung', 'Letzte Rechnung',
  'Facture précédente', 'Factura anterior', 'Fattura precedente', 'Fatura anterior']) {
  const bill = scan(prior + ' amount due: $0.00\nAmount due: $75.00');
  assert.equal(bill.amount.value?.amount, 75, prior);
  assert.equal(moneyDirection(bill).value, 'pay', prior);
}

for (const label of ['Early payment discount', 'Rabatt', 'Skonto', 'Remise', 'Descuento', 'Sconto', 'Desconto']) {
  const bill = scan('Amount due: 120.00 EUR\n' + label + ' (10%): 12.00 EUR if paid by 15 January 2027');
  assert.equal(bill.amount.value?.amount, 120, label);
  assert.equal(bill.amount.fullAmount, undefined, label);
}
for (const separator of ['\n', '; ']) {
  const fine = scan('Full amount: £100.00 due by 31 January 2027' + separator + 'Reduced amount: £50.00 if paid by 15 January 2027');
  assert.equal(fine.amount.value?.amount, 50);
  assert.equal(fine.deadline.value, '2027-01-15');
  assert.match(fine.nextAction.text, /£50.00 by 15 January 2027/);
  assert.deepEqual(summaryParts(fine, { date: String, money: String, type: 'Fine', lang: 'en' })[1],
    { key: 'sum_discount', vars: { date: '2027-01-15', amount: '50', full: '100' } });
}
for (const condition of ['\nif paid by 15 January 2027', ' if paid within 14 days of the date of this letter']) {
  const fine = scan('Date: 01 January 2027\nFull amount: £100 due by 31 January 2027\nReduced amount: £50' + condition);
  assert.equal(fine.deadline.value, '2027-01-15', condition);
}
const contract = scan('Date: 01 January 2027\nContract ends on 30 June 2027.\nPlease reply within 14 days of the date of this letter.');
assert.equal(contract.deadline.value, '2027-01-15');
assert.ok(contract.otherDeadlines?.some(d => d.kind === 'expiry' && d.iso === '2027-06-30'));

for (const [time, expected] of [['3:30 p.m.', '15:30'], ['9:15 a.m.', '09:15'], ['12:15 a. m.', '00:15'], ['12:30 p. m.', '12:30']]) {
  assert.equal(scan('Appointment: 15 January 2027 at ' + time).deadline.appointmentTime, expected);
}
for (const subject of ['Electricity bill\nYour direct debit', 'Payment', 'Charge', 'Billing', 'Withdrawal', 'Transfer']) {
  const bill = scan(subject + ' is scheduled for 15 January 2027 at 08:00.\nAmount due: £45.00');
  assert.notEqual(bill.deadline.kind, 'appointment', subject);
  assert.doesNotMatch(bill.nextAction.text, /attend/i);
}
assert.equal(scan('Electricity bill\nMeter inspection appointment scheduled for 15 January 2027 at 08:00').deadline.kind, 'appointment');

const tickedBill = { ...scan('Electricity bill'), stepsDone: [0, 1] };
const withRefund = addPage(tickedBill, { text: 'Refund: £50.00', confidence: 100 }, 'en');
assert.equal(withRefund.docType.value, tickedBill.docType.value);
assert.notDeepEqual(stepsFor(withRefund), stepsFor(tickedBill));
assert.deepEqual(withRefund.stepsDone, []);
assert.deepEqual(addPage(tickedBill, { text: 'Page 2\nMeter readings', confidence: 100 }, 'en').stepsDone, [0, 1]);

for (const extra of ['', '\nCredit due to you']) {
  for (const line of ['Amount due: €50.00 CR', 'Balance due: (€50.00)', 'Total: (50.00 EUR)', 'Amount due: €50.00−', 'Amount due: 50.00 EUR-', 'Credit balance: €50', 'Amount due: €50 credit']) {
    checkCredit(line + extra, 50, 'EUR');
  }
  for (const raw of ['-$142.50', '$-142.50', '-142.50 USD', '$142.50 CR', '($142.50)']) {
    checkCredit('Account Balance: ' + raw + extra, 142.5, 'USD');
  }
  for (const line of ['Account Balance: (142.50)', 'Balance: (142.50)', 'Balance: 142.50 CR', 'Balance: 142.50-', 'Credit due to you: 142.50', 'Credit balance: 142.50']) {
    checkCredit(line + extra, 142.5, '');
  }
}
assert.match(renderCard(scan('Energy bill\nAccount Balance: -$142.50')), /data-testid="summary-direction">Refund to you/);
for (const line of ['Reference: (142.50)', 'Credit due to you: 2026-10-01', 'Credit balance: 12.50%', 'Balance: (142.50']) {
  assert.equal(scan(line).amount.value, null, line);
}
for (const line of ['Range: $10-$20', 'Range: 10-20 EUR', 'Amount due: $50.00 - 12/12/2026', 'Reference: 2026-03-12 EUR']) {
  const card = scan(line);
  assert.equal(moneyDirection(card).value, 'unclear', line);
  assert.equal(paymentDefaults(card).amount, '', line);
}
const price = scan('80 % des Gesamtpreises (729,60 EUR)');
assert.equal(price.amount.value?.amount, 729.6);
assert.ok(!price.amount.credit);
const legacyCredit = scan('Energy bill\nAmount due: €50.00 CR');
legacyCredit.amount = { value: { amount: 50, currency: 'EUR' }, snippet: 'Amount due: €50.00 CR', confidence: 'high' };
assert.equal(paymentDefaults(legacyCredit).amount, '');
const refund = scan('Your flight was cancelled\nFull refund: €250.00');
assert.equal(moneyDirection(refund).value, 'refund');
assert.equal(paymentDefaults(refund).amount, '');
assert.equal(paymentDefaults({ ...refund, amount: { ...refund.amount, value: { amount: 251, currency: 'EUR' }, edited: true } }).amount, '');
for (const [missing, unnecessary] of [
  ['No payment received', 'No payment is required'],
  ['Bisher haben wir keine Zahlung erhalten', 'Keine Zahlung erforderlich'],
  ['Aucun paiement reçu', 'Aucun paiement n’est requis'],
  ['Ningún pago recibido', 'No se requiere ningún pago'],
  ['Nessun pagamento ricevuto', 'Nessun pagamento richiesto'],
  ['Nenhum pagamento recebido', 'Não é necessário nenhum pagamento'],
]) {
  const demand = scan(`Inkasso\n${missing}.\nGesamtforderung: 70,00 €\nBitte zahlen Sie bis 01.03.2027.`);
  assert.equal(moneyDirection(demand).noPayment, null, missing);
  assert.equal(moneyDirection(demand).value, 'pay', missing);
  assert.ok(!glossTerms(missing).some(([, concept]) => concept === 'g_no_payment'));
  const notice = scan(`Amount due: €70.00\n${unnecessary}`);
  assert.equal(moneyDirection(notice).noPayment, cleanOcr(unnecessary));
  assert.equal(paymentDefaults(notice).amount, '');
}
assert.equal(scan('Account balance: 0\nLast payment: $80.00').amount.value?.amount, 0);
for (const history of ['Last payment', 'Previous payment', 'Letzte Zahlung', 'Dernier paiement', 'Último pago', 'Ultimo pagamento', 'Último pagamento']) {
  const bill = scan(`Energy bill\nAccount balance: $0.00\n${history}: $80.00`);
  assert.equal(bill.amount.value?.amount, 0, history);
  assert.equal(moneyDirection(bill).value, 'unclear');
}
assert.equal(scan('Previous payment: €80.00\nTotal: €0').amount.value?.amount, 0);
// Leading-minus amounts with a currency are credits: show the amount as "Refund to you", never as money to pay.
for (const [line, amount] of [['Amount due: -€50.00', 50], ['Amount due: -35.00 €', 35], ['Amount due: − 35.00 €', 35]] as const) {
  const bill = scan(line);
  assert.equal(bill.amount.value?.amount, amount, line);
  assert.equal(bill.amount.credit, true, line);
  assert.equal(moneyDirection(bill).value, 'refund', line);
  assert.doesNotMatch(bill.nextAction.text, /\bpay\b/i, line);
  assert.equal(paymentDefaults(bill).amount, '', line);
}
// A bare negative number with no currency is still not read as money.
assert.equal(scan('Balance: -50.00').amount.value, null, 'Balance: -50.00');
for (const extra of ['', '\nCredit due to you']) {
  for (const label of ['Amount Due: ', 'Total due: ']) {
    for (const raw of ['-$142.50', '$-142.50', '-142.50 USD']) {
      const bill = scan('Energy bill\n' + label + raw + extra);
      assert.equal(bill.amount.value?.amount, 142.5, label + raw + extra);
      assert.equal(moneyDirection(bill).value, 'refund', label + raw + extra);
      assert.equal(paymentDefaults(bill).amount, '', label + raw + extra);
    }
  }
}
for (const zero of ['$0', '$0.00']) {
  const bill = scan(`Energy bill\nPrevious amount due: $80.00\nAmount due: ${zero}\nNo payment is required.`);
  assert.equal(bill.amount.value?.amount, 0);
  assert.equal(moneyDirection(bill).value, 'unclear');
  assert.doesNotMatch(summaryParts(bill, { date: String, money: String, type: 'Bill', lang: 'en' })[1].key, /^sum_pay/);
  assert.doesNotMatch(share(bill), /\bpay (?:by|the|\d)|80/iu);
}
assert.equal(moneyDirection(scan('Amount due: $80.00\nNo payment is required.')).value, 'unclear');

const { mergeSavedUpdate } = await import('../src/lib/db');
const original = scan('Saved letter');
const stale = { id: original.id, createdAt: original.createdAt, card: original, thumbnail: '' };
assert.throws(() => mergeSavedUpdate(undefined, stale), /deleted/);
const savedPhotos = { ...stale, photo: new Blob(['first']), morePhotos: [new Blob(['second'])] };
const restored = mergeSavedUpdate(savedPhotos, stale);
assert.equal(restored.revision, 1);
const thirdPage = mergeSavedUpdate(restored, {
  ...restored, morePhotos: [...restored.morePhotos!, new Blob(['third'])], card: { ...original, title: 'Updated' },
});
assert.equal(thirdPage.revision, 2);
assert.throws(() => mergeSavedUpdate(thirdPage, { ...restored, card: { ...original, status: 'paid' } }), /changed/);
assert.throws(() => mergeSavedUpdate(thirdPage, stale), /changed/);
assert.equal(thirdPage.morePhotos!.length, 2);
assert.equal(thirdPage.card.title, 'Updated');
const { afterSave } = await import('../src/lib/session');
const submitted = { ...stale, saved: false, revision: 1 };
const edited = { ...submitted, card: { ...original, title: 'New edit' }, morePhotos: [new Blob(['extra'])] };
assert.deepEqual(afterSave(edited, submitted, submitted, 2), { ...edited, revision: 2, existing: true });
assert.equal(afterSave(submitted, submitted, submitted, 2)?.saved, true);
const newer = { ...edited, revision: 3 };
assert.equal(afterSave(newer, submitted, submitted, 2), newer);
assert.equal(afterSave(null, submitted, submitted, 2), null);
assert.equal(restored.photo, savedPhotos.photo);
assert.deepEqual(restored.morePhotos, savedPhotos.morePhotos);

const ambiguous = scan('Amount due: €8450\nPayee: Electric Co\nIBAN: DE89370400440532013000');
assert.equal(ambiguous.amount.value?.alt, 84.5);
assert.doesNotMatch(renderCard(ambiguous), /data-testid="copy-amount"/);
assert.doesNotMatch(share(ambiguous), /8,?450/);
assert.equal(paymentDefaults(ambiguous).amount, '');
const corrected = (amount: number, reference: string) => regenerateActions({
  ...ambiguous, amount: { ...ambiguous.amount, value: { amount, currency: 'EUR' }, edited: true },
  reference: { ...ambiguous.reference, value: reference, edited: true },
});
const old = corrected(840, 'OLD');
const updated = corrected(84, 'NEW');
assert.match(renderCard(updated), /data-testid="copy-amount"/);
const key = (card: Card) => PaymentBox({ card }).key;
assert.notEqual(key(old), key(corrected(84, 'OLD')));
assert.notEqual(key(old), key(corrected(840, 'NEW')));
const form = paymentDefaults(updated);
const generated = makeEpcPayload({ ...form, amount: parseManualAmount(form.amount), currency: 'EUR' });
assert.ok('payload' in generated);
assert.equal(parsePaymentQr(generated.payload)?.amount, 84);
assert.equal(parsePaymentQr(generated.payload)?.reference, 'NEW');
for (const raw of ['1.234,56', '1,234.56']) assert.equal(parseManualAmount(raw), 1234.56);
assert.equal(parseManualAmount('1,234'), 1234);
assert.equal(parseManualAmount('1.23.4'), null);

assert.deepEqual(makeEpcPayload({ ...form, amount: parseManualAmount('0.00'), currency: 'EUR' }), { error: 'pq_err_amount' });
const epc = parsePaymentQr(generated.payload)!;
const printed = { amount: 84, currency: 'CHF' };
assert.ok(paymentMismatch(epc, epc.iban, printed));
assert.ok(!paymentMismatch(epc, epc.iban, { ...printed, currency: ' eur ' }));
assert.ok(!paymentMismatch(epc, epc.iban, { ...printed, currency: '' }));
const swissBill = scan('Amount due: CHF 84.00\nIBAN: ' + epc.iban);
assert.match(renderToStaticMarkup(createElement(PaymentBox, { card: { ...swissBill, payQr: epc } })), /pay-qr-mismatch/);
for (const raw of ['0', '-1', 'NaN', 'Infinity', '9'.repeat(310)]) {
  const swiss = ['SPC', '0200', '1', epc.iban, ...Array(14).fill(''), raw, 'EUR'].join('\n');
  for (const qr of [parsePaymentQr(swiss)!, parsePaymentQr(generated.payload.replace('EUR84.00', 'EUR' + raw))!]) {
    assert.equal(qr.amount, null, raw);
    assert.ok(paymentMismatch(qr, epc.iban, updated.amount.value), raw);
  }
}
assert.ok(!paymentMismatch(parsePaymentQr(generated.payload.replace('EUR84.00', ''))!, epc.iban, updated.amount.value));

for (const [language, text] of Object.entries(LANG_SAMPLES)) {
  const autoPdf = extractPages([{ text, confidence: 100 }], 'en', null);
  assert.equal(autoPdf.readLanguage, language);
  assert.equal(autoPdf.docLanguage.value, null);
}
const russian = { text: LANG_SAMPLES.ru, confidence: 100 };
assert.equal(extractPages([russian], 'en', 'de').docLanguage.value, 'de');
assert.equal(extractPages([russian], 'en', null, null, 'uk').readLanguage, 'uk');

const digital = { text: 'Issued 2022-01-15\nEffective 2022-02-01\nExpires on 2028-02-01', confidence: 100 };
const extra = { text: 'Unrelated page', confidence: 85 };
const pdf = extractPages([digital], 'en', 'en');
assert.equal(pdf.deadline.value, '2028-02-01');
assert.equal(addPage(pdf, extra, 'en').deadline.value, '2028-02-01');
for (const label of ['Expires on', 'Valid until', 'Contract end date:']) {
  const longTerm = extractRules(digital.text.replace('Expires on', label), { userLanguage: 'en', ocrConfidence: 95 });
  assert.equal(longTerm.deadline.value, '2028-02-01', label);
  assert.ok(!needsChecking(longTerm).includes('chk_date_repaired'));
}
const response = scan('Date: 2027-02-10\nRespond within 14 days of receipt.\nAppointment: 2027-04-01');
assert.equal(response.deadline.calc?.anchor, 'receipt');
assert.equal(response.deadline.value, '2027-02-24');
assert.equal(response.otherDeadlines?.[0].kind, 'appointment');
const uncertain = scan('Date: 03/04/2027\nPay within 14 days of the date of this letter.');
assert.ok(uncertain.deadline.calc?.base?.ambiguous);
assert.match(uncertain.deadline.note!, /ambiguous/);
assert.ok(needsChecking(uncertain).includes('chk_date_ambiguous'));
const repaired = scan('Date: 2076-01-10\nPeriod 2026-01-02 to 2026-01-08\nPay within 10 days of the date of this letter.');
assert.match(repaired.deadline.calc?.base?.repaired!, /2076/);
assert.ok(needsChecking(repaired).includes('chk_date_repaired'));
const event = scan('Arrival: 03/04/2027\nCancel 48 hours before arrival.');
assert.ok(needsChecking(event).includes('chk_date_ambiguous'));

const working = scan('Date: 2027-03-01\nRespond within 3 working days of receipt.');
const workingCalc = working.deadline.calc!;
assert.match(renderCard(working, 'de'), /Dokumentdatum.*3 Arbeitstage/);
assert.match(renderCard(working, 'ar'), /تاريخ المستند.*أيام عمل/);
const enteredCalc = applyReceived(working, '2027-03-02', 'FR').deadline.calc!;
for (const lang of UI_LANGS.filter(l => l !== 'en')) {
  const fmt = (iso: string) => iso;
  const calc = (c: typeof workingCalc) => calcText(c, fmt, lang);
  const unknown = { ...workingCalc, base: null, resultIso: null };
  const before = calc({ ...unknown, anchor: 'arrival', direction: 'before', unit: 'hour', business: false });
  const after = calc(unknown);
  const lines = [before, after, calc(workingCalc), calc(enteredCalc), calcWarning(workingCalc, makeT(lang)),
    calcWarning(repaired.deadline.calc!, makeT(lang)), calcWarning(event.deadline.calc!, makeT(lang))];
  for (const unit of ['day', 'week', 'month'] as const) lines.push(calc({ ...unknown, unit, business: false }));
  assert.doesNotMatch(lines.join(' '), /\b(?:working|days?|weeks?|months?|hours?|document date|receipt date|after|before|misread|probably|holidays)\b|\{\w+\}/i, lang);
  if (lang === 'de') {
    assert.match(after, /3 Arbeitstage nach dem Empfangsdatum/);
    assert.match(before, /3 Stunden vor dem Anreisedatum/);
    assert.match(calc(workingCalc), /Dokumentdatum/);
    assert.match(calc(enteredCalc), /Empfangsdatum/);
  }
  if (lang === 'ar') {
    assert.match(after, /بعد تاريخ الاستلام.*أيام عمل/);
    assert.match(before, /قبل تاريخ الوصول.*ساعات/);
    assert.match(calc(workingCalc), /تاريخ المستند/);
    assert.match(calc(enteredCalc), /تاريخ الاستلام/);
  }
}

const twoRules = scan('Date: 2027-02-10\nPay by 2027-03-01.\nRespond within 30 days of receipt.');
const selected = { ...twoRules, deadline: selectDeadline(twoRules.otherDeadlines![0]) };
const receiptBox = (card: Card) => renderToStaticMarkup(createElement(ReceivedBox, { card, onChange() {} }));
assert.ok(!selected.deadline.edited);
assert.match(receiptBox(selected), /received-date/);
assert.equal(receiptBox({ ...selected, deadline: { ...selected.deadline, edited: true } }), '');
assert.equal(applyReceived(selected, '2027-02-12', 'FR').deadline.value, '2027-03-14');
assert.equal(addPage(selected, extra, 'en').deadline.calc?.anchor, 'receipt');
const oldZone = process.env.TZ;
try {
  process.env.TZ = 'Asia/Kolkata';
  assert.equal(localDateIso(new Date('2027-01-01T19:00Z')), '2027-01-02');
  process.env.TZ = 'America/New_York';
  assert.equal(localDateIso(new Date('2027-01-01T02:00Z')), '2026-12-31');
  // At least one of these zones is on a different calendar date from UTC.
  for (const zone of ['Pacific/Honolulu', 'Pacific/Kiritimati']) {
    process.env.TZ = zone;
    assert.ok(receiptBox(selected).includes(`max="${localDateIso()}"`));
  }
} finally {
  if (oldZone === undefined) delete process.env.TZ;
  else process.env.TZ = oldZone;
}
const letter = scan('Date: 01/03/2027\nRespond within 14 days of receipt.');
const deemedReceipt = applyReceived({ ...letter, docType: { ...letter.docType, value: 'tax_office' } }, '2027-03-05', 'DE');
assert.ok(needsChecking(deemedReceipt).includes('chk_date_ambiguous'));
assert.ok(!needsChecking(applyReceived(letter, '2027-03-05', 'FR')).includes('chk_date_ambiguous'));
const nowMs = Date.UTC(2027, 0, 1);
const activePro = { productIdentifier: PRO_PRODUCT_ID, expirationDate: new Date(nowMs + 1000).toISOString() };
assert.equal(entitlementExpiry([activePro], nowMs), nowMs + 1000);
assert.equal(entitlementExpiry([activePro], nowMs + 1000), 0);
assert.equal(entitlementExpiry([{ ...activePro, revocationDate: new Date(nowMs).toISOString() }], nowMs), 0);
assert.equal(entitlementExpiry([], nowMs), 0);
const dayMs = 86_400_000;
const grace = { ...activePro, subscriptionState: 'inGracePeriod', isActive: false, expirationDate: new Date(nowMs - dayMs).toISOString() };
assert.equal(entitlementExpiry([grace], nowMs), nowMs + 15 * dayMs);
assert.equal(entitlementExpiry([grace], nowMs + 15 * dayMs), 0);
assert.equal(entitlementExpiry([{ ...grace, gracePeriodExpirationDate: new Date(nowMs + 42).toISOString() }], nowMs), nowMs + 42);
assert.equal(entitlementExpiry([{ ...grace, gracePeriodExpirationDate: new Date(nowMs - 42).toISOString() }], nowMs), 0);
assert.equal(entitlementExpiry([{ ...grace, revocationDate: grace.expirationDate }], nowMs), 0);
assert.equal(entitlementExpiry([{ ...grace, subscriptionState: 'expired' }], nowMs), 0);
assert.equal(entitlementExpiry([{ ...grace, subscriptionState: 'inBillingRetryPeriod' }], nowMs), 0);
assert.equal(purchaseFailure(new Error('Transaction pending')), 'pending');
assert.equal(purchaseFailure('PENDING APPROVAL'), 'pending');
assert.equal(purchaseFailure('User cancelled'), 'cancelled');
assert.equal(purchaseFailure('Unknown error'), 'unavailable');
for (const introEligibility of [undefined, 0, 1, 2]) {
  assert.equal(offersFreeTrial({ introductoryPrice: { price: 0 }, introEligibility }), introEligibility === 2);
}
assert.equal(offersFreeTrial({ introductoryPrice: { price: 1 }, introEligibility: 2 }), false);

const savedFree = JSON.parse(JSON.stringify(letter)) as typeof letter;
assert.ok(savedFree.reply.docText);
assert.equal(canReadReply(savedFree, true), false);
assert.equal(canReadReply(savedFree, false), true);
const repliedFree = { ...savedFree, status: 'replied' as const, repliedAt: Date.now() };
assert.equal(canReadReply(repliedFree, true), false);
assert.equal(canReadReply({ ...repliedFree, status: 'waiting', followUpIso: followUpDateIso(7) }, true), false);
assert.equal(canReadReply({ ...repliedFree, followUpDismissed: true }, true), false);
assert.equal(canReadReply({ ...savedFree, status: 'waiting', followUpIso: '2030-01-01' }, true), false);
assert.equal(canReadReply({ ...savedFree, reply: { ...savedFree.reply, edited: true } }, true), true);

assert.equal(UI_LANGS.length, 18);
for (const lang of UI_LANGS) {
  for (const key of ['reset_pin', 'reset_confirm', 'clear_all', 'replace_reply', 'reset_failed', 'clear_failed'] as const) {
    const label = tv11(lang, key);
    assert.ok(label.trim(), lang + ' ' + key);
    if (lang !== 'en') assert.notEqual(label, tv11('en', key), lang + ' ' + key);
  }
  assert.ok(tv11(lang, 'lock_screen_sub', { n: 6 }).includes('6'));
  assert.equal(tv11(lang, 'rem_set_for', { n: 2, when: 'DATE' }).includes('DATE'), true);
}

const multilingual = ['مرحبا بالعالم', '中文信件', 'Україна', 'Łódź', 'हिन्दी', 'اردو', 'İstanbul', 'Việt Nam'];
assert.equal(needsUnicode('“Résumé” – € 25,00…'), false);
assert.ok(multilingual.every(needsUnicode));
const sampleCard = { ...letter, ocrText: ['Vector text', ...multilingual].join('\n') };
const headless = cardToPdf(sampleCard).output();
assert.ok(headless.includes('Vector text'));
for (const line of multilingual) {
  const char = Array.from(line).find(needsUnicode)!;
  assert.ok(headless.includes('U+' + char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')));
}

// Exercise browser drawing and actual jsPDF PNG embedding without a native canvas dependency.
const drawn: [string, string][] = [];
const canvas = {
  toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  getContext: () => ({
    canvas, direction: '', clearRect() {},
    measureText: (line: string) => ({ width: line.length * 16 }),
    fillText(line: string) { drawn.push([line, this.direction]); },
  }),
};
Object.assign(globalThis, { document: { createElement: () => canvas } });
const { jsPDF } = await import('jspdf');
// Inspect the actual coordinates supplied to jsPDF, including the PNG rectangles.
for (const snippet of ['Wide source description '.repeat(12), '資料'.repeat(100)]) {
  const doc = new jsPDF();
  const rightEdges: number[] = [];
  let bottom = 0;
  doc.addImage = ((_: string, format: string, x: number, y: number, w: number, h: number) => {
    if (format === 'JPEG') { assert.equal(x, 154); bottom = y + h; }
    else if (y < bottom) rightEdges.push(x + w);
    return doc;
  }) as typeof doc.addImage;
  const text = doc.text.bind(doc);
  doc.text = ((line: string, x: number, y: number) => {
    if (line.includes('source description') && y < bottom) rightEdges.push(x + doc.getTextWidth(line));
    return text(line, x, y);
  }) as typeof doc.text;
  cardToPdf({ ...letter, docType: { ...letter.docType, snippet } }, 'thumb', 'en', [], doc);
  assert.ok(rightEdges.length && Math.max(...rightEdges) < 154, String(rightEdges));
}
const rendered = cardToPdf(sampleCard).output();
assert.match(rendered, /\/Subtype \/Image/);
assert.ok(rendered.includes('Vector text'));
for (const line of multilingual) assert.ok(drawn.some(([text]) => text === line), line);
assert.ok(drawn.some(([text, dir]) => text === multilingual[0] && dir === 'rtl'));
drawn.length = 0;
cardsToPdf([], 'en', new Date(), [{
  id: 'test', createdAt: nowMs, category: 'passport', title: '护照', documentNumber: 'Б123',
  notes: 'موعد', expiryDate: '2028-01-01', actByDate: '2027-12-01', status: 'active', reminderDays: [],
}]).output();
assert.deepEqual(drawn.map(([line]) => line), ['护照', 'Б123', 'موعد']);
const renewals = (['active', 'renewed'] as const).map(status => ({
  id: status, createdAt: nowMs, category: 'passport' as const, title: 'Pass',
  expiryDate: '2028-01-01', actByDate: '2027-12-01', status, reminderDays: [],
}));
const germanBundle = cardsToPdf([], 'de', new Date(), renewals).output();
assert.match(germanBundle, /Aktiv/);
assert.match(germanBundle, /Verlängert/);
assert.doesNotMatch(germanBundle, /\b(active|renewed)\b/i);
drawn.length = 0;
const arabicBundle = cardsToPdf([], 'ar', new Date(), renewals).output();
assert.doesNotMatch(arabicBundle, /\b(active|renewed)\b/i);
for (const label of [makeT('ar')('bundle_cover_title'), 'نشط', 'تم التجديد']) assert.ok(drawn.some(([line]) => line === label));
cardToPdf(working, undefined, 'ar').output();
assert.ok(drawn.some(([line]) => line.includes('تاريخ المستند') && line.includes('أيام عمل')));
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => null }) } });
assert.throws(() => cardToPdf(sampleCard), /Unicode.*2D canvas/);
Reflect.deleteProperty(globalThis, 'document');
assert.equal(letter.deadline.value, '2027-03-15');
const received = addPage(applyReceived(letter, '2027-03-05', 'FR'), extra, 'en');
assert.equal(received.deadline.value, '2027-03-19');
for (const card of [received, deemedReceipt]) {
  const output = cardToPdf(card).output();
  assert.ok(output.includes('Receipt date you entered'));
  assert.ok(!output.includes('Start date in the document'));
}
assert.ok(cardToPdf(letter).output().includes('Start date in the document'));
assert.equal(received.deadline.calc?.base?.iso, '2027-03-05');
assert.equal(received.deadline.calc?.resultIso, received.deadline.value);
const usBill = scan('Pay $75.00 by 04/05/2027');
assert.equal(usBill.deadline.value, '2027-04-05');
assert.match(normalizeEn(usBill.ocrText), /April fifth/);
assert.match(normalizeEn('Pay £75.00 by 04/05/2027'), /May fourth/);
for (const event of ['arrival', 'departure', 'appointment']) {
  const policy = scan('Cancel 48 hours before ' + event);
  assert.equal(policy.deadline.value, null);
  assert.ok(policy.nextAction.text.includes(event + ' date'));
  assert.doesNotMatch(policy.nextAction.text, /received/);
}
const choices = scan('Reply by 2027-03-15\nAppointment: 2027-03-30');
assert.equal(choices.deadline.kind, 'deadline');
const alternative = choices.datesSeen[1];
assert.equal(alternative.kind, 'appointment');
const appointment = selectDeadline({ ...alternative, kind: alternative.kind });
assert.equal(appointment.kind, 'appointment');
assert.equal(appointment.note, undefined);
assert.equal(appointment.calc, undefined);

// Supply raster pixels in place of the browser canvas and run the actual page decoder.
const QR = await import('qrcode');
const { modules } = QR.create(generated.payload);
const size = (modules.size + 8) * 4;
const data = new Uint8ClampedArray(size * size * 4).fill(255);
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const row = (y >> 2) - 4, col = (x >> 2) - 4;
  if (row >= 0 && col >= 0 && row < modules.size && col < modules.size && modules.get(row, col)) {
    const offset = (y * size + x) * 4;
    data.fill(0, offset, offset + 3);
  }
}
Object.assign(globalThis, { document: { createElement: () => ({
  getContext: () => ({ drawImage() {}, getImageData: () => ({ data, width: size, height: size }) }),
}) } });
const bmp = { width: size, height: size, close() {} };
assert.equal(await readPageQr(bmp, true), null);
const decoded = await readPageQr(bmp, false);
assert.equal(decoded?.reference, 'NEW');
assert.equal(extractPages([digital, extra], 'en', 'en', decoded).payQr?.amount, 84);
assert.equal(addPage(letter, extra, 'en', decoded).payQr?.iban, form.iban.replace(/\s/g, ''));

// Native Vision reading order: weekday before an appointment date is not a letter dateline,
// and a table can put the clock after a date label with the time label on the next line.
{
  const tie = 'Cita para la toma de huellas\nDatos de la cita Jueves, 25 de febrero de 2027\nFecha:\n09:40\nHora: Lugar: ventanilla 4';
  const card = extractRules(tie, { userLanguage: 'en' });
  assert.equal(card.deadline.value, '2027-02-25');
  assert.equal(card.deadline.kind, 'appointment');
  assert.equal(card.deadline.appointmentTime, '09:40');
  const ink = 'Mahnung\nGesamtbetrag €1.234,56\n19.02.2027. Bitte überweisen Sie den Gesamtbetrag von €1.234,56 spätestens bis zum\nZahlungsinformationen';
  const due = extractRules(ink, { userLanguage: 'en' });
  assert.equal(due.deadline.value, '2027-02-19');
  const city = 'Lyon, le 25 septembre 2026\nFacture';
  assert.notEqual(extractRules(city, { userLanguage: 'en' }).deadline.value, '2026-09-25');
}
console.log('Release regression tests passed');
