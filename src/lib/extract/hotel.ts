// Hotel letters come in two directions:
//  - the GUEST may still cancel (booking confirmation / cancellation policy): the existing advice applies;
//  - the HOTEL has cancelled the stay and usually owes a refund: telling the guest to "cancel before {date}" is backwards.
// Only clear statements that the property itself cancelled switch the advice. Anything ambiguous keeps the old advice.
import { foldDoc } from './normalize';

const HOTEL_CANCELLED: RegExp[] = [
  // English
  /\bwe (?:have|had|are|were|must|need to|have had to|regret to|are sorry to|regret to inform you that we (?:have|had) to)\b[^\n]{0,40}\bcancel/,
  /\b(?:cancel\w*|cancelled)\s+by\s+(?:the\s+|our\s+)?(?:hotel|property|accommodation|host)\b/,
  /\b(?:hotel|property)\s+(?:has|had)\s+(?:to\s+)?cancel/,
  /\bunable to (?:honou?r|accommodate) your (?:booking|reservation|stay)\b/,
  // French
  /\bnous (?:sommes au regret|avons le regret|regrettons|sommes desoles|sommes navres|sommes contraints|sommes dans l'obligation)\b[^\n]{0,60}\bannul/,
  /\bnous (?:avons du |avons ete obliges de |devons |allons devoir )?annul(?:ons|er|e)\s+(?:votre|vos)\s+(?:sejour|reservation|reservations|chambre)/,
  /\bannul\w*\s+par\s+(?:l'|le |notre )?(?:hotel|etablissement|hebergement)\b/,
  /\b(?:l'|notre )hotel\s+(?:a|doit|va)\s+annul/,
  // German
  /\bwir\b[^\n]{0,60}\b(?:stornieren|absagen)\s+(?:mussen|mussten)\b/,
  /\bwir\b[^\n]{0,20}\b(?:mussen|mussten)\b[^\n]{0,60}\b(?:stornieren|absagen)\b/,
  /\b(?:mussen|mussten)\s+wir\b[^\n]{0,60}\b(?:stornieren|absagen)\b/,
  /\bwir\s+(?:mussen|mussten|sind gezwungen)\b[^\n]{0,60}\b(?:stornieren|abzusagen|absagen)\b/,
  /\bwir\s+(?:stornieren|haben)\b[^\n]{0,30}\b(?:ihre|ihren)\s+(?:buchung|reservierung|aufenthalt)/,
  /\b(?:vom|durch das|durch den)\s+(?:hotel|haus)\s+storniert\b/,
  /\b(?:das|unser)\s+hotel\s+(?:hat|musste)\b[^\n]{0,40}\bstornier/,
  // Spanish
  /\b(?:lamentamos|sentimos)\b[^\n]{0,60}\bcancel/,
  /\bhemos (?:tenido que )?cancelad[oa]\s+(?:su|sus)\s+(?:reserva|estancia|reservas)/,
  /\bcancelad[oa]s?\s+por\s+(?:el\s+)?(?:hotel|alojamiento|establecimiento)\b/,
  /\bel hotel\s+(?:ha|tuvo que)\s+cancel/,
  // Italian
  /\b(?:siamo spiacenti|siamo dispiaciuti|ci dispiace|siamo costretti|siamo dolenti)\b[^\n]{0,60}\bcancell/,
  /\babbiamo (?:dovuto )?cancellat[oa]\s+(?:la sua|il suo|le sue)\s+(?:prenotazione|soggiorno)/,
  /\bcancellat[oa]\s+(?:dall'|dal |dall)\s*(?:hotel|albergo|struttura)\b/,
  /\b(?:l'|l)hotel\s+ha\s+(?:dovuto\s+)?cancell/,
  // Portuguese
  /\btivemos de cancelar\b|\btemos de cancelar\b/,
  /\bcancelad[oa]s?\s+pel[oa]\s+(?:hotel|alojamento|estabelecimento)\b/,
  /\bo hotel\s+(?:cancelou|teve de cancelar)\b/,
];

// The guest cancelled, or the letter is about the guest's right to cancel: never treat as hotel-cancelled.
const GUEST_SIDE: RegExp[] = [
  /\b(?:as|wie|comme|como|come)\s+(?:requested|you requested|gewunscht|demande|solicitado|richiesto|pedido)\b/,
  /\b(?:at your request|auf ihren wunsch|a votre demande|a peticion suya|a su solicitud|su richiesta|a seu pedido)\b/,
  /\bconfirm\w*\s+(?:the|your)\s+cancellation\b|\bcancellation confirmation\b/,
  /\bconfirmation d'annulation\b|\bnous (?:vous )?confirmons l'annulation\b/,
  /\bstornierungsbestatigung\b|\bbestatigen (?:wir )?(?:die|ihre) stornierung\b/,
  /\bconfirmacion de (?:la )?cancelacion\b|\b(?:le )?confirmamos la cancelacion\b/,
  /\bconferma (?:di|della) cancellazione\b|\bconfermiamo la cancellazione\b/,
  /\bconfirmacao (?:de|do) cancelamento\b|\bconfirmamos o cancelamento\b/,
];

/** True when the letter clearly says the hotel/property cancelled the booking. */
export function hotelCancelledByProperty(text: string | null | undefined): boolean {
  if (!text) return false;
  const f = foldDoc(text).replace(/\s+/g, ' ');
  if (GUEST_SIDE.some((re) => re.test(f))) return false;
  return HOTEL_CANCELLED.some((re) => re.test(f));
}
