import { entitlementExpiry, offersFreeTrial, PRO_PRODUCT_ID } from '../src/lib/pro';
import { canReadReply } from '../src/lib/saved';
import { UI_LANGS } from '../src/lib/types';
import { tv11 } from '../src/lib/v11-copy';
import { cardToPdf, cardsToPdf, needsUnicode } from '../src/lib/pdf';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Capacitor } from '@capacitor/core';
import { enableAppLock, loadAppLock, resetForgottenPin } from '../src/lib/applock';
import { linesToText } from '../src/lib/vision';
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
await assert.rejects(resetForgottenPin(async () => { throw new Error('transaction aborted'); }), /transaction aborted/);
assert.equal(loadAppLock().enabled, true);
assert.equal(loadAppLock().hash, lock.hash);
assert.equal(reloads, 0);
await resetForgottenPin(async () => {});
assert.equal(loadAppLock().enabled, false);
assert.equal(reloads, 1);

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
const { shareCancelled, launchFileGuard, setNotifDriverForTests, scheduleFollowUpReminder,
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
      const names = opts.path ? ['private.jpg'] : ['other.dat', 'LetterScan-cards-2026-01-01.pdf'];
      return { files: names.map(name => ({ name, type: 'file' })) };
    }
  },
});
const deliverBackup = () => deliverFile(new Blob(['{}'], { type: 'application/json' }), 'LetterScan-backup-test.json');
assert.equal(exportMessage(await deliverBackup(), 'Backup created'), 'Export cancelled.');
shareFailure = 'Error sharing item';
await assert.rejects(deliverBackup(), /Error sharing item/);
assert.deepEqual(removed, Array(2).fill('CACHE/LetterScan-backup-test.json'));
const { clearDocumentCopies } = await import('../src/lib/native');
await clearDocumentCopies();
assert.deepEqual(removed.slice(2).sort(), [
  'CACHE/LetterScan-cards-2026-01-01.pdf', 'DOCUMENTS/Inbox/private.jpg', 'TEMPORARY/LetterScan-cards-2026-01-01.pdf',
]);
Object.assign(Capacitor, { isNativePlatform: () => false });
assert.equal(exportMessage('shared', 'Backup created'), 'Backup created');
assert.match(readFileSync('public/privacy.html', 'utf8'), /iPhone app contacts GitHub.*optional natural voices/);

for (const first of ['event', 'launch'] as const) {
  const accept = launchFileGuard();
  const url = 'file:///Documents/Inbox/letter.pdf';
  assert.ok(accept(url, first, 0));
  assert.ok(!accept(url, first === 'event' ? 'launch' : 'event', 10));
  assert.ok(accept(url, 'event', 3000));
}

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
const { addPage, extractPages, readPageQr } = await import('../src/lib/pages');
const { applyReceived } = await import('../src/lib/receipt');
const { selectDeadline } = await import('../src/lib/extract/dates');
const { normalizeEn } = await import('../src/lib/tts/en-normalize');
const { parseManualAmount } = await import('../src/lib/saved');
const { moneyDirection } = await import('../src/lib/trust');
const { summaryParts } = await import('../src/lib/summary');
const { summaryText } = await import('../src/lib/share');
const { paymentDefaults, makeEpcPayload, parsePaymentQr } = await import('../src/lib/payqr');
const { PaymentBox } = await import('../src/components/V2Panels');
const { default: CardView } = await import('../src/components/CardView');
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const scan = (text: string) => extractRules(text, { userLanguage: 'en' });
type Card = ReturnType<typeof scan>;
const renderCard = (card: Card) => renderToStaticMarkup(createElement(CardView, {
  current: { card, thumbnail: '', saved: false }, onChange() {}, async onSave() {}, async onSteps() {}, onNew() {},
}));
const share = (card: Card) => summaryText(card, 'Bill', String, String);
assert.equal(scan('Montant à payer : 1\u202f234,56 €').amount.value?.amount, 1234.56);
for (const line of ['Amount due: -€50.00', 'Balance: -50.00', 'Amount due: -35.00 €', 'Amount due: − 35.00 €']) {
  assert.equal(scan(line).amount.value, null, line);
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

const digital = { text: 'Issued 2022-01-15\nEffective 2022-02-01\nExpires on 2028-02-01', confidence: 100 };
const extra = { text: 'Unrelated page', confidence: 85 };
const pdf = extractPages([digital], 'en', 'en');
assert.equal(pdf.deadline.value, '2028-02-01');
assert.equal(addPage(pdf, extra, 'en').deadline.value, '2028-02-01');
const letter = scan('Date: 01/03/2027\nRespond within 14 days of receipt.');
const nowMs = Date.UTC(2027, 0, 1);
const activePro = { productIdentifier: PRO_PRODUCT_ID, expirationDate: new Date(nowMs + 1000).toISOString() };
assert.equal(entitlementExpiry([activePro], nowMs), nowMs + 1000);
assert.equal(entitlementExpiry([activePro], nowMs + 1000), 0);
assert.equal(entitlementExpiry([{ ...activePro, revocationDate: new Date(nowMs).toISOString() }], nowMs), 0);
assert.equal(entitlementExpiry([], nowMs), 0);
for (const introEligibility of [undefined, 0, 1, 2]) {
  assert.equal(offersFreeTrial({ introductoryPrice: { price: 0 }, introEligibility }), introEligibility === 2);
}
assert.equal(offersFreeTrial({ introductoryPrice: { price: 1 }, introEligibility: 2 }), false);

const savedFree = JSON.parse(JSON.stringify(letter)) as typeof letter;
assert.ok(savedFree.reply.docText);
assert.equal(canReadReply(savedFree, true), false);
assert.equal(canReadReply(savedFree, false), true);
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
Reflect.deleteProperty(globalThis, 'document');
assert.equal(letter.deadline.value, '2027-03-15');
const received = addPage(applyReceived(letter, '2027-03-05', 'FR'), extra, 'en');
assert.equal(received.deadline.value, '2027-03-19');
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
console.log('Release regression tests passed');
