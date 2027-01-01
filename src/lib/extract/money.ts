import { amountCountNote, distinctAmounts } from '../cardChoices';
import type { ActionCard, Confidence, DocType } from '../types';
import { execBounded, fold, foldDoc, phraseRe, nearestCueBefore, snippetFor } from './normalize';

const CUR_SYMBOL: Record<string, string> = { '€': 'EUR', '£': 'GBP', '$': 'USD', 'us$': 'USD', 'r$': 'BRL', 'chf': 'CHF', 'eur': 'EUR', 'euro': 'EUR', 'euros': 'EUR', 'gbp': 'GBP', 'usd': 'USD', 'brl': 'BRL', 'fr.': 'CHF', 'sfr': 'CHF' };
const CUR = '(€|£|us\\$|r\\$|\\$|chf|eur|euros?|gbp|usd|brl|sfr)';
// "35 avro", "35 євро", "35 يورو", "35欧元": euro written as a word in the extra reading languages (after the number only)
const EURO_WORDS = [...new Set(['avro', 'евро', 'євро', 'يورو', 'یورو', 'यूरो', '欧元'].flatMap((w) => [w, fold(w)]))];
const CUR_AFTER = CUR.replace(')', '|' + EURO_WORDS.join('|') + ')');
for (const w of EURO_WORDS) CUR_SYMBOL[w] = 'EUR';
// Consume the entire token before validating its grouping. Neither currency position may
// rescue just the first or last digits of a malformed number.
const NUM = String.raw`(\d+(?:[.,'’‘\u2009\u202f ]\d+)*)(?:[.,]-)?`;
const END_NUM = String.raw`(?!\d|[.,'’‘\u2009\u202f ]+\d)`;
// The decimal separator can repeat a thousands separator on OCR ("2.850.00").
const AMOUNT = /^(\d+|[1-9]\d{0,2}([.,' ])\d{3}(?:\2\d{3})*|[1-9]\d?(?:,\d{2})+,\d{3})(?:[.,](\d{1,2}))?$/;

export function parseAmount(raw: string): number | null {
  const m = AMOUNT.exec(raw.replace(/[’‘]/g, "'").replace(/[\u2009\u202f]/g, ' ').replace(/[,.]-$/, ''));
  if (!m) return null;
  const [, whole, , fraction] = m;
  const n = Number(whole.replace(/\D/g, '') + '.' + (fraction ?? '0'));
  return Number.isFinite(n) ? n : null;
}

// A bare "no payment" can introduce a collection demand ("no payment received").
const NO_PAYMENT = phraseRe([
  'keine zahlung zu leisten',
  'no requiere pago', 'no requiere ningun pago', 'no tiene que realizar ningun pago',
  'nulla da pagare', 'nada a pagar',
  'no payment is required', 'no payment is requested', 'no payment required', 'no payment requested', 'no payment needed', 'nothing to pay', 'does not request any payment',
  'keine zahlung erforderlich', 'keine zahlung ist erforderlich', 'keine zahlung notwendig', 'keine zahlung notig', 'keine zahlung verlangt', 'keine zahlung gefordert', 'keine zahlung fallig', 'nichts zu zahlen',
  'aucun paiement requis', "aucun paiement n'est requis", "aucun paiement n'est demande", 'aucun paiement demande', 'aucun paiement necessaire', "aucun paiement n'est necessaire", "aucun paiement n'est exige", 'rien a payer',
  'ningun pago requerido', 'ningun pago necesario', 'no es necesario ningun pago', 'no se requiere ningun pago', 'no se solicita ningun pago', 'no tiene que pagar',
  'nessun pagamento richiesto', 'nessun pagamento necessario', 'nessun pagamento e richiesto', 'non e necessario nessun pagamento', 'non e richiesto nessun pagamento', 'non deve pagare',
  'nenhum pagamento necessario', 'nenhum pagamento exigido', 'nenhum pagamento e necessario', 'nenhum pagamento solicitado', 'nao e solicitado nenhum pagamento', 'nao e necessario nenhum pagamento', 'nao e exigido nenhum pagamento', 'nao tem de pagar', 'nao precisa de pagar',
], '');

// Only accept paid status as a label. Demands can also say "must be paid
// in full" or "falls Sie bereits bezahlt haben".
const PAID_LABEL = /(^|\n)(?:paid in full|invoice paid|already paid in full|bereits bezahlt|rechnung bezahlt|facture payee|facture acquittee|factura pagada|fattura pagata|fattura saldata|fatura paga)(?=\s*(?:[.:!-]|\n|$))/;
export function noPaymentMatch(text: string) {
  const f = fold(text).replace(/’/g, "'");
  return execBounded(NO_PAYMENT, f) ?? execBounded(PAID_LABEL, f);
}

// Shared refund stems for direction, bill actions and QR defaults.
export const REFUND_CUE = /(?:^|[^a-z])(?:guthaben|ruckzahlung|saldo a (?:su |seu )?favor|avoir(?=\s*(?:de |:|[€£$\d]))|credit balance|refund|reimburse|repaid|compensation|rembours|indemnisation|erstatt|ruckerstatt|entschadigung|gutschrift|reembols|compensacion|devolucion|rimbors|compensazion|indennizz|devolucao|indemnizacao|compensacao|estorno)/;

export function paymentRuledOut(card: Pick<ActionCard, 'amount' | 'ocrText' | 'docType'>): boolean {
  const type = card.docType.value;
  if (card.amount.value?.amount === 0 || card.amount.credit) return true;
  // Older saved cards and AI fields may still hold a positive value for a credit.
  const source = card.amount.snippet ?? card.ocrText;
  if (card.amount.value && /[(−-]|cr(?:edit)?\b/i.test(source) && scanAmounts(source).some(c => c.credit)) return true;
  if (!type || !['utility_bill', 'parking_fine', 'debt_collection', 'broadcast_fee'].includes(type)) return false;
  return !!noPaymentMatch(card.ocrText) || REFUND_CUE.test(fold(card.amount.snippet ?? '')) || /^\s*(?:amount due|total due|balance(?: due)?)\s*:?\s*(?:[€£$]\s*)?[-−]\s*(?:[€£$]\s*)?\d/im.test(card.ocrText);
}

const GENERIC = ['amount', 'total', 'sum', 'price', 'betrag', 'summe', 'preis', 'montant', 'prix', 'somme', 'importe', 'precio', 'total', 'importo', 'prezzo', 'totale', 'valor', 'montante', 'preco', 'quantia'];
const STAKE: Record<DocType, [string, number][]> = {
  tax_office: [['nachzahlung', 4], ['abschlusszahlung', 4], ['zu zahlen', 3], ['verbleibende betrage', 3], ['amount due', 4], ['to pay', 3], ['balance', 2], ['montant a payer', 4], ['reste a payer', 4], ['solde', 3], ['importe a ingresar', 4], ['a ingresar', 4], ['cuota diferencial', 3], ['importo da versare', 4], ['da versare', 3], ['totale dovuto', 4], ['valor a pagar', 4], ['imposto a pagar', 4]],
  health_insurance: [['beitragsruckstand', 4], ['ruckstand', 3], ['zuzahlung', 3], ['beitrag', 2], ['offener betrag', 4], ['amount due', 4], ['premium', 2], ['cotisation', 3], ['montant du', 4], ['reste a charge', 3], ['importe pendiente', 4], ['copago', 3], ['prima', 2], ['importo dovuto', 4], ['ticket', 2], ['valor em divida', 4], ['premio', 2]],
  debt_collection: [['gesamtforderung', 4.5], ['gesamtbetrag', 4], ['offener betrag', 4], ['zu zahlender betrag', 4], ['total due', 4], ['outstanding balance', 4], ['amount owed', 4], ['total amount', 3], ['montant total', 4], ['total a regler', 4], ['somme due', 4], ['importe total', 4], ['importe adeudado', 4], ['deuda total', 4], ['totale dovuto', 4], ['importo complessivo', 4], ['valor total', 4], ['valor em divida', 4]],
  utility_bill: [['amountdue', 4], ['totaldue', 4], ['balance due', 4], ['rechnungsbetrag', 4], ['gesamtbetrag', 4], ['zu zahlen', 3], ['amount due', 4], ['total due', 4], ['total to pay', 4], ['montant a payer', 4], ['total ttc', 4], ['total a payer', 4], ['total factura', 4], ['importe total', 4], ['total a pagar', 4], ['totale da pagare', 4], ['importo da pagare', 4], ['valor a pagar', 4], ['total da fatura', 4]],
  benefits_office: [['erstattungsbetrag', 4], ['ruckforderung', 4], ['uberzahlung', 4], ['zu erstatten', 4], ['overpayment', 4], ['to repay', 4], ['trop-percu', 4], ['indu', 3], ['a rembourser', 4], ['cobro indebido', 4], ['reintegro', 4], ['a devolver', 4], ['indebito', 4], ['da restituire', 4], ['montante a repor', 4], ['reposicao', 3]],
  broadcast_fee: [['rundfunkbeitrag', 4], ['zu zahlen', 3], ['fallig', 2], ['beitrag', 2], ['licence fee', 4], ['amount due', 4], ['redevance', 4], ['canone', 4], ['contribuicao', 3]],
  parking_fine: [['pronto pago', 4.5], ['reduccion', 4.5], ['reduced', 4.5], ['early payment', 4.5], ['ermaßigt', 4.5], ['ermassigt', 4.5], ['ridotto', 4.5], ['pagamento ridotto', 4.5], ['minoree', 4.5], ['reduite', 4.5], ['desconto', 4.5], ['gesamtbetrag', 4], ['zu zahlen', 3], ['verwarnungsgeld', 3], ['bußgeld', 2], ['bussgeld', 2], ['amount due', 4], ['total due', 4], ['penalty', 3], ['fine', 2], ['montant', 3], ['amende', 3], ['a payer', 3], ['importe', 3], ['multa', 3], ['importo', 3], ['sanzione', 3], ['da pagare', 3], ['coima', 3], ['valor a pagar', 4], ['total a pagar', 4], ['totale da pagare', 4], ['montant a payer', 4]],
  hotel_cancellation: [['penale', 4], ['penalty', 4], ['cancellation fee', 4], ['cancellation charge', 4], ['will be charged', 3], ['charged', 2], ['addebitata', 3], ['addebitato', 3], ['frais d\'annulation', 4], ['facture', 3], ['facturee', 3], ['sera facturee', 3], ['facturer', 2], ['gastos de cancelacion', 4], ['penalizacion', 4], ['se cobrara', 3], ['stornogebuhr', 4], ['stornokosten', 4], ['berechnet', 2], ['taxa de cancelamento', 4], ['penalizacao', 4], ['sera cobrado', 3]],
  rent_notice: [],
  rental_move_in: [['fianza', 4], ['deposit', 4], ['security deposit', 4], ['kaution', 4], ['mietkaution', 4], ['depot de garantie', 4], ['caution', 4], ['deposito cauzionale', 4], ['cauzione', 4], ['caucao', 4], ['deposito', 3]],
  airline_cancellation: [['refund', 3], ['full refund', 4], ['erstattung', 3], ['ruckerstattung', 3], ['remboursement', 3], ['reembolso', 3], ['rimborso', 3], ['compensation', 2], ['entschadigung', 2], ['indemnisation', 2], ['compensacion', 2], ['compensazione', 2], ['indemnizacao', 2]],
  visa_entry: [['fee', 3], ['visa fee', 4], ['gebuhr', 3], ['visumgebuhr', 4], ['frais', 3], ['timbre fiscal', 4], ['droit de visa', 4], ['tasa', 3], ['tasas', 3], ['tassa', 3], ['diritti consolari', 4], ['taxa', 3], ['taxa consular', 4], ['emolumentos', 3]],
  school_notice: [['cost', 3], ['fee', 3], ['to pay', 3], ['amount due', 4], ['trip cost', 4], ['kosten', 3], ['beitrag', 2], ['cout', 3], ['participation', 3], ['coste', 3], ['importe', 3], ['quota', 3], ['costo', 3], ['custo', 3], ['valor', 2]],
  medicine_label: [['prix', 2], ['price', 2], ['preis', 2], ['pvp', 2], ['prezzo', 2], ['preco', 2]],
  unknown: [['to pay', 3], ['amount due', 3], ['amountdue', 3], ['total due', 3], ['totaldue', 3], ['balance due', 3], ['zu zahlen', 3], ['a payer', 3], ['a pagar', 3], ['da pagare', 3]],
};
const LOWER = ['monatlich', 'monthly', 'per month', 'pro monat', 'mensual', 'al mes', 'por mes', 'mensuel', 'par mois', 'mensile', 'al mese', 'mensal', 'por mes', 'gebuhren und auslagen', 'auslagen', 'monthly rent', 'renta mensual', 'miete', 'loyer', 'canone', 'renda', 'per night', 'por noche', 'par nuit', 'a notte'];
const reGeneric = phraseRe(GENERIC);
const reLower = phraseRe(LOWER);
const STAKE_RES = Object.fromEntries(Object.entries(STAKE).map(([t, l]) => [t, l.map(([p, w]) => [phraseRe([p]), w] as const)])) as unknown as Record<DocType, (readonly [RegExp, number])[]>;

const ID_LINE = /(?:^|[^a-z])(matric\w*|kennzeichen|targa|immatriculation|plaque|licen[cs]e plate|plate|registration|reg\.? no|iban|bic|swift|tel|telefon|telephone|telefone|telefono|phone|fax|referencia|reference|aktenzeichen|kassenzeichen|chassis|vin)(?![a-z])/;
const LEGAL_AFTER = /^\s*(?:abs\b|absatz|satz\b|ziff|nr\.?\s*\d|stvo|stgb|stpo|bgb|owig|aufenthg|i\.?\s?v\.?\s?m|[a-z]?\s*(?:abs|stvo))/;

interface Cand { credit?: boolean; amount: number; currency: string; start: number; end: number; decimals?: boolean; lostDecimal?: boolean; maybeNoDecimal?: number; noCurrency?: boolean }
const BARE_LABELS = ['credit due to you', 'credit balance', 'total due', 'amount due', 'amountdue', 'totaldue', 'balance due', 'balance', 'total to pay', 'to pay', 'amount', 'total',
  'rechnungsbetrag', 'gesamtbetrag', 'zu zahlen', 'betrag', 'summe', 'montant a payer', 'total a payer', 'a payer', 'montant', 'solde',
  'importe a pagar', 'total a pagar', 'a pagar', 'importe', 'importo da pagare', 'totale da pagare', 'da pagare', 'importo', 'totale', 'valor a pagar', 'valor', 'montante'];
const RE_BARE = new RegExp(String.raw`(^|[^a-z])(${[...BARE_LABELS].sort((a, b) => b.length - a.length).join('|')})[^\S\n]*:?[^\S\n]*\(?${NUM}${END_NUM}`, 'g');

const CARD_METHOD = /\b(?:credit(?:\s*[-/]\s*|\s+(?:(?:or|and)\s+)?)(?:cards?|debit)|kreditkarten?|cartes? de credit|tarjetas? de credito|cart[ae] di credito|cartao de credito|cartoes de credito)\b/g;

function isCredit(f: string, start: number, end: number): boolean {
  const before = f.slice(f.lastIndexOf('\n', start - 1) + 1, start).trimEnd();
  const lineEnd = f.indexOf('\n', end);
  const after = f.slice(end, lineEnd < 0 ? f.length : lineEnd).trimStart();
  // Mask payment instruments before checking either side for accounting labels.
  const prefix = before.replace(CARD_METHOD, 'card');
  const suffix = after.replace(CARD_METHOD, 'card');
  if (/[-−]$|\b(?:cr|credit(?: balance| due to you)?)\s*:?$/.test(prefix)
    || /^[-−][ ]*(?:$|[|;\t\r])/.test(after) || /^(?:cr|credit)\b/.test(suffix)) return true;
  // Accounting parentheses enclose a balance or a standalone amount. A price in
  // explanatory prose ("80 % des Gesamtpreises (729,60 EUR)") is still positive.
  return (before.trim() === '(' && /^\)[.,;]?$/.test(after))
    || (after.startsWith(')') && /(?::|\b(?:balance|due|total|amount|saldo|solde))\s*\($/.test(before));
}

function scanAmounts(text: string): Cand[] {
  const f = foldDoc(text);
  const all: (Cand & { digits: number; raw: string })[] = [];
  // "€ 35.50" and "35,50 €" forms; the space must not be a line break. When both overlap (e.g. "35,50 € 1" read
  // with a stray margin digit) the reading with more digits wins, instead of whichever regex ran first.
  // Prefix form also accepts "£214 60" (decimal separator lost by OCR: a space then exactly 2 digits).
  const res = [
    new RegExp(String.raw`(^|[^a-z])${CUR}[^\S\n]?([-−][^\S\n]*)?${NUM}${END_NUM}`, 'g'),
    new RegExp(String.raw`(^|[^\d.,'’‘])${NUM}[^\S\n]?${CUR_AFTER}(?![a-z])`, 'g'),
  ];
  res.forEach((re, k) => {
    let m: RegExpExecArray | null;
    while ((m = execBounded(re, f))) {
      const cur = k === 0 ? m[1] : m[2];
      const raw = k === 0 ? m[3] : m[1];
      const lostDecimal = k === 0 && /^\d{1,4} \d{2}$/.test(raw);
      const num = lostDecimal ? raw.replace(' ', '.') : raw;
      const lineStart = f.lastIndexOf('\n', m.index - 1) + 1;
      if (k === 1 && /\d[.,'’‘\u2009\u202f ]+$/.test(f.slice(lineStart, m.index))) continue;
      const credit = (k === 0 && !!m[2]) || isCredit(f, m.index, m.index + m[0].length);
      const amount = parseAmount(num);
      if (amount === null) continue;
      // OCR reads the legal section sign "§" as "$": "$ 41 Abs. 1", "$ 49 StVO" are paragraphs, not dollars
      if (k === 0 && cur === '$' && LEGAL_AFTER.test(f.slice(m.index + m[0].length, m.index + m[0].length + 14))) continue;
      // licence plates, IBANs, phone and reference numbers right before the "amount" (no decimals): "Matrícula 23XR $1" is not money
      if (!/[.,]\d{2}\b/.test(num) && ID_LINE.test(f.slice(Math.max(lineStart, m.index - 24), m.index))) continue;
      // "$8450" right after a symbol with no separator: OCR often drops a faint decimal point ("$84.50").
      // Keep the reading but flag it, so the card never presents a possible 100x amount as certain.
      const maybeNoDecimal = k === 0 && !lostDecimal && /^\d{3,5}$/.test(num) && !/00$/.test(num) ? amount / 100 : undefined;
      all.push({ credit, maybeNoDecimal, lostDecimal, amount, currency: CUR_SYMBOL[cur] ?? cur.toUpperCase(), start: m.index, end: m.index + m[0].length, digits: num.replace(/\D/g, '').length, raw: num.replace(/,-$|\.-$/, '') });
    }
  });
  // No currency symbol at all ("Total due: 84.50"): only zero or a number with two decimals after a money label on
  // the same line, so dates, account, phone and zip codes are never read as money. Currency: the document's own
  // currency if another amount shows it, else none (the card then says to check the currency).
  const docCur = (() => { const n = new Map<string, number>(); for (const c of all) n.set(c.currency, (n.get(c.currency) ?? 0) + 1); return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; })();
  let mb: RegExpExecArray | null;
  RE_BARE.lastIndex = 0;
  while ((mb = execBounded(RE_BARE, f))) {
    if (mb[2] !== '0' && !/[.,]\d{2}$/.test(mb[2])) continue;
    const amount = parseAmount(mb[2]);
    if (amount === null) continue;
    const start = mb.index + mb[0].length - mb[2].length;
    const end = mb.index + mb[0].length;
    const parenthesized = f[start - 1] === '(';
    if (parenthesized && f[end] !== ')') continue;
    // Bare credit labels must not turn a percentage, date or reference into a refund.
    if (mb[1].startsWith('credit ') && !/^[^\S\n]*(?:$|\n|cr\b|[).,;]|[-−](?!\s*\d))/.test(f.slice(end))) continue;
    all.push({ credit: parenthesized || isCredit(f, start, end), amount, currency: docCur, start, end, digits: mb[2].replace(/\D/g, '').length, raw: mb[2], noCurrency: !docCur });
  }
  all.sort((a, b) => b.digits - a.digits || a.start - b.start);
  const out: Cand[] = [];
  for (const c of all) if (!out.some((o) => c.start < o.end && c.end > o.start)) out.push({ credit: c.credit, amount: c.amount, currency: c.currency, start: c.start, end: c.end, decimals: /[.,]\d{1,2}$|^\d+ \d{2}$/.test(c.raw) || c.lostDecimal, lostDecimal: c.lostDecimal, maybeNoDecimal: c.maybeNoDecimal, noCurrency: c.noCurrency });
  return out.sort((a, b) => a.start - b.start);
}

export function findAmounts(text: string): Cand[] {
  return scanAmounts(text).filter(c => !c.credit);
}

const HISTORICAL = /\b(?:(?:last|previous|prior) (?:bill|invoice|amount|balance|total|credit|refund)|(?:vorherige|letzte) rechnung|facture precedente|factura anterior|fattura precedente|fatura anterior|saldo anterior|solde precedent|vorheriges guthaben|credito precedente|(?:last|previous|prior) payment|(?:letzte|vorherige) zahlung|(?:dernier paiement|paiement precedent)|(?:ultimo|anterior) pago|pago anterior|ultimo pagamento|pagamento (?:anterior|precedente))\b/;
const APPLIED = /\b(?:applied|deducted|verrechnet|abgezogen|deduite?|aplicad[oa]|detratt[oa]|deduzid[oa])\b/;
const BALANCE = /\b(?:balance|amount due|saldo|solde|kontostand|rechnungsbetrag|betrag|montant|importe|importo|valor)\b/;

// Look for the label belonging to the amount, not a heading above a
// consumption table. A past payment with a minus sign is not a refund.
const CREDIT_LABEL = /\b(?:credit balance|credit due to you|refund|guthaben|gutschrift|ruckzahlung|erstattungsbetrag|erstattung|avoir|remboursement|solde crediteur|saldo a (?:su |seu )?favor|reembolso|devolucion|rimborso|saldo a credito|devolucao)\b(?:\s+(?:of|von|uber|de|di|da|do|del|in hohe von|a seu favor|a su favor|du montant de|prevu|total|net))?[\s:()−-]*$/;
const CREDIT_AFTER = /^\s*(?:will be (?:refunded|credited) to you|wird ihnen (?:erstattet|gutgeschrieben)|vous sera rembourse|sera reembolsado|le sera devuelto|sara rimborsato|sera devolvido)/;
const ZERO_DUE = /\b(?:amount due|balance due|total due|to pay|zu zahlen|zahlbetrag|rechnungsbetrag|restbetrag|a payer|solde du|a regler|a pagar|pendiente|da pagare|dovuto|em divida)\b/;
const NEW_RENT = /\b(?:new (?:monthly )?rent|neue (?:monatliche )?(?:miete|kaltmiete)|neue monatsmiete|nouveau loyer|nuevo alquiler|nueva renta|nuovo (?:canone|affitto)|nova renda)\b/;
const MONTHLY = /\b(?:monthly|per month|monatlich\w*|pro monat|monatsmiete|mensuel\w*|par mois|mensual|al mes|mensile|al mese|mensal|por mes)\b/;
const REDUCED = /\b(?:reduced (?:to|amount|fine)|early[- ]payment|discount(?:ed)?|skonto|erma[ßs]s?igt\w*|amende minoree|montant reduit|pronto pago|descuento|reduccion|(?:importe|pago) reducido|misura ridott[ao]|(?:importo|pagamento) ridotto|pagamento voluntario|reducao|desconto)\b/;
const SAVING = /\b(?:discount|rabatt|skonto|remise|descuento|sconto|desconto|reduction)\b/;
const REDUCED_TOTAL = /\b(?:reduced (?:amount|total|price|fine|to)|discounted (?:amount|total|price)|amount if paid early|erma[ßs]s?igt\w* betrag|montant reduit|amende minoree|importe reducido|(?:multa|importe|total) con (?:un )?descuento|importo ridotto|valor reduzido)\b/;
const FULL = /\b(?:full (?:amount|fine|price)|regular amount|voller betrag|gesamtbetrag|bussgeld|bußgeld|amende forfaitaire|montant normal|importe (?:completo|integro|total)|importo (?:intero|pieno)|valor (?:integral|total))\b/;

export function findMoney(text: string, docType: DocType, deadline?: string | null, amountCount = listAmounts(text).length): ActionCard['amount'] & { reducedClause?: { start: number; end: number } } {
  const cands = scanAmounts(text);
  if (!cands.length) return { value: null, snippet: null, confidence: null };
  const f = foldDoc(text);
  const bill = docType === 'utility_bill' || docType === 'unknown';
  const paid = bill && !!noPaymentMatch(text);
  const scored = cands.map((c, i) => {
    const prevEnd = i > 0 ? cands[i - 1].end : 0;
    const win = Math.min(80, c.start - prevEnd);
    let score = 0.5; let cueStart: number | undefined; let close = false;
    for (const [re, w] of STAKE_RES[docType] ?? []) {
      const hit = nearestCueBefore(f, c.start, re, win);
      if (hit) {
        const p = hit.dist <= 25 ? 1 : hit.dist <= 50 ? 0.7 : 0.45;
        if (w * p + 0.5 > score) { score = w * p + 0.5; cueStart = hit.start; close = hit.dist <= 25; }
      }
    }
    const g = nearestCueBefore(f, c.start, reGeneric, Math.min(win, 40));
    if (g && 1.5 > score) { score = 1.5; cueStart = g.start; close = g.dist <= 25; }
    const lo = nearestCueBefore(f, c.start, reLower, Math.min(win, 40));
    if (lo) score -= 1;
    // Use the printed label here. Fuzzy OCR repair can change one language's words
    // into another's (for example Italian "fattura" into Spanish "factura").
    const label = fold(text.slice(prevEnd, c.start)).split(/[\n;|]|\.\s+(?=\p{L})/u).pop()!;
    const following = f.slice(c.end, cands[i + 1]?.start)
      .split(/[;|]|\.\s+(?=\p{L})|\n(?!if paid\b|early[- ]payment deadline\b|bei zahlung bis\b|por pronto pago\b)/u, 1)[0];
    if ((c.amount === 0 && (BALANCE.test(label) || RE_TOTAL_LINE.test(label)))
      || (c.credit && /\b(?:balance|credit due to you)\b/.test(label))) {
      score = Math.max(score, 3);
      close = true;
    }
    const context = f.slice(Math.max(prevEnd, c.start - 100), c.start).replace(/\s+/g, ' ');
    const tail = f.slice(c.end, Math.min(cands[i + 1]?.start ?? f.length, c.end + 70)).replace(/\s+/g, ' ');
    const credit = bill && c.amount > 0 && (CREDIT_LABEL.test(context) || CREDIT_AFTER.test(tail)
      || (c.credit && ZERO_DUE.test(label)));
    const settled = c.amount === 0 && (ZERO_DUE.test(label) || (paid && cands.length === 1));
    const newRent = docType === 'rent_notice' && (NEW_RENT.test(context)
      || /\b(?:rent (?:will )?(?:increase[sd]?|rise[sd]?) to|miete (?:erhoht sich|steigt) auf|loyer (?:passe|porte) a|alquiler (?:sube|aumenta) a|canone passa a|renda passa para)\s*$/.test(context));
    // A discount in currency can be the saving itself. Require evidence
    // of a payable reduced price, with a date, before overriding totals.
    const saving = (SAVING.test(label) || /^\s*(?:discount|rabatt|skonto|remise|descuento|sconto|desconto)\b/.test(following))
      && !REDUCED_TOTAL.test(label);
    const early = REDUCED_TOTAL.test(label) || REDUCED.test(context) || /^\s*(?:with (?:an? )?early payment discount|if paid (?:within|by)|bei zahlung bis|por pronto pago)/.test(tail)
      || (/\bverwarnungsgeld\b/.test(context) && /^\s*(?:bei zahlung )?(?:bis|innerhalb)/.test(tail))
      || (/\bentro \d+ giorni\b/.test(context) && /-\d+\s*%/.test(context));
    const reduced = !!deadline && (bill || docType === 'parking_fine') && !paid && !c.credit && c.amount > 0
      && early && !FULL.test(context) && !saving;
    const full = FULL.test(context);
    const specific = credit || newRent || reduced || settled;
    if (specific) {
      score = 7;
      close = true;
    }
    const historical = HISTORICAL.test(label) || ((credit || c.credit || REFUND_CUE.test(label) || /\bcredit\b/.test(label.replace(CARD_METHOD, 'card')))
      && (APPLIED.test(label) || APPLIED.test(following)));
    const payment = /\b(?:paid|bezahlt|paye|pagado|pagato|pago)\s*:?\s*$/.test(label);
    const payable = !credit && !c.credit && ZERO_DUE.test(label);
    const reducedClause = reduced ? { start: c.start - label.length, end: c.end + following.length } : undefined;
    return { c, score, saving, payment, payable, reducedClause, cueStart, close, historical, specific, credit, newRent, reduced, full };
  });
  // Implausible picks: "1" / "$1" without decimals and without a strong cue is almost always OCR junk.
  const eligible = scored.filter(x => !x.historical && !x.saving);
  if (!eligible.length) return { value: null, snippet: null, confidence: null };
  const usable = eligible.filter(x => x.score >= 3 || x.c.amount >= 2 || (x.c.amount > 0 && x.c.decimals));
  // An explicit outstanding total takes precedence over a separate credit entry.
  const outstanding = usable.some(x => x.payable && !usable.some(p => p.payment && p.c.start > x.c.end
    && p.c.currency === x.c.currency && p.c.amount >= x.c.amount));
  if (outstanding) {
    for (const x of usable) if (x.credit || x.c.credit) x.score = 0;
  }
  if (!usable.length) return { value: null, snippet: null, confidence: null, note: 'Only implausible amounts were read (e.g. a stray "1"); check the document.' };
  // equal scores: prefer an amount printed with decimals (35,00 €) over a bare number
  usable.sort((a, b) => b.score - a.score || Number(!!b.c.decimals) - Number(!!a.c.decimals));
  let top = usable[0];
  const notes: string[] = [];
  let forceLow = false;
  // No cue at all: prefer the document's main currency (a lone "$" in a euro document is usually a misread symbol).
  const current = usable.filter(x => !x.credit && !x.c.credit);
  if (top.score < 1.5 && !top.c.credit) {
    const cnt = new Map<string, number>();
    for (const x of current) cnt.set(x.c.currency, (cnt.get(x.c.currency) ?? 0) + 1);
    const main = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
    if (main && main[1] > (cnt.get(top.c.currency) ?? 0)) top = current.find((x) => x.c.currency === main[0])!;
  }
  // Rental move-in sheets: the deposit is the money at stake. If its label was unreadable, the largest amount
  // that is not marked as monthly rent is the best guess, shown with low confidence.
  if (docType === 'rental_move_in' && top.score < 3) {
    const big = current.filter((x) => x.score > 0).sort((a, b) => b.c.amount - a.c.amount)[0];
    if (big && big !== top) { top = big; forceLow = true; notes.push('The deposit label could not be read; this is the largest amount found.'); }
  }
  // Itemised tables: a line labelled "Total"/"Gesamtbetrag"/... whose amount is the exact sum of the amounts
  // listed directly above it is what has to be paid, unless the top pick is a deposit/penalty AND the text never
  // refers to the total elsewhere ("el total a pagar debe abonarse...").
  const tot = !top.specific && totalOverride(text, f, cands, top.c, docType, top.score);
  const total = usable.find(x => x.c === tot);
  if (total) { top = total; forceLow = false; notes.length = 0; }
  // A "Total" line below the pick whose amount could not be read: the pick is probably just one row of the table.
  else if (!top.specific && unreadableTotalBelow(f, cands, top.c)) { forceLow = true; notes.push('A total line below this amount could not be read; the total may be different.'); }
  // A hyphen that joins a range or a following date ("$10-$20", "$50.00 - 12/12/2026") is not a credit sign.
  const before = f.slice(f.lastIndexOf('\n', top.c.start - 1) + 1, top.c.start).trimEnd();
  const after = f.slice(top.c.end).split('\n', 1)[0].trimStart();
  const range = /\d\s*[-−]$/.test(before) || /^[-−]\s*(?:\d|[€£$])/.test(after);
  if (range) return { value: null, snippet: snippetFor(text, top.c.start, top.c.end), confidence: null, credit: top.c.credit };
  if (top.c.lostDecimal) notes.push('The decimal separator was not readable; check the amount.');
  // "$8450" that may have lost its decimal point: another amount on the page with exactly the cents reading (a total,
  // a previous balance) settles it. Otherwise both readings are kept and the card says to check the letter.
  let alt: number | undefined;
  let crossChecked = false;
  if (top.c.maybeNoDecimal !== undefined) {
    const m = top.c.maybeNoDecimal;
    const agrees = cands.some((c) => c !== top.c && !c.credit && c.decimals && c.currency === top.c.currency && Math.abs(c.amount - m) < 0.005);
    if (agrees) { top = { ...top, c: { ...top.c, amount: m, maybeNoDecimal: undefined, decimals: true } }; crossChecked = true; }
    else { alt = m; notes.push(`Check the letter: the decimal point may be missing. It is either ${m.toFixed(2)} or ${top.c.amount}.`); }
  }
  // Never calculate an unprinted price. Prefer a labelled ordinary fine
  // over a subsequent late penalty, and avoid guessing among other rows.
  const larger = usable.filter(x => !x.credit && !x.c.credit && x.c.currency === top.c.currency
    && x.c.amount > top.c.amount && !x.c.maybeNoDecimal && !x.c.lostDecimal);
  const full = top.reduced && (larger.find(x => x.full) ?? (larger.length === 1 && usable.length === 2 && docType === 'parking_fine' ? larger[0] : undefined));
  const runner = usable.find((x) => x !== top);
  let confidence: Confidence = top.score >= 3 && top.close ? 'high' : top.score >= 1.5 ? 'medium' : 'low';
  if (runner && runner.score >= top.score - 0.3 && runner.c.amount !== top.c.amount) confidence = confidence === 'high' ? 'medium' : 'low';
  if (top.c.lostDecimal && confidence === 'high') confidence = 'medium';
  if (forceLow || top.c.maybeNoDecimal !== undefined) confidence = 'low';
  if (crossChecked && confidence === 'low') confidence = 'medium'; // two printed amounts agree
  if (top.c.noCurrency) { if (confidence === 'high') confidence = 'medium'; notes.push('No currency is printed next to this amount; check the currency.'); }
  const note = notes.length ? notes.join(' ') : top.score < 1.5 ? 'Amount found, but no wording nearby says it is what you owe or risk.' : amountCountNote(amountCount);
  return {
    value: alt !== undefined ? { amount: top.c.amount, currency: top.c.currency, alt } : { amount: top.c.amount, currency: top.c.currency },
    ...((top.c.credit || top.credit) && { credit: true }),
    ...(top.newRent && { newRent: true, monthly: MONTHLY.test(f) }),
    ...(top.reducedClause && { reducedClause: top.reducedClause }),
    ...(full && { fullAmount: full.c.amount }),
    snippet: snippetFor(text, top.c.start, top.c.end, top.cueStart),
    confidence,
    note,
  };
}

function unreadableTotalBelow(f: string, cands: Cand[], top: Cand): boolean {
  const topLineEnd = f.indexOf('\n', top.end) < 0 ? f.length : f.indexOf('\n', top.end);
  const topLine = f.slice(f.lastIndexOf('\n', top.start - 1) + 1, topLineEnd);
  if (RE_TOTAL_LINE.test(topLine)) return false;
  const after = f.slice(topLineEnd + 1).split('\n').slice(0, 6);
  let pos = topLineEnd + 1;
  for (const line of after) {
    const start = pos, end = pos + line.length;
    pos = end + 1;
    if (!/^\W*(total|totale|gesamtbetrag|gesamtsumme|summe|somme|total a pagar|totale da pagare)\b/.test(line)) continue;
    return !cands.some((c) => c.start >= start && c.start <= end);
  }
  return false;
}

const RE_TOTAL_LINE = /(?:^|[^a-z])(total|totale|totaal|gesamtbetrag|gesamtsumme|gesamt|summe|somme)(?![a-z])/;
const RE_TOTAL_MENTION = /(the|el|o|le|il|den|das|do|del|au|al) (total|totale|gesamtbetrag)|gesamtbetrag|total amount|importe total|montant total|valor total|importo totale/;
function totalOverride(text: string, f: string, cands: Cand[], top: Cand, docType: DocType, topScore: number): Cand | null {
  for (let i = 2; i < cands.length; i++) {
    const t = cands[i];
    const lineStart = f.lastIndexOf('\n', t.start - 1) + 1;
    if (!RE_TOTAL_LINE.test(f.slice(lineStart, t.start))) continue;
    for (let k = 2; k <= Math.min(8, i); k++) {
      const parts = cands.slice(i - k, i);
      if (parts.some((p) => p.credit || p.currency !== t.currency)) break;
      const sum = parts.reduce((a, p) => a + p.amount, 0);
      if (Math.abs(sum - t.amount) > 0.011) continue;
      if (!parts.includes(top)) return null;
      const specific = (docType === 'rental_move_in' || docType === 'hotel_cancellation') && topScore >= 3;
      if (specific) {
        const rest = f.slice(0, lineStart) + f.slice(f.indexOf('\n', t.end) < 0 ? f.length : f.indexOf('\n', t.end));
        if (!RE_TOTAL_MENTION.test(rest)) return null;
      }
      return t;
    }
  }
  return null;
}

export function listAmounts(text: string) {
  return distinctAmounts(findAmounts(text)).map((c) => ({ amount: c.amount, currency: c.currency, snippet: snippetFor(text, c.start, c.end) }));
}
