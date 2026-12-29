// Guided Reply Builder (v1.1): offline reviewed templates for 5 practical reply goals in all 6 rule languages
// (en, de, fr, es, it, pt), with goal labels in every UI language.
import type { ActionCard, Lang, ReplyGoal, UiLangCode } from './types';
import { cardLang } from './types';
import { uiLanguage } from './v11-copy';
import { formatAmount, formatDate } from './templates';
import { regenerateActions, statedAmount } from './extract';
import { shiftIsoDate } from './renewals';

export interface ReplyGoalOption {
  id: ReplyGoal;
  labels: Record<UiLangCode, string>;
}

export const REPLY_GOAL_OPTIONS: readonly ReplyGoalOption[] = [
  {
    id: 'default',
    labels: {
      en: 'Standard reply',
      de: 'Standardantwort',
      fr: 'Réponse standard',
      es: 'Respuesta estándar',
      it: 'Risposta standard',
      pt: 'Resposta padrão',
      tr: 'Standart yanıt', ar: 'رد عادي', pl: 'Odpowiedź standardowa', ru: 'Стандартный ответ', uk: 'Стандартна відповідь', fa: 'پاسخ استاندارد', ro: 'Răspuns standard', vi: 'Trả lời mẫu', zh: '标准回复', tl: 'Karaniwang sagot', hi: 'सामान्य जवाब', ur: 'عام جواب',
    },
  },
  {
    id: 'more_time',
    labels: {
      en: 'Ask for more time',
      de: 'Fristverlängerung',
      fr: 'Demander un délai',
      es: 'Pedir más plazo',
      it: 'Chiedere più tempo',
      pt: 'Pedir mais prazo',
      tr: 'Ek süre iste', ar: 'طلب مهلة إضافية', pl: 'Poproś o więcej czasu', ru: 'Попросить отсрочку', uk: 'Попросити більше часу', fa: 'درخواست مهلت بیشتر', ro: 'Cere mai mult timp', vi: 'Xin thêm thời gian', zh: '申请延期', tl: 'Humingi ng dagdag na oras', hi: 'और समय माँगें', ur: 'مزید وقت مانگیں',
    },
  },
  {
    id: 'dispute',
    labels: {
      en: 'Dispute / question',
      de: 'Widerspruch / prüfen',
      fr: 'Contester / vérifier',
      es: 'Impugnar / revisar',
      it: 'Contestare / chiarire',
      pt: 'Contestar / verificar',
      tr: 'İtiraz et / sor', ar: 'اعتراض / استفسار', pl: 'Zakwestionuj / zapytaj', ru: 'Оспорить / уточнить', uk: 'Оскаржити / уточнити', fa: 'اعتراض / پرسش', ro: 'Contestă / întreabă', vi: 'Khiếu nại / hỏi', zh: '提出异议或询问', tl: 'Tutulan / magtanong', hi: 'आपत्ति / सवाल', ur: 'اعتراض / سوال',
    },
  },
  {
    id: 'installments',
    labels: {
      en: 'Pay in installments',
      de: 'Ratenzahlung',
      fr: 'Paiement échelonné',
      es: 'Pago a plazos',
      it: 'Pagamento a rate',
      pt: 'Pagamento em prestações',
      tr: 'Taksitle öde', ar: 'الدفع بالتقسيط', pl: 'Zapłać w ratach', ru: 'Платить частями', uk: 'Сплатити частинами', fa: 'پرداخت قسطی', ro: 'Plată în rate', vi: 'Trả góp', zh: '分期付款', tl: 'Magbayad nang hulugan', hi: 'किस्तों में भुगतान', ur: 'قسطوں میں ادائیگی',
    },
  },
  {
    id: 'already_paid',
    labels: {
      en: 'Already paid',
      de: 'Bereits bezahlt',
      fr: 'Déjà payé',
      es: 'Ya pagado',
      it: 'Già pagato',
      pt: 'Já pago',
      tr: 'Zaten ödendi', ar: 'تم الدفع مسبقًا', pl: 'Już zapłacono', ru: 'Уже оплачено', uk: 'Уже сплачено', fa: 'قبلاً پرداخت شده', ro: 'Deja plătit', vi: 'Đã trả tiền', zh: '已付款', tl: 'Bayad na', hi: 'पहले ही भुगतान किया', ur: 'پہلے ہی ادا کر دیا',
    },
  },
  {
    id: 'refund_clarify',
    labels: {
      en: 'Refund / clarify',
      de: 'Erstattung / Klärung',
      fr: 'Remboursement / précision',
      es: 'Reembolso / aclaración',
      it: 'Rimborso / chiarimento',
      pt: 'Reembolso / esclarecimento',
      tr: 'İade / açıklama', ar: 'استرداد / توضيح', pl: 'Zwrot / wyjaśnienie', ru: 'Возврат / уточнение', uk: 'Повернення / уточнення', fa: 'بازپرداخت / توضیح', ro: 'Rambursare / clarificare', vi: 'Hoàn tiền / làm rõ', zh: '退款或澄清', tl: 'Refund / paglilinaw', hi: 'धनवापसी / स्पष्टीकरण', ur: 'رقم کی واپسی / وضاحت',
    },
  },
];

export function replyGoalLabel(goal: ReplyGoal, uiLang: string): string {
  const L = uiLanguage(uiLang);
  const opt = REPLY_GOAL_OPTIONS.find((o) => o.id === goal);
  return opt ? opt.labels[L] : REPLY_GOAL_OPTIONS[0].labels[L];
}

interface Ctx { ref: string; amount: string; deadline: string }

function goalDraft(goal: Exclude<ReplyGoal, 'default'>, L: Lang, c: Ctx): string {
  const r = c.ref;
  const a = c.amount;
  const d = c.deadline;

  if (goal === 'more_time') {
    const T: Record<Lang, string> = {
      en: `Subject: Request for deadline extension (Ref: ${r})\n\nHello,\n\nRegarding your letter (Ref: ${r}${d ? `, deadline ${d}` : ''}${a ? `, amount ${a}` : ''}), I kindly request an extension of the deadline by [14 days / until date] so I can review the details and respond properly.\n\nPlease confirm the new deadline in writing.\n\nKind regards,\n[Your name]`,
      de: `Betreff: Bitte um Fristverlängerung (Az./Ref.: ${r})\n\nSehr geehrte Damen und Herren,\n\nbezüglich Ihres Schreibens (Ref.: ${r}${d ? `, Frist ${d}` : ''}${a ? `, Betrag ${a}` : ''}) bitte ich höflich um eine Fristverlängerung um [14 Tage / bis zum Datum], um die Unterlagen sorgfältig zu prüfen.\n\nBitte bestätigen Sie mir die neue Frist kurz schriftlich.\n\nMit freundlichen Grüßen\n[Ihr Name]`,
      fr: `Objet : Demande de délai supplémentaire (Réf. : ${r})\n\nMadame, Monsieur,\n\nSuite à votre courrier (réf. : ${r}${d ? `, échéance le ${d}` : ''}${a ? `, montant ${a}` : ''}), je vous prie de bien vouloir m'accorder un délai supplémentaire jusqu’au [date] afin de vérifier les éléments et vous répondre.\n\nMerci de bien vouloir me confirmer la nouvelle date limite par écrit.\n\nCordialement,\n[Votre nom]`,
      es: `Asunto: Solicitud de ampliación de plazo (Ref.: ${r})\n\nEstimados señores:\n\nEn relación con su carta (ref.: ${r}${d ? `, fecha límite ${d}` : ''}${a ? `, importe ${a}` : ''}), solicito atentamente una ampliación del plazo de [14 días / hasta la fecha] para poder revisar la documentación y responder correctamente.\n\nLes ruego confirmen la nueva fecha por escrito.\n\nAtentamente,\n[Su nombre]`,
      it: `Oggetto: Richiesta di proroga della scadenza (Rif.: ${r})\n\nGentili Signori,\n\nin riferimento alla vostra comunicazione (rif.: ${r}${d ? `, scadenza ${d}` : ''}${a ? `, importo ${a}` : ''}), chiedo cortesemente una proroga di [14 giorni / fino alla data] per poter verificare i dettagli e rispondere correttamente.\n\nVi prego di confermare per iscritto la nuova scadenza.\n\nCordiali saluti,\n[Il tuo nome]`,
      pt: `Assunto: Pedido de prorrogação de prazo (Ref.: ${r})\n\nExmos. Senhores,\n\nRelativamente à vossa carta (ref.: ${r}${d ? `, prazo ${d}` : ''}${a ? `, valor ${a}` : ''}), venho solicitar o alargamento do prazo em [14 dias / até à data] para poder verificar os detalhes e responder adequadamente.\n\nAgradeço confirmação escrita do novo prazo.\n\nCom os melhores cumprimentos,\n[O seu nome]`,
    };
    return T[L];
  }

  if (goal === 'dispute') {
    const T: Record<Lang, string> = {
      en: `Subject: Dispute / request for review (Ref: ${r})\n\nHello,\n\nI am writing to formally question the claim in your letter (Ref: ${r}${a ? `, amount ${a}` : ''}). I believe this charge is incorrect because [explain reason].\n\nPlease pause any collection or penalty while you review this matter, and send an itemized breakdown and supporting documents.\n\nKind regards,\n[Your name]`,
      de: `Betreff: Widerspruch / Bitte um Überprüfung (Az./Ref.: ${r})\n\nSehr geehrte Damen und Herren,\n\nhiermit widerspreche ich der Forderung aus Ihrem Schreiben (Ref.: ${r}${a ? `, Betrag ${a}` : ''}). Nach meiner Prüfung ist der Betrag nicht korrekt, da [Grund angeben].\n\nBitte setzen Sie Mahnungen bis zur Klärung aus und senden Sie mir eine detaillierte Aufstellung mit Nachweisen.\n\nMit freundlichen Grüßen\n[Ihr Name]`,
      fr: `Objet : Contestation et demande de vérification (Réf. : ${r})\n\nMadame, Monsieur,\n\nPar la présente, je conteste le montant indiqué dans votre courrier (réf. : ${r}${a ? `, montant ${a}` : ''}), car [indiquer le motif].\n\nJe vous prie de suspendre toute procédure de recouvrement pendant l'examen de ce dossier et de me transmettre un décompte détaillé avec justificatifs.\n\nCordialement,\n[Votre nom]`,
      es: `Asunto: Impugnación y solicitud de revisión (Ref.: ${r})\n\nEstimados señores:\n\nPor la presente impugno el cargo indicado en su carta (ref.: ${r}${a ? `, importe ${a}` : ''}), ya que considero que es incorrecto porque [indicar motivo].\n\nLes ruego suspender cualquier recargo mientras revisan el caso y enviarme un desglose detallado con los justificantes.\n\nAtentamente,\n[Su nombre]`,
      it: `Oggetto: Contestazione e richiesta di verifica (Rif.: ${r})\n\nGentili Signori,\n\ncon la presente contesto l'importo indicato nella vostra comunicazione (rif.: ${r}${a ? `, importo ${a}` : ''}), in quanto ritengo sia errato perché [indicare il motivo].\n\nVi chiedo di sospendere eventuali solleciti durante la verifica e di inviare un dettaglio scritto delle voci addebitate.\n\nCordiali saluti,\n[Il tuo nome]`,
      pt: `Assunto: Contestação e pedido de revisão (Ref.: ${r})\n\nExmos. Senhores,\n\nVenho por este meio contestar o valor indicado na vossa carta (ref.: ${r}${a ? `, valor ${a}` : ''}), por considerar que está incorreto devido a [indicar motivo].\n\nSolicito a suspensão de quaisquer penalizações enquanto analisam o assunto e o envio de uma discriminação detalhada com comprovativos.\n\nCom os melhores cumprimentos,\n[O seu nome]`,
    };
    return T[L];
  }

  if (goal === 'installments') {
    const T: Record<Lang, string> = {
      en: `Subject: Request for installment payment plan (Ref: ${r})\n\nHello,\n\nRegarding the amount of ${a || '[amount]'} (Ref: ${r}${d ? `, due ${d}` : ''}), I would like to pay in monthly installments of [amount per month] starting on [date].\n\nPlease confirm if this payment plan is acceptable and provide the payment reference to use.\n\nKind regards,\n[Your name]`,
      de: `Betreff: Antrag auf Ratenzahlung (Az./Ref.: ${r})\n\nSehr geehrte Damen und Herren,\n\nfür den offenen Betrag von ${a || '[Betrag]'} (Ref.: ${r}${d ? `, fällig am ${d}` : ''}) möchte ich eine Ratenzahlung in monatlichen Raten von [Betrag pro Monat] ab dem [Datum] beantragen.\n\nBitte bestätigen Sie mir den Zahlungsplan und den zu verwendenden Verwendungszweck schriftlich.\n\nMit freundlichen Grüßen\n[Ihr Name]`,
      fr: `Objet : Demande de paiement échelonné (Réf. : ${r})\n\nMadame, Monsieur,\n\nConcernant la somme de ${a || '[montant]'} (réf. : ${r}${d ? `, échéance ${d}` : ''}), je souhaiterais régler ce montant en mensualités de [montant par mois] à compter du [date].\n\nMerci de me confirmer votre accord par écrit ainsi que la référence de paiement à utiliser.\n\nCordialement,\n[Votre nom]`,
      es: `Asunto: Solicitud de pago a plazos (Ref.: ${r})\n\nEstimados señores:\n\nEn relación con el importe de ${a || '[importe]'} (ref.: ${r}${d ? `, vencimiento ${d}` : ''}), solicito abonarlo en cuotas mensuales de [importe mensual] a partir del [fecha].\n\nLes ruego confirmen por escrito si aceptan este plan y la referencia de pago correspondiente.\n\nAtentamente,\n[Su nombre]`,
      it: `Oggetto: Richiesta di pagamento a rate (Rif.: ${r})\n\nGentili Signori,\n\nin merito all'importo di ${a || '[importo]'} (rif.: ${r}${d ? `, scadenza ${d}` : ''}), chiedo la possibilità di pagare in rate mensili di [importo mensile] a partire dal [data].\n\nVi prego di confermare per iscritto il piano di pagamento e la causale da indicare.\n\nCordiali saluti,\n[Il tuo nome]`,
      pt: `Assunto: Pedido de pagamento em prestações (Ref.: ${r})\n\nExmos. Senhores,\n\nRelativamente ao valor de ${a || '[valor]'} (ref.: ${r}${d ? `, vencimento ${d}` : ''}), gostaria de solicitar o pagamento em prestações mensais de [valor mensal] a partir de [data].\n\nAgradeço confirmação por escrito deste plano e da referência de pagamento a utilizar.\n\nCom os melhores cumprimentos,\n[O seu nome]`,
    };
    return T[L];
  }

  if (goal === 'already_paid') {
    const T: Record<Lang, string> = {
      en: `Subject: Payment already made (Ref: ${r})\n\nHello,\n\nRegarding your letter (Ref: ${r}${a ? `, amount ${a}` : ''}), I have already paid this amount on [payment date] via [bank transfer / card]. Proof of payment is attached.\n\nPlease confirm in writing that my account is settled and no further action is needed.\n\nKind regards,\n[Your name]`,
      de: `Betreff: Zahlung bereits erfolgt (Az./Ref.: ${r})\n\nSehr geehrte Damen und Herren,\n\nzu Ihrem Schreiben (Ref.: ${r}${a ? `, Betrag ${a}` : ''}) teile ich Ihnen mit, dass ich den Betrag bereits am [Zahlungsdatum] per [Überweisung / Karte] bezahlt habe. Den Zahlungsnachweis füge ich bei.\n\nBitte bestätigen Sie mir kurz schriftlich, dass die Angelegenheit erledigt ist.\n\nMit freundlichen Grüßen\n[Ihr Name]`,
      fr: `Objet : Paiement déjà effectué (Réf. : ${r})\n\nMadame, Monsieur,\n\nSuite à votre courrier (réf. : ${r}${a ? `, montant ${a}` : ''}), je vous informe avoir déjà réglé cette somme le [date du paiement] par [virement / carte]. Vous trouverez le justificatif en pièce jointe.\n\nMerci de bien vouloir me confirmer par écrit que le dossier est clos.\n\nCordialement,\n[Votre nom]`,
      es: `Asunto: Pago ya realizado (Ref.: ${r})\n\nEstimados señores:\n\nEn relación con su carta (ref.: ${r}${a ? `, importe ${a}` : ''}), les informo de que ya realicé el pago el [fecha de pago] mediante [transferencia / tarjeta]. Adjunto el comprobante.\n\nLes ruego confirmen por escrito que la cuenta está saldada.\n\nAtentamente,\n[Su nombre]`,
      it: `Oggetto: Pagamento già effettuato (Rif.: ${r})\n\nGentili Signori,\n\nin riferimento alla vostra comunicazione (rif.: ${r}${a ? `, importo ${a}` : ''}), comunico di aver già effettuato il pagamento in data [data del pagamento] tramite [bonifico / carta]. Allego la ricevuta.\n\nVi prego di confermare per iscritto che la posizione è chiusa.\n\nCordiali saluti,\n[Il tuo nome]`,
      pt: `Assunto: Pagamento já efetuado (Ref.: ${r})\n\nExmos. Senhores,\n\nRelativamente à vossa carta (ref.: ${r}${a ? `, valor ${a}` : ''}), informo que já efetuei o pagamento em [data do pagamento] por [transferência / cartão]. Envio em anexo o comprovativo.\n\nAgradeço confirmação por escrito de que o assunto está regularizado.\n\nCom os melhores cumprimentos,\n[O seu nome]`,
    };
    return T[L];
  }

  // refund_clarify
  const T: Record<Lang, string> = {
    en: `Subject: Request for refund / clarification (Ref: ${r})\n\nHello,\n\nRegarding your letter (Ref: ${r}${a ? `, amount ${a}` : ''}), please confirm the exact refund amount, when it will be issued, and whether you need any further information from me.\n\nPlease reply in writing to this message.\n\nKind regards,\n[Your name]`,
    de: `Betreff: Bitte um Erstattung / Klärung (Az./Ref.: ${r})\n\nSehr geehrte Damen und Herren,\n\nbezüglich Ihres Schreibens (Ref.: ${r}${a ? `, Betrag ${a}` : ''}) bitte ich um schriftliche Bestätigung des genauen Erstattungsbetrags, des Auszahlungsdatums und ob noch Angaben von mir benötigt werden.\n\nMit freundlichen Grüßen\n[Ihr Name]`,
    fr: `Objet : Demande de remboursement / précisions (Réf. : ${r})\n\nMadame, Monsieur,\n\nSuite à votre courrier (réf. : ${r}${a ? `, montant ${a}` : ''}), pourriez-vous me confirmer par écrit le montant exact du remboursement, la date prévue de versement et si vous avez besoin d'autres informations de ma part ?\n\nCordialement,\n[Votre nom]`,
    es: `Asunto: Solicitud de reembolso / aclaración (Ref.: ${r})\n\nEstimados señores:\n\nEn relación con su carta (ref.: ${r}${a ? `, importe ${a}` : ''}), les ruego confirmen por escrito el importe exacto del reembolso, cuándo se efectuará y si necesitan algún dato adicional por mi parte.\n\nAtentamente,\n[Su nombre]`,
    it: `Oggetto: Richiesta di rimborso / chiarimento (Rif.: ${r})\n\nGentili Signori,\n\nin riferimento alla vostra comunicazione (rif.: ${r}${a ? `, importo ${a}` : ''}), vi chiedo di confermare per iscritto l'importo esatto del rimborso, la data prevista e se occorrono ulteriori informazioni da parte mia.\n\nCordiali saluti,\n[Il tuo nome]`,
    pt: `Assunto: Pedido de reembolso / esclarecimento (Ref.: ${r})\n\nExmos. Senhores,\n\nRelativamente à vossa carta (ref.: ${r}${a ? `, valor ${a}` : ''}), agradeço confirmação por escrito do valor exato do reembolso, da data prevista e se necessitam de mais alguma informação da minha parte.\n\nCom os melhores cumprimentos,\n[O seu nome]`,
  };
  return T[L];
}

/** Build the reply pair (docLang + userLang) for any selected goal. */
export function buildGoalReply(card: ActionCard, goal: ReplyGoal, userUiLang: string): { docLang: Lang; docText: string; userText: string } {
  const docL: Lang = card.reply.docLang || card.docLanguage.value || 'en';
  const userL: Lang = cardLang(userUiLang);
  if (goal === 'default') {
    const regen = regenerateActions({ ...card, replyGoal: goal, userLanguage: userL, reply: { ...card.reply, docLang: docL, edited: false } });
    return {
      docLang: regen.reply.docLang,
      docText: regen.reply.docText,
      userText: regen.reply.userText,
    };
  }
  const amount = statedAmount(card.amount);
  const makeCtx = (L: Lang): Ctx => ({
    ref: card.reference.value || { en: '[reference]', fr: '[référence]', de: '[Aktenzeichen]', it: '[riferimento]', es: '[referencia]', pt: '[referência]' }[L],
    amount: amount ? formatAmount(amount, L) : '',
    deadline: card.deadline.value ? formatDate(card.deadline.value, L) : '',
  });
  return {
    docLang: docL,
    docText: goalDraft(goal, docL, makeCtx(docL)),
    userText: goalDraft(goal, userL, makeCtx(userL)),
  };
}

/** Compute a follow-up ISO date N days from a Date (local calendar date). */
export function followUpDateIso(days: number, now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return shiftIsoDate(`${y}-${m}-${d}`, days);
}
