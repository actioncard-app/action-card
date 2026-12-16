// Regression tests (Dec 2026): (1) a letter saying the HOTEL cancelled the stay must not tell the guest to cancel;
// (2) "Factura de electricidad" (and similar bill titles) must be recognised as a utility bill.
import assert from 'node:assert/strict';
import { extractRules } from '../src/lib/extract/index.ts';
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
    assert.match(c.nextAction.text, /^The hotel cancelled your stay\. To get your refund/);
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
  ok(`guest cancellation policy / guest-cancelled (${k}): keeps the existing guest advice`, () => {
    const c = extractRules(text, { userLanguage: 'en' });
    assert.equal(c.docType.value, 'hotel_cancellation');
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

console.log(`${n} hotel/bill checks passed, ${bad} failed`);
if (bad) process.exit(1);
