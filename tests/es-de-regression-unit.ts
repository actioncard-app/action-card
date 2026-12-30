import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractRules } from '../src/lib/extract';
import { findDeadline } from '../src/lib/extract/dates';
import { detectExtraStrong } from '../src/lib/extract/script';
import { LANG_SAMPLES } from '../src/lib/lang-samples';
import { addPage, classifyAddedPage } from '../src/lib/pages';
import { cardStatus } from '../src/lib/saved';
import { summaryParts } from '../src/lib/summary';
import { directionKey, moneyDirection, needsChecking } from '../src/lib/trust';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CardView from '../src/components/CardView';
import { UiLang, makeT } from '../src/lib/i18n';
import { fieldAction, formatMoney, typeLabelUi } from '../src/lib/templates';
import { UI_LANGS, type ActionCard, type DocType, type Lang } from '../src/lib/types';

interface Expected {
  date: string | null;
  type?: DocType;
  amount?: number;
  currency?: string;
  time?: string;
  full?: number;
  alt?: number;
  direction?: 'pay' | 'refund';
  base?: string;
}
const original: Expected[] = [
  { type: 'parking_fine', date: '2027-02-15', base: '2027-02-01', amount: 35, direction: 'pay' },
  { type: 'debt_collection', date: '2027-02-19', amount: 1234.56, direction: 'pay' },
  { type: 'visa_entry', date: '2027-02-18', time: '10:30' },
  { type: 'utility_bill', date: '2027-02-26', amount: 142.5, direction: 'refund' },
  { type: 'parking_fine', date: '2027-02-23', base: '2027-02-03', amount: 45, full: 90, direction: 'pay' },
  { type: 'rent_notice', date: '2027-02-22', amount: 1250, direction: 'pay' },
  { type: 'visa_entry', date: '2027-02-25', time: '09:40' },
  { type: 'utility_bill', date: null, amount: 0 },
];

// Verbatim final.ocr from web-check.json, including the viewer's confidence and page headings.
const ocr: string[] = JSON.parse(readFileSync(new URL('./fixtures/es-de.json', import.meta.url), 'utf8'));
function scanOriginal(raw: string) {
  const [, percent, body] = /^Full text read from the photo \(OCR confidence (\d+)%\)([\s\S]*)$/.exec(raw)!;
  const [first, ...more] = body.replace(/^— Page 1 —\n/, '').split(/\n\n— Page \d+ —\n/);
  const card = extractRules(first, { userLanguage: 'en', ocrConfidence: +percent });
  return more.reduce((c, text) => addPage(c, { text, confidence: +percent }, null), card);
}

const held: [Lang, string, Expected][] = [
  ['de', 'Konsulat\nAusgestellt am 08.04.2028\nTermin am 21. April 2028 um 8:05 Uhr. Keine Zahlung erforderlich.', { date: '2028-04-21', time: '08:05' }],
  ['es', 'Su cita será el día 3 de junio de 2029 a las 16:35. No se requiere ningún pago.', { date: '2029-06-03', time: '16:35' }],
  ['fr', 'Préfecture de Valbois\nRendez-vous le 14 juillet 2028 à 14h25. Apportez votre passeport.', { date: '2028-07-14', time: '14:25' }],
  ['it', 'Questura territoriale\nAppuntamento il 7 maggio 2030 alle 12:15. Portare il passaporto.', { date: '2030-05-07', time: '12:15' }],
  ['pt', 'Marcação para o dia 23 de março de 2029 às 17:20.', { date: '2029-03-23', time: '17:20' }],
  ['en', 'Your appointment\nDate: April 8, 2031\nTime: 2:45 PM\nOffice closes at 17:00.', { date: '2031-04-08', time: '14:45' }],
  ['fr', 'Facture de gaz\nConsommation 188,20 CHF\nAcomptes 215,00 CHF\nAvoir : 26,80 CHF\nVirement au plus tard le 09/05/2028.', { date: '2028-05-09', amount: 26.8, currency: 'CHF', direction: 'refund' }],
  ['it', 'Bolletta acqua\nTotale 64,60 €\nAcconti 80,00 €\nRimborso di 15,40 € entro il 19/06/2029.', { date: '2029-06-19', amount: 15.4, direction: 'refund' }],
  ['es', 'Factura de gas\nConsumo 92,10 €\nAnticipos 150,00 €\nSaldo a su favor: 57,90 €', { date: null, amount: 57.9, direction: 'refund' }],
  ['en', 'Water bill\nTotal due £87.30\nPaid £100.00\nRefund of £12.70 by 21 May 2029.', { date: '2029-05-21', amount: 12.7, currency: 'GBP', direction: 'refund' }],
  ['es', 'Multa de tráfico\nFecha de emisión: 26/03/2028\nFecha de notificación: 02/04/2028\nImporte completo: 160 €\nImporte reducido: 80 € dentro de los 10 días naturales siguientes a la notificación.', { date: '2028-04-12', base: '2028-04-02', amount: 80, full: 160, direction: 'pay' }],
  ['it', 'Verbale di accertamento\nData di notifica: 27/02/2028\nPagamento in misura ridotta entro 5 giorni dalla notifica: 63,00 €. Importo intero 90,00 €.', { date: '2028-03-03', base: '2028-02-27', amount: 63, full: 90, direction: 'pay' }],
  ['fr', 'Avis de contravention\nAmende forfaitaire 120 €\nAmende minorée 75 € à régler avant le 18 août 2030.\nAmende majorée 280 €', { date: '2030-08-18', amount: 75, full: 120, direction: 'pay' }],
  ['de', 'Bußgeldbescheid\nErmäßigter Betrag: 24 € zahlbar bis 06.05.2029\nDanach voller Betrag: 48 €', { date: '2029-05-06', amount: 24, full: 48, direction: 'pay' }],
  ['pt', 'Coima por estacionamento\nPagamento voluntário com redução: 32 € até 25/08/2028. Valor integral 64 €.', { date: '2028-08-25', amount: 32, full: 64, direction: 'pay' }],
  ['en', 'Parking fine\nFull amount $110.00. Reduced to $55.00 if paid by April 14, 2029.', { date: '2029-04-14', amount: 55, full: 110, currency: 'USD', direction: 'pay' }],
  ['de', 'Mieterhöhung ab 01.10.2028\nBisher 790 €\nNeue Miete 840 €\nAntwort bis zum 18.08.2028.', { type: 'rent_notice', date: '2028-08-18', amount: 840, direction: 'pay' }],
  ['fr', 'Révision du loyer\nAncien loyer 710 €\nNouveau loyer : 748 € par mois. Répondez avant le 16 juin 2029.', { type: 'rent_notice', date: '2029-06-16', amount: 748, direction: 'pay' }],
  ['it', 'Adeguamento del canone\nNuovo canone mensile 940 € a partire dal 01/10/2028. Rispondere entro il 22/09/2028.', { type: 'rent_notice', date: '2028-09-22', amount: 940, direction: 'pay' }],
  ['pt', 'Senhorio — atualização da renda\nNova renda 680 €. Responda até 12/11/2028.', { type: 'rent_notice', date: '2028-11-12', amount: 680, direction: 'pay' }],
  ['en', 'Lease renewal\nNew monthly rent £975. Please reply by 20 December 2028.', { type: 'rent_notice', date: '2028-12-20', amount: 975, alt: 9.75, currency: 'GBP', direction: 'pay' }],
  ['fr', 'Facture de gaz acquittée\nTotal TTC 98,20 €\nReste à payer 0,00 €', { date: null, amount: 0 }],
  ['de', 'Stromrechnung bereits bezahlt\nGesamtbetrag 114,76 €\nZu zahlen: 0 €', { date: null, amount: 0 }],
  ['it', 'Bolletta gas\nFattura saldata\nImporto da pagare: €0,00', { date: null, amount: 0 }],
  ['pt', 'Fatura de gás\nFatura paga. Valor a pagar R$ 0,00', { date: null, amount: 0, currency: 'BRL' }],
  ['en', 'Electricity bill\nPaid in full. Amount due: $0', { date: null, amount: 0, currency: 'USD' }],
  ['de', 'Bescheiddatum: 28.12.2029\nBitte antworten Sie binnen 12 Tagen ab dem Datum des Schreibens.', { date: '2030-01-09', base: '2029-12-28' }],
  ['fr', 'Date d’émission : 18/05/2030\nDate de notification : 24/05/2030\nRépondez dans un délai de 12 jours à compter de la date de notification.', { date: '2030-06-05', base: '2030-05-24' }],
  ['en', 'Energy bill\nPrevious credit balance: $14.00\nAmount due: $39.50\nThis invoice must be paid in full by July 19, 2031.', { date: '2031-07-19', amount: 39.5, currency: 'USD', direction: 'pay' }],
  ['de', 'Übergabeprotokoll der Wohnung\nVermieter und Mieter prüfen die Räume.', { type: 'rental_move_in', date: null }],
  ['fr', 'État des lieux\nBailleur et locataire signent cet inventaire.', { type: 'rental_move_in', date: null }],
  ['es', 'Acta de entrega de vivienda\nArrendador y arrendatario verifican el inventario.', { type: 'rental_move_in', date: null }],
];

function verify(c: ActionCard, e: Expected) {
  const dir = moneyDirection(c);
  const action = c.nextAction.text;
  const summary = summaryParts(c, { date: String, money: String, type: 'test', lang: null })[1];
  if (e.type) assert.equal(c.docType.value, e.type);
  assert.equal(c.deadline.value, e.date);
  if (e.base) assert.equal(c.deadline.confidence, 'low');
  else if (e.date) assert.ok(['high', 'medium'].includes(c.deadline.confidence!));
  if (e.base) {
    assert.equal(c.deadline.calc?.base?.iso, e.base);
    assert.ok(!needsChecking(c).includes('chk_from_receipt'));
  }
  assert.equal(c.amount.value?.amount, e.amount);
  if (e.amount !== undefined) assert.equal(c.amount.value?.currency, e.currency ?? 'EUR');
  if (e.direction) assert.equal(dir.value, e.direction);
  if (e.time) {
    assert.equal(c.deadline.kind, 'appointment');
    assert.equal(c.deadline.appointmentTime, e.time);
    assert.equal(summary.key, 'sum_appt');
    assert.ok(summary.vars.date.includes(e.time) && action.includes(e.time));
    assert.doesNotMatch(action, /pay/i);
  }
  if (e.direction === 'refund') {
    assert.match(action, /No payment needed.*bank account.*refund/);
    assert.match(summary.key, /^sum_refund/);
  }
  if (e.full) {
    assert.equal(c.amount.fullAmount, e.full);
    assert.equal(summary.key, 'sum_discount');
    assert.ok(action.includes(formatMoney(e.full, e.currency ?? 'EUR', 'en')));
  }
  if (e.type === 'rent_notice') {
    assert.match(action, /reply in writing/i);
    assert.equal(c.amount.value?.alt, e.alt);
    assert.equal(summary.key, e.alt ? 'sum_act_by' : 'sum_rent');
  }
  if (e.amount === 0) {
    assert.equal(directionKey(dir), 'dir_none');
    assert.equal(summary.key, 'sum_zero');
    assert.equal(cardStatus(c), 'resolved');
    assert.match(action, /No payment.*records/);
    assert.ok(!needsChecking(c).includes('chk_direction_unclear'));
  }
}
function report(name: string, tests: (() => void)[]) {
  let passed = 0;
  tests.forEach((test, i) => {
    try { test(); passed++; } catch (error) { console.error(name, i + 1, error); process.exitCode = 1; }
  });
  console.log(name + ' accuracy: ' + passed + '/' + tests.length + ' (' + (100 * passed / tests.length).toFixed(1) + '%)');
}
assert.equal(ocr.length, original.length);
report('Original 8', original.map((e, i) => () => {
  const c = scanOriginal(ocr[i]);
  verify(c, e);
  if (i === 1) assert.equal(c.pages?.length, 2);
  const html = renderToStaticMarkup(createElement(UiLang.Provider, { value: 'en' }, createElement(CardView, {
    current: { card: c, thumbnail: '', saved: false }, onChange() {}, async onSave() {}, async onSteps() {}, onNew() {},
  })));
  if (e.time) {
    assert.ok(html.includes('class="sum-value">' + e.time + '<'));
    assert.ok(c.deadline.snippet?.includes(e.time));
    assert.ok(moneyDirection(c).noPayment);
    assert.ok(!needsChecking(c).includes('chk_no_amount'));
  }
  if (e.date && !e.base) assert.equal(c.deadline.confidence, 'high');
  if (e.direction === 'refund') assert.match(html, /data-testid="summary-direction">Refund to you/);
  if (e.full) assert.match(html, /full amount is €90.00/);
  if (e.type === 'rent_notice') {
    assert.match(html, /€1,250.00 per month/);
    assert.doesNotMatch(html, /Photograph every room|asks you to pay/);
  }
  if (e.amount === 0) {
    assert.match(html, /data-testid="summary-direction">Nothing to pay/);
    assert.match(html, /st-resolved active/);
  }
  for (const lang of UI_LANGS) {
    if (lang !== 'en') assert.notEqual(typeLabelUi('rent_notice', lang), typeLabelUi('rent_notice', 'en'));
    assert.ok(makeT(lang)('dir_none'));
    assert.doesNotMatch(fieldAction(c, lang) ?? '', /\{\w+\}/);
  }
}));
report('Held-out', held.map(([docLanguage, text, e]) => () => verify(extractRules(text, { userLanguage: 'en', docLanguage }), e)));

const page = (text: string) => ({ text, confidence: 91 });
const [p1, p2] = ocr[1].split(/— Page \d+ —\n/).slice(1);
const inkasso = extractRules(p1, { userLanguage: 'en' });
assert.equal(classifyAddedPage(inkasso, page(p1)), 'duplicate');
const noisy = p1.replace(/Inkasso/g, 'lnkasso').replace('Forderung', 'F0rderung').replace(/\n/g, ' ').replace('04.01', '04.O1');
assert.equal(classifyAddedPage(inkasso, page(noisy)), 'duplicate');
assert.equal(classifyAddedPage(inkasso, page(p2)), null);
const both = addPage(inkasso, page(p2), null);
assert.equal(classifyAddedPage(both, page(noisy)), 'duplicate');
assert.equal(classifyAddedPage(both, page(p2)), 'duplicate');
assert.equal(both.deadline.value, '2027-02-19');
assert.equal(both.amount.value?.amount, 1234.56);

const tie = scanOriginal(ocr[6]);
const bill = page(scanOriginal(ocr[7]).ocrText);
const answerKey = page('Answer key\nPrint single-sided at actual size on US Letter. Scan each letter separately, not this page. For every letter, also check the reply draft in the original language and English.\nDeadline: 15 Feb 2027');
assert.equal(classifyAddedPage(tie, bill), 'different');
assert.equal(classifyAddedPage(tie, answerKey), 'different');
const mixed = addPage(addPage(tie, bill, null), answerKey, null);
assert.equal(mixed.pages?.length, 3);
assert.deepEqual(mixed.docType, tie.docType);
assert.deepEqual(mixed.deadline, tie.deadline);
assert.equal(classifyAddedPage(tie, page('Número de expediente: XYZ-99234\nPágina 2')), 'different');
const utility = 'Factura de gas\nImporte a pagar: 40,00 €';
assert.equal(classifyAddedPage(tie, page(utility)), 'different');
assert.equal(classifyAddedPage(tie, page('Página 2\n' + utility)), null);
assert.equal(classifyAddedPage(tie, page('Referencia: TEST-TIE-270305\n' + utility)), null);
const iban = 'IBAN DE89 3704 0044 0532 0130 00';
const withIban = extractRules(tie.ocrText + '\n' + iban, { userLanguage: 'en' });
assert.equal(classifyAddedPage(withIban, page(utility + '\n' + iban)), null);

for (const time of ['Hora: 09.40', 'Hora 09:40 h']) {
  const text = tie.ocrText.replace('Datos de la cita\nFecha: Jueves,', 'Datos de la cita:\n\n\nFecha: Jueves').replace('Hora: 09:40', time);
  const card = extractRules(text, { userLanguage: 'en', ocrConfidence: 82 });
  verify(card, original[6]);
  assert.equal(card.deadline.confidence, 'high');
}
console.log('Add-page and noisy TIE checks passed');

const deadline = (text: string) => findDeadline(text, 'unknown', null).field;
for (const [date, time] of [
  ['Cita: 24 de marzo de 2028', 'E\n1 Hora: 9:15'],
  ['Appuntamento 24/03/2028', 'E\ni i alle ore 9:15'],
  ['Termin 24.03.2028', 'um 09.15 Uhr'],
  ['Rendez-vous 24/03/2028', 'à 9 h 15'],
  ['Agendamento 24/03/2028', 'às 9:15h'],
  ['Appointment 2028-03-24', 'at 9:15 AM'],
]) {
  const result = deadline(date + ' ' + time + '\nOffice hours: 10:00');
  assert.equal(result.appointmentTime, '09:15', time);
  assert.equal(result.snippet, (date + ' ' + time).replace('\n', ' / '));
}
const appointment = 'Appointment 24/03/2028 ';
assert.equal(deadline(appointment + 'à 9 h').appointmentTime, '09:00');
assert.equal(deadline(appointment + 'um 14 Uhr').appointmentTime, '14:00');
for (const cue of ['alle', 'ore', 'ora', 'orario', 'a las', 'heure', 'uhrzeit', 'time']) {
  assert.equal(deadline(appointment + cue + ': 14:05').appointmentTime, '14:05', cue);
}
for (const tail of ['Office hours: 10:30', 'E\n1 Desk: 10:30', '. Time: 10:30', '; at 10:30',
  '25.03.2028 at 10:30', 'E\n\nTime: 10:30', 'x '.repeat(12) + 'at 10:30', 'at 25:00']) {
  assert.equal(deadline(appointment + tail).appointmentTime, undefined, tail);
}

for (const [lang, sample] of Object.entries(LANG_SAMPLES)) {
  assert.equal(deadline(sample).value, '2026-11-06', lang);
}
for (const cue of ['Son ödeme tarihi', 'son odeme tarihi', 'en geç', 'son tarih', 'vade tarihi', 'ödeme tarihi',
  'Termin płatności', 'platne do', 'do dnia', 'nie później niż', 'Data scadentă', 'Hạn thanh toán',
  'Takdang petsa', 'Срок оплаты', 'Термін оплати', 'تاريخ الاستحقاق', 'مهلت پرداخت', 'آخری تاریخ', 'देय तिथि', '截止日期']) {
  const result = deadline('01.02.2028\n' + cue + ': 24.03.2028');
  assert.equal(result.value, '2028-03-24', cue);
  assert.equal(result.kind, 'deadline', cue);
}
assert.equal(deadline('срок оплатывая 24.03.2028').value, null);
assert.equal(deadline('غیرمهلت پرداخت 24.03.2028').value, null);

const prose = 'Please keep this copy for your records and contact us if you have any questions.';
const foreign = 'Bitte lesen Sie die Hinweise auf der letzten Seite und senden Sie uns Ihre Antwort.';
const main = extractRules(prose, { userLanguage: 'en' });
assert.equal(classifyAddedPage(main, page(foreign)), 'different');
for (const marker of ['Seite 2', 'Continued', 'Página 12']) {
  assert.equal(classifyAddedPage(main, page(marker + '\n' + foreign)), null);
}
for (const id of ['Ref. AB-98765', iban]) {
  const first = extractRules(prose + '\n' + id, { userLanguage: 'en' });
  assert.equal(classifyAddedPage(first, page(foreign + '\n' + id)), null);
}
assert.equal(classifyAddedPage(main, page('die der und sie 100 200 300 400 500 600 700 800 900')), null);
assert.equal(detectExtraStrong(prose + ' ı ı ı'), null);
assert.equal(classifyAddedPage(main, page('We will send you the details of your request by post. ı ı ı')), null);
assert.equal(classifyAddedPage(main, page('We will send you the details of your request by post. ıx ıy')), null);
