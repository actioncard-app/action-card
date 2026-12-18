import { fold } from './normalize';

export type HotelStatus = 'active' | 'property' | 'confirmed';

// Require the cancelling party and a cancellation verb. Regret alone can refer
// to a guest's plans, and policy headings often follow booking confirmations.
const PROPERTY = [
  /\b(?:we (?:(?:(?:have |had )?had to|must|need to|have to|regret to|are sorry to) cancel|(?:have |had )?cancel(?:led|ed))|(?:the|our) (?:hotel|property) (?:has|had) (?:to )?cancel(?:led|ed)?) (?:your|the) (?:booking|reservation|stay|room)\b/,
  /\bwe are unable to honou?r your (?:booking|reservation|stay) and have cancel(?:led|ed) it\b/,
  /\b(?:booking|reservation|stay|room) (?:has been |was |is )?cancel(?:led|ed) by (?:the |our )?(?:hotel|property|accommodation|host)\b/,
  /\bnous (?:(?:sommes au regret|avons le regret|sommes desoles|sommes navres|sommes contraints|sommes dans l'obligation) d(?:' ?| )annuler|avons (?:du annuler|annule)|(?:devons|allons devoir) annuler|annulons) (?:votre|vos) (?:sejour|reservations?|chambre)\b/,
  /\bannulee?s? par (?:l'|le |notre )?(?:hotel|etablissement|hebergement)\b|\b(?:l'|notre )hotel (?:a annule|doit annuler)\b/,
  /\b(?:wir (?:mussen|mussten)|(?:mussen|mussten) wir) (?:leider )?ihren? (?:buchung|reservierung|aufenthalt) [^!?\n]{0,60}\b(?:stornieren|absagen)\b/,
  /\bwir bedauern,? (?:ihnen mitteilen zu mussen,? )?dass wir ihren? (?:buchung|reservierung|aufenthalt) (?:stornieren|absagen) (?:mussen|mussten)\b/,
  /\bwir (?:haben (?:leider )?ihren? (?:buchung|reservierung|aufenthalt) (?:storniert|abgesagt)|stornieren ihren? (?:buchung|reservierung|aufenthalt))\b/,
  /\b(?:vom|durch das) hotel storniert\b/,
  /\b(?:hemos (?:tenido que cancelar|cancelado)|cancelamos|lamentamos tener que cancelar) (?:su|sus) (?:reservas?|estancia)\b/,
  /\bcancelad[oa]s? por (?:el )?(?:hotel|alojamiento|establecimiento)\b|\bel hotel ha cancelado\b/,
  /\b(?:abbiamo (?:dovuto cancellare|cancellato)|siamo costretti a cancellare) (?:la sua|il suo|le sue) (?:prenotazione|soggiorno)\b/,
  /\bcancellat[oa] (?:dall'|dal |dalla )(?:hotel|albergo|struttura)\b|\bl'hotel ha cancellato\b/,
  /\b(?:(?:tivemos|temos) de cancelar|cancelamos) a sua (?:reserva|estadia)\b/,
  /\bcancelad[oa]s? pel[oa] (?:hotel|alojamento|estabelecimento)\b|\bo hotel cancelou\b/,
];

const REQUESTED = /\b(?:as (?:you )?requested|at your request|wie gewunscht|auf ihren wunsch|comme demande|a votre demande|como solicitado|a peticion suya|a su solicitud|come richiesto|su (?:sua )?richiesta|a seu pedido)\b/;
// A heading alone does not identify who cancelled. Prefer an explicit
// property statement anywhere in the letter over a generic heading.
const CONFIRMATION_HEADING = /^(?:cancellation confirmation|confirmation d'annulation|stornierungsbestatigung|confirmacion de (?:la )?cancelacion|conferma (?:di|della) cancellazione|confirmacao (?:de|do) cancelamento)[:.]?$/m;
const CONFIRMED = [
  /\b(?:we confirm (?:the|your) cancellation(?! policy)|your (?:booking|reservation|stay) (?:#?\d+ )?(?:has been|was|is) cancel(?:led|ed))\b/,
  /\b(?:nous (?:vous )?confirmons l'annulation|votre reservation a ete annulee)\b/,
  /\b(?:bestatigen (?:wir )?(?:die|ihre) stornierung|ihre buchung wurde storniert)\b/,
  /\b(?:confirmamos la cancelacion|su reserva ha sido cancelada)\b/,
  /\b(?:confermiamo la cancellazione|prenotazione e stata cancellata)\b/,
  /\b(?:confirmamos o cancelamento|sua reserva foi cancelada)\b/,
];

export function hotelStatus(text?: string | null): HotelStatus {
  // Use plain folding here. OCR vocabulary repair can turn Italian
  // 'cancellare' into 'cancellato', changing the grammatical evidence.
  const f = fold(text ?? '').replace(/’/g, "'");
  let confirmed = CONFIRMATION_HEADING.test(f);
  for (const sentence of f.split(/[.!?]+(?:\s|$)/)) {
    const s = sentence.replace(/\s+/g, ' ');
    if (/\b(?:if|unless|may be|can be|could be|wenn|falls|si|se|caso|nicht|not|never|non|nao|no(?! longer available\b)|pas)\b/.test(s)) continue;
    if (PROPERTY.some(re => re.test(s))) return REQUESTED.test(s) ? 'confirmed' : 'property';
    if (CONFIRMED.some(re => re.test(s))) confirmed = true;
  }
  return confirmed ? 'confirmed' : 'active';
}

// Only explicit guest requests count. In particular, "we will send your
// refund by ..." gives a hotel processing date, not a guest deadline.
const BANK_REQUEST = /\b(?:(?:confirm|provide|send|submit) (?:us )?your (?:bank details|iban)|(?:confirmez|envoyez) vos coordonnees bancaires|(?:teilen sie uns|bestatigen sie) ihre bankverbindung|(?:confirme|envie) (?:sus datos bancarios|os seus dados bancarios)|(?:confermi|invii) le sue coordinate bancarie)\b/;
const REFUND_REQUEST = /\b(?:(?:claim|request) (?:your|a) refund|demandez (?:votre|un) remboursement|beantragen sie (?:ihre|eine) erstattung|solicite (?:su|o seu) reembolso|richieda il rimborso)\b/;
const NEGATED = /\b(?:not|no|never|nicht|pas|non|nao|automatic\w*|without|sans|ohne|sin|senza|sem)\b/;

function asksGuest(clause: string, request: RegExp, atEnd = false): boolean {
  const flat = clause.replace(/\s/g, ' ');
  const match = request.exec(flat);
  if (!match || NEGATED.test(flat)) return false;
  if (atEnd && match.index + match[0].length !== clause.length) return false;
  return /(?:^|\n|[,;:]\s*|\b(?:please|bitte|veuillez|por favor|per favore) )$/.test(clause.slice(0, match.index).trimStart());
}

export function requestsBankDetails(text?: string | null): boolean {
  return fold(text ?? '').split(/[.!?;]/).some(part => asksGuest(part, BANK_REQUEST));
}

export function hotelActionDate(prefix: string): boolean {
  const clause = fold(prefix.slice(-160)).split(/[.!?;]/).pop()!;
  const cue = /\s(?:by|before|bis zum|bis|avant le|antes del|entro il|ate(?: ao dia)?)\s*$/.exec(clause);
  if (!cue) return false;
  const instruction = clause.slice(0, cue.index);
  return asksGuest(instruction, BANK_REQUEST, true) || asksGuest(instruction, REFUND_REQUEST, true);
}
