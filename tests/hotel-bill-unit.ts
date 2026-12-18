// Regression tests (Dec 2026): (1) a letter saying the HOTEL cancelled the stay must not tell the guest to cancel;
// (2) "Factura de electricidad" (and similar bill titles) must be recognised as a utility bill.
import assert from 'node:assert/strict';
import { extractRules } from '../src/lib/extract/index.ts';
import { hotelStatus } from '../src/lib/extract/hotel.ts';
import { stepsFor } from '../src/lib/steps.ts';
import { LANGS } from '../src/lib/types.ts';
let n = 0, bad = 0;
const ok = (name: string, f: () => void) => { try { f(); n++; console.log('PASS ', name); } catch (e) { bad++; console.log('FAIL ', name, '-', (e as Error).message.split('\n')[0]); } };

const FR_HOTEL = "Annulation de votre réservation\nHôtel Exemple - MODÈLE\nRéservation n° 7731-EX\nNous sommes au regret d'annuler votre séjour du 05/01/2027 au 08/01/2027.\nMontant remboursé : 240,00 €\nPour être remboursé, confirmez vos coordonnées bancaires avant le 24/12/2026.\nCordialement, La direction";
const ES_BILL = "Factura de electricidad\nEnergía Ejemplo S.A. - MUESTRA\nFactura n° 2026-00417-EX\nPeriodo: noviembre\nImporte total: 87,45 €\nFecha límite de pago: 25.12.2026.\nPague en su banco o en la app indicando el número de factura.";

const hotelByProperty: Record<string, string> = {
  fr: FR_HOTEL,
  de: 'Stornierung Ihrer Buchung\nHotel Beispiel\nLeider müssen wir Ihren Aufenthalt vom 02.01.2027 bis 06.01.2027 stornieren.\nWir erstatten Ihnen 912,00 EUR.\nBitte teilen Sie uns Ihre Bankverbindung bis zum 19.12.2026 mit.',
  es: 'Cancelación de su reserva\nHotel Ejemplo\nLamentamos comunicarle que hemos cancelado su estancia.\nLe reembolsaremos 240,00 €.\nConfirme sus datos bancarios antes del 24/12/2026.',
  it: "Cancellazione della sua prenotazione\nHotel Esempio\nSiamo spiacenti di comunicarle che abbiamo dovuto cancellare il suo soggiorno.\nRimborso: € 240,00\nConfermi le sue coordinate bancarie entro il 24/12/2026.",
  pt: 'Cancelamento da sua reserva\nHotel Exemplo\nLamentamos informar que tivemos de cancelar a sua estadia.\nValor a reembolsar: 240,00 €\nConfirme os seus dados bancários até 24/12/2026.',
  en: 'Cancellation of your booking\nExample Hotel\nWe regret to inform you that we have had to cancel your stay.\nRefund: $229.00\nPlease confirm your bank details by 24/12/2026.',
};
const policy: Record<string, string> = {
  fr: "Hôtel du Port - Marseille\nConfirmation de réservation\nConditions d'annulation :\nAnnulation sans frais jusqu'au 28/11/2026 à 18h.\nPassé ce délai, la totalité du séjour sera facturée : 312,00 €.",
  de: 'Hotel Alpenblick Garmisch\nBuchungsbestätigung\nStornierungsbedingungen:\nEine kostenlose Stornierung ist bis zum 19.12.2026 möglich. Danach berechnen wir eine Stornogebühr von 729,60 EUR.',
  en: 'The Harbor View Hotel - Boston\nReservation confirmation\nCancellation policy:\nFree cancellation until 11/13/2026.\nCancellations made after this date are subject to a cancellation fee of $229.00.',
  it: 'Hotel Bellavista - Firenze\nConferma di prenotazione\nPolitica di cancellazione\nLa cancellazione è gratuita entro il 7 novembre 2026.\nDopo tale data verrà addebitata una penale di € 145,00.',
  es: 'Hotel Ejemplo\nConfirmación de reserva\nPolítica de cancelación:\nCancelación gratuita hasta el 28/11/2026.\nDespués se cobrará la primera noche: 120,00 €.',
  pt: 'Hotel Exemplo\nConfirmação de reserva\nPolítica de cancelamento:\nCancelamento gratuito até 28/11/2026.\nApós essa data será cobrada a primeira noite: 120,00 €.',
};
const guest = {
  requested: 'Example Hotel\nAs requested, we have cancelled your reservation.',
  fr_guest_cancelled: "Hôtel du Port\nConfirmation d'annulation\nNous vous confirmons l'annulation de votre réservation n° 77-4410 à votre demande.\nLe remboursement de 312,00 € sera effectué sur votre carte.",
  en_guest_cancelled: 'Example Hotel\nCancellation confirmation\nYour booking 883201 has been cancelled as requested.\nYour refund of $229.00 will be issued to your card.',
};
const GUEST_ADVICE = /If you might not go|free-cancellation deadline/;

for (const [lang, text] of Object.entries(hotelByProperty)) {
  ok(`hotel cancelled by property (${lang}): type hotel_cancellation`, () => {
    assert.equal(extractRules(text, { userLanguage: 'en' }).docType.value, 'hotel_cancellation');
  });
  ok(`hotel cancelled by property (${lang}): next step is about the refund, not "cancel"`, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.match(c.nextAction.text, /^The hotel cancelled your stay\..*whether a refund applies/);
    assert.doesNotMatch(c.nextAction.text, GUEST_ADVICE);
  });
  ok(`hotel cancelled by property (${lang}): steps and reply do not ask the guest to cancel`, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.doesNotMatch(stepsFor(c).join(' '), /cancel before|Decide whether you keep/i);
    assert.doesNotMatch(c.reply.docText, /souhaite annuler|möchte meine Reservierung|Deseo cancelar|desidero cancellare|Gostaria de cancelar|would like to cancel/);
  });
}
ok('French hotel letter: deadline stays 24 Dec 2026 and amount 240 EUR', () => {
  const c = extractRules(FR_HOTEL, { userLanguage: 'en' });
  assert.equal(c.deadline.value, '2026-12-24'); assert.equal(c.amount.value?.amount, 240);
  assert.match(c.nextAction.text, /before 24 December 2026/);
});
for (const L of LANGS) {
  ok(`hotel cancelled by property: next step, steps and reply translated in ${L}`, () => {
    const c = extractRules(FR_HOTEL, { userLanguage: L });
    const en = extractRules(FR_HOTEL, { userLanguage: 'en' });
    assert.ok(c.nextAction.text.length > 20);
    if (L !== 'en') assert.notEqual(c.nextAction.text, en.nextAction.text);
    assert.equal(stepsFor(c).length, 3);
    assert.ok(c.reply.userText.length > 20);
    assert.doesNotMatch(c.nextAction.text + stepsFor(c).join(' '), /\{date\}/);
  });
}
for (const [k, text] of Object.entries(policy)) {
  ok(`active booking policy (${k}): keeps the existing guest advice`, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.equal(c.docType.value, 'hotel_cancellation');
    assert.equal(hotelStatus(text), 'active');
    assert.match(c.nextAction.text, GUEST_ADVICE);
  });
}

ok('Spanish "Factura de electricidad": utility_bill, deadline 25 Dec 2026, 87.45 EUR, pay next step', () => {
  const c = extractRules(ES_BILL, { userLanguage: 'en' });
  assert.equal(c.docType.value, 'utility_bill');
  assert.equal(c.deadline.value, '2026-12-25'); assert.equal(c.amount.value?.amount, 87.45);
  assert.match(c.nextAction.text, /pay €87\.45 by 25 December 2026/);
});
for (const [name, text] of Object.entries({
  'es Factura eléctrica': 'Factura eléctrica\nTotal a pagar: 54,20 €\nFecha de cargo: 20/12/2026',
  "fr Facture d'énergie": "Facture d'énergie\nÉlectricité - décembre\nNet à payer : 65,30 €\nÀ régler avant le 20/12/2026",
  'pt Fatura da luz': 'Fatura da luz\nTotal a pagar: 60,00 €\nPague até 20/12/2026',
})) {
  ok(`${name}: utility_bill`, () => { assert.equal(extractRules(text, { userLanguage: 'en' }).docType.value, 'utility_bill'); });
}


for (const word of ['electricldad', 'e1ectricidad']) {
  const title = 'Factura de ' + word;
  ok('OCR bill title ' + title, () => {
    assert.equal(extractRules(title, { userLanguage: 'en' }).docType.value, 'utility_bill');
    const c = extractRules(ES_BILL.replace('electricidad', word), { userLanguage: 'en' });
    assert.match(c.nextAction.text, /pay €87\.45 by 25 December 2026/);
  });
  for (const request of [
    'Para acreditar su domicilio, aporte una ',
    'SEPE — Presente una\n',
    'CAF — Veuillez fournir une\n',
    'Estimado inquilino, envíe una\n',
  ]) {
    ok('proof request with OCR slip ' + request + title, () => {
      const c = extractRules(request + title + ' antes del 25/12/2026.', { userLanguage: 'en' });
      assert.notEqual(c.docType.value, 'utility_bill');
    });
  }
}

for (const text of [
  ...["d'annuler", 'd annuler', "d' annuler", 'd’ annuler'].flatMap(verb => {
    const body = `Nous sommes au regret ${verb} votre séjour.`;
    return [body, "Confirmation d'annulation\n" + body];
  }),
  'Unfortunately the room is no longer available, so we have cancelled your reservation.',
  'Wir bedauern, Ihnen mitteilen zu müssen, dass wir Ihre Reservierung stornieren müssen.',
  'Due to flooding, we are unable to honour your reservation and have cancelled it.',
]) {
  ok('explicit hotel cancellation ' + text, () => {
    assert.equal(hotelStatus(text), 'property');
    const c = extractRules('Hotel Exemple\n' + text, { userLanguage: 'en' });
    assert.match(c.nextAction.text, /^The hotel cancelled your stay\./);
  });
}

// Review additions: policy wording must not be read as "the hotel cancelled", and a policy date is not the refund deadline.
for (const [name, text] of Object.entries({
  de: 'Hotel Beispiel\nWir haben Ihre Buchung bestätigt.',
  en: 'Example Hotel\nWe are pleased to confirm your reservation. Cancellation policy…',
  fr: 'Hôtel Exemple\nNous sommes désolés que vous deviez annuler votre séjour.',
  es: 'Hotel Ejemplo\nLamentamos que tenga que cancelar su reserva.',
  it: 'Hotel Esempio\nCi dispiace che Lei debba cancellare la sua prenotazione.',
  sympathy: 'Example Hotel\nWe are sorry you have to cancel your reservation.',
  bedauern: 'Hotel Beispiel\nWir bedauern, dass Sie Ihre Reservierung stornieren müssen.',
  confirmedBooking: 'Hotel Beispiel\nWir freuen uns, dass wir Ihre Reservierung bestätigen können.',
  negated: 'Example Hotel\nWe have not cancelled your reservation.',
  fee: 'Example Hotel\nThere is no cancellation fee.',
  unable: 'Example Hotel\nWe were unable to cancel your reservation.',
  unavailable: 'Example Hotel\nIf the room is no longer available, we have to cancel your booking.',
  noLongerCancelled: 'Example Hotel\nYour reservation is no longer cancelled by the hotel.',
  possibleGerman: 'Hotel Beispiel\nEs kann sein, dass wir Ihre Reservierung stornieren müssen.',
  conditionalGerman: 'Hotel Beispiel\nFalls wir Ihre Reservierung stornieren müssen, informieren wir Sie.',
  possible: 'Example Hotel\nYour booking may be cancelled by the hotel in case of non-payment.',
  passive: 'Example Hotel\nIf your reservation is cancelled, we will send a cancellation confirmation.',
  conditional: 'Example Hotel\nIf we have to cancel your booking, you will be notified.',
  'en we have a cancellation policy': 'Example Hotel\nReservation confirmation\nWe have a flexible cancellation policy: free cancellation until 11/13/2026.',
  'en we are happy to offer free cancellation': 'Example Hotel\nWe are happy to offer free cancellation up to 24 hours before arrival.',
  'en we were unable to cancel': 'Example Hotel\nReservation confirmation\nWe were unable to cancel the extra night. Cancellation policy below.',
  "fr conditions d'annulation + regrettons": "Hôtel du Port\nNous regrettons, mais les conditions d'annulation s'appliquent.\nAnnulation sans frais jusqu'au 28/11/2026.",
  'es lamentamos + política de cancelación': 'Hotel Ejemplo\nLamentamos comunicarle que, según nuestra política de cancelación, se aplicará un cargo si cancela después del 28/11/2026.',
  'it spiacenti + cancellazione tardiva': 'Hotel Esempio\nSiamo spiacenti, ma in caso di cancellazione tardiva verrà addebitata la prima notte.',
  'de wir haben Ihre Buchung erhalten': 'Hotel Beispiel\nBuchungsbestätigung\nWir haben Ihre Buchung erhalten. Kostenlose Stornierung bis 19.12.2026.',
  'pt no-show temos de cancelar': 'Hotel Exemplo\nConfirmação de reserva\nCancelamento gratuito até 28/11/2026.',
})) {
  ok(`policy wording (${name}): keeps the guest advice`, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.equal(hotelStatus(text), 'active');
    assert.match(c.nextAction.text, GUEST_ADVICE);
  });
}
ok('hotel cancelled + policy date + refund date: deadline is the refund date, not the policy date', () => {
  const c = extractRules('Example Hotel\nWe regret to inform you that we have had to cancel your stay.\nCancellation policy: free cancellation until 11/13/2026.\nRefund: $229.00\nPlease confirm your bank details by 12/20/2026.', { userLanguage: 'en' });
  assert.equal(c.deadline.value, '2026-12-20');
  assert.match(c.nextAction.text, /before 20 December 2026/);
});
ok('hotel cancelled + only a policy date: no deadline shown, no-date refund advice', () => {
  const c = extractRules('Hotel Beispiel\nLeider müssen wir Ihren Aufenthalt stornieren.\nStornierungsbedingungen: kostenlose Stornierung bis 19.12.2026.\nErstattung: 300,00 EUR', { userLanguage: 'en' });
  assert.equal(c.deadline.value, null);
  assert.match(c.nextAction.text, /^The hotel cancelled your stay/);
  assert.doesNotMatch(c.nextAction.text, /19 December/);
});

const proof = [
  ['unknown', 'Para acreditar su domicilio, aporte una factura de electricidad antes del 25/12/2026.'],
  ['benefits_office', 'SEPE — Para completar su expediente, presente una factura de electricidad antes del 25/12/2026.'],
  ['benefits_office', 'CAF — Veuillez fournir une facture d’énergie avant le 25/12/2026.'],
  ['unknown', 'Veuillez fournir une facture d’énergie'],
  ['unknown', 'Para acreditar su domicilio, aporte una\nfactura de electricidad antes del 25/12/2026.'],
  ['unknown', 'Please provide an electricity bill as proof of address.'],
  ['unknown', 'Veuillez fournir une facture d’électricité.'],
  ['unknown', 'Apresente uma fatura da luz.'],
  ['unknown', 'Documentos necesarios para acreditar su domicilio:\nFactura de electricidad'],
];
for (const [type, text] of proof) {
  ok('supporting document: ' + text, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.equal(c.docType.value, type);
    assert.doesNotMatch([c.nextAction.text, ...stepsFor(c), c.reply.userText].join(' '), /meter readings|then pay|pay the amount/i);
  });
}

const bankTerms = /bank details|bankverbindung|coordonnées bancaires|datos bancarios|coordinate bancarie|dados bancários/i;
for (const text of [
  "Hôtel Exemple\nConfirmation d’annulation\nNous sommes au regret d’annuler votre séjour.",
  "Hôtel Exemple\nNous avons annulé votre réservation en raison de travaux.",
  "Hotel Esempio\nLa prenotazione è stata cancellata dalla struttura.",
  "Hotel Exemplo\nCancelámos a sua reserva devido a obras.",
  'Example Hotel\nWe have cancelled your stay. No payment was taken. No action is required.',
  'Example Hotel\nWe have cancelled your stay. Your refund will automatically go back to your card by 25/12/2026.',
  'Example Hotel\nWe have cancelled your stay. We will send your refund by 25/12/2026.',
  'Example Hotel\nWe have cancelled your stay. No need to confirm your bank details by 25/12/2026.',
  'Example Hotel\nWe have cancelled your stay. Do not send your bank details by 25/12/2026.',
  'Example Hotel\nWe have cancelled your stay. Free cancellation until 25/12/2026. Refund: $100.',
  'Example Hotel\nWe have cancelled your stay. Free cancellation up to 14 days before arrival.',
]) {
  ok('property cancellation without an action deadline: ' + text, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.match(c.nextAction.text, /^The hotel cancelled your stay\..*whether a refund applies/);
    assert.equal(c.deadline.value, null);
    assert.equal(c.deadline.calc, undefined);
    assert.deepEqual(c.otherDeadlines, []);
    assert.doesNotMatch([c.nextAction.text, ...stepsFor(c), c.reply.userText, c.reply.docText].join(' '), bankTerms);
    assert.doesNotMatch(c.nextAction.text, /To get your refund|by the date|before |Verify the request/);
  });
}

const languageChecks = {
  en: [/Keep the cancellation confirmation/, /refund or charges/, /trusted contact/],
  de: [/Stornierungsbestätigung/, /Erstattung/, /vertrauenswürdige/],
  fr: [/confirmation d’annulation/, /remboursement/, /fiable/],
  es: [/confirmación de cancelación/, /reembolso/, /confianza/],
  it: [/conferma di cancellazione/, /rimborso|rimborsi/, /affidabile/],
  pt: [/confirmação do cancelamento/, /reembolso/, /confiança/],
};
for (const L of LANGS) {
  ok('confirmed cancellation and neutral reply in ' + L, () => {
    const [keep, refund, verify] = languageChecks[L];
    const c = extractRules(guest.en_guest_cancelled, { userLanguage: L });
    assert.match(c.nextAction.text, keep);
    const auto = extractRules('Example Hotel\nWe have cancelled your stay. No action required. Refunds are automatic.', { userLanguage: L });
    for (const card of [c, auto]) {
      assert.match(stepsFor(card).join(' '), refund);
      assert.match(card.reply.userText, refund);
      assert.doesNotMatch([card.nextAction.text, ...stepsFor(card), card.reply.userText].join(' '), bankTerms);
    }
    const dated = extractRules(FR_HOTEL.replace('coordonnées bancaires', 'coordonnées\nbancaires'), { userLanguage: L });
    assert.match(dated.nextAction.text, verify);
    assert.match(stepsFor(dated).join(' '), verify);
    assert.match(stepsFor(dated).join(' '), bankTerms);
  });
}
for (const text of Object.values(guest)) {
  ok('guest cancellation already confirmed: ' + text, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.match(c.nextAction.text, /Keep the cancellation confirmation.*refund or charges/);
    assert.doesNotMatch(c.reply.docText, /souhaite annuler|would like to cancel/);
    assert.doesNotMatch(stepsFor(c).join(' '), /cancel before|Decide whether you keep/i);
  });
}

ok('a refund claim deadline does not imply a request for bank details', () => {
  const c = extractRules('Example Hotel\nWe have cancelled your stay. Please claim your refund by 20/12/2026. Free cancellation until 15/12/2026.', { userLanguage: 'en' });
  assert.equal(c.deadline.value, '2026-12-20');
  assert.doesNotMatch([c.nextAction.text, ...stepsFor(c), c.reply.docText].join(' '), bankTerms);
});
for (const [lang, text] of Object.entries(hotelByProperty)) {
  ok('explicit bank request and deadline in ' + lang, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.equal(c.deadline.value, lang === 'de' ? '2026-12-19' : '2026-12-24');
    assert.match(stepsFor(c).join(' '), /Verify the request for bank details/);
  });
}

console.log(`${n} hotel/bill checks passed, ${bad} failed`);
if (bad) process.exit(1);
