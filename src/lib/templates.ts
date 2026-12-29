import type { HotelStatus } from './extract/hotel';
import { makeT, STRINGS } from './i18n';
import type { ActionCard, DeadlineCalc, DocType, Lang, UiLangCode } from './types';
import { TYPE_LABEL_EXTRA as V1_TYPE_EXTRA } from './templates-v1';
import { V1_LABEL, V1_NEXT, V1_REPLY } from './templates-v1';

type T = Record<Lang, string>;

function cardStrings(key: 'action_rent' | 'action_lease'): T {
  const [en, de, fr, es, it, pt] = STRINGS[key];
  return { en, de, fr, es, it, pt };
}

export const DOC_TYPE_LABEL: Record<DocType, T> = {
  ...V1_LABEL,
  rent_notice: { en: "Rent / lease notice", de: "Mitteilung zum Mietverhältnis", fr: "Avis concernant le bail", es: "Aviso de alquiler o arrendamiento", it: "Avviso di locazione", pt: "Aviso de arrendamento" },
  parking_fine: { en: 'Parking / traffic fine', de: 'Park- / Bußgeldbescheid', fr: 'Amende de stationnement / circulation', es: 'Multa de aparcamiento / tráfico', it: 'Multa per sosta / traffico', pt: 'Multa de estacionamento / trânsito' },
  medicine_label: { en: 'Medicine label', de: 'Arzneimittel-Etikett', fr: 'Étiquette de médicament', es: 'Etiqueta de medicamento', it: 'Etichetta di farmaco', pt: 'Rótulo de medicamento' },
  airline_cancellation: { en: 'Airline cancellation', de: 'Flugannullierung', fr: 'Annulation de vol', es: 'Cancelación de vuelo', it: 'Cancellazione volo', pt: 'Cancelamento de voo' },
  hotel_cancellation: { en: 'Hotel booking / cancellation rules', de: 'Hotelbuchung / Stornobedingungen', fr: "Réservation d'hôtel / conditions d'annulation", es: 'Reserva de hotel / condiciones de cancelación', it: 'Prenotazione hotel / condizioni di cancellazione', pt: 'Reserva de hotel / condições de cancelamento' },
  visa_entry: { en: 'Visa / entry / residence letter', de: 'Visum / Einreise / Aufenthalt', fr: 'Visa / entrée / titre de séjour', es: 'Visado / entrada / residencia', it: 'Visto / ingresso / soggiorno', pt: 'Visto / entrada / residência' },
  rental_move_in: { en: 'Rental move-in sheet', de: 'Wohnungsübergabe / Mietprotokoll', fr: 'État des lieux / location', es: 'Hoja de entrada / alquiler', it: 'Verbale di consegna / affitto', pt: 'Auto de entrega / arrendamento' },
  unknown: { en: 'Unknown document type', de: 'Unbekannter Dokumenttyp', fr: 'Type de document inconnu', es: 'Tipo de documento desconocido', it: 'Tipo di documento sconosciuto', pt: 'Tipo de documento desconhecido' },
};

export const DISCLAIMER: T = {
  en: 'This card can be wrong. Check the original document. Not legal or medical advice.',
  de: 'Diese Karte kann falsch sein. Prüfen Sie das Originaldokument. Keine Rechts- oder medizinische Beratung.',
  fr: "Cette fiche peut se tromper. Vérifiez le document original. Ce n'est pas un conseil juridique ou médical.",
  es: 'Esta tarjeta puede equivocarse. Compruebe el documento original. No es asesoramiento legal ni médico.',
  it: 'Questa scheda può sbagliare. Controlla il documento originale. Non è una consulenza legale o medica.',
  pt: 'Este cartão pode estar errado. Confira o documento original. Não é aconselhamento jurídico ou médico.',
};

const THE_AMOUNT: T = { en: 'the amount', de: 'den Betrag', fr: 'le montant', es: 'el importe', it: "l'importo", pt: 'o valor' };

/** Next action, with a date ({date}) and without. {amount} is always filled (number or generic word). */
const NEXT: Record<DocType, { withDate: T; noDate: T }> = {
  ...V1_NEXT,
  rent_notice: {
    withDate: cardStrings('action_rent'),
    noDate: cardStrings('action_lease'),
  },
  parking_fine: {
    withDate: {
      en: 'Pay {amount} by {date} (quote the reference), or contest it in writing before then if you think it is wrong.',
      de: 'Zahlen Sie {amount} bis {date} (mit Aktenzeichen) oder legen Sie vorher schriftlich Widerspruch ein, wenn Sie ihn für falsch halten.',
      fr: "Payez {amount} avant le {date} (en indiquant la référence), ou contestez par écrit avant cette date si vous pensez que c'est une erreur.",
      es: 'Pague {amount} antes del {date} (indicando la referencia) o recúrrala por escrito antes de esa fecha si cree que es un error.',
      it: "Paga {amount} entro il {date} (indicando il riferimento) oppure contesta per iscritto prima di tale data se pensi che sia un errore.",
      pt: 'Pague {amount} até {date} (indicando a referência) ou conteste por escrito antes dessa data se achar que está errado.',
    },
    noDate: {
      en: 'Find the payment deadline on the original (not detected), then pay {amount} or contest it in writing before it.',
      de: 'Suchen Sie die Zahlungsfrist im Original (nicht erkannt) und zahlen Sie {amount} oder legen Sie vorher Widerspruch ein.',
      fr: "Cherchez la date limite sur l'original (non détectée), puis payez {amount} ou contestez par écrit avant.",
      es: 'Busque el plazo de pago en el original (no detectado) y pague {amount} o recurra por escrito antes.',
      it: "Cerca la scadenza di pagamento sull'originale (non rilevata), poi paga {amount} o contesta per iscritto prima.",
      pt: 'Procure o prazo de pagamento no original (não detetado) e pague {amount} ou conteste por escrito antes.',
    },
  },
  medicine_label: {
    withDate: {
      en: 'Before taking it, show this label to a pharmacist and confirm it is right for you. Do not use after {date}.',
      de: 'Zeigen Sie dieses Etikett vor der Einnahme in einer Apotheke und lassen Sie sich bestätigen, dass es für Sie geeignet ist. Nicht nach dem {date} verwenden.',
      fr: "Avant de le prendre, montrez cette étiquette à un pharmacien et faites confirmer qu'il vous convient. Ne pas utiliser après le {date}.",
      es: 'Antes de tomarlo, enseñe esta etiqueta a un farmacéutico y confirme que es adecuado para usted. No usar después del {date}.',
      it: 'Prima di assumerlo, mostra questa etichetta a un farmacista e fatti confermare che è adatto a te. Non usare dopo il {date}.',
      pt: 'Antes de tomar, mostre este rótulo a um farmacêutico e confirme que é adequado para si. Não usar depois de {date}.',
    },
    noDate: {
      en: 'Before taking it, show this label to a pharmacist and confirm it is right for you and how to take it.',
      de: 'Zeigen Sie dieses Etikett vor der Einnahme in einer Apotheke und lassen Sie sich Eignung und Einnahme bestätigen.',
      fr: "Avant de le prendre, montrez cette étiquette à un pharmacien et faites confirmer qu'il vous convient et comment le prendre.",
      es: 'Antes de tomarlo, enseñe esta etiqueta a un farmacéutico y confirme que es adecuado para usted y cómo tomarlo.',
      it: 'Prima di assumerlo, mostra questa etichetta a un farmacista e fatti confermare che è adatto a te e come assumerlo.',
      pt: 'Antes de tomar, mostre este rótulo a um farmacêutico e confirme que é adequado para si e como tomar.',
    },
  },
  airline_cancellation: {
    withDate: {
      en: 'Choose a refund ({amount}) or rebooking and submit your request by {date}. Keep a copy of this notice.',
      de: 'Wählen Sie Erstattung ({amount}) oder Umbuchung und stellen Sie den Antrag bis {date}. Bewahren Sie diese Mitteilung auf.',
      fr: "Choisissez remboursement ({amount}) ou réacheminement et envoyez votre demande avant le {date}. Gardez une copie de cet avis.",
      es: 'Elija reembolso ({amount}) o cambio de vuelo y envíe su solicitud antes del {date}. Guarde una copia de este aviso.',
      it: 'Scegli rimborso ({amount}) o riprotezione e invia la richiesta entro il {date}. Conserva una copia di questo avviso.',
      pt: 'Escolha reembolso ({amount}) ou remarcação e envie o pedido até {date}. Guarde uma cópia deste aviso.',
    },
    noDate: {
      en: 'Choose a refund ({amount}) or rebooking and submit your request as soon as possible. Keep a copy of this notice.',
      de: 'Wählen Sie Erstattung ({amount}) oder Umbuchung und stellen Sie den Antrag so bald wie möglich. Bewahren Sie diese Mitteilung auf.',
      fr: 'Choisissez remboursement ({amount}) ou réacheminement et envoyez votre demande au plus vite. Gardez une copie de cet avis.',
      es: 'Elija reembolso ({amount}) o cambio de vuelo y envíe su solicitud cuanto antes. Guarde una copia de este aviso.',
      it: 'Scegli rimborso ({amount}) o riprotezione e invia la richiesta il prima possibile. Conserva una copia di questo avviso.',
      pt: 'Escolha reembolso ({amount}) ou remarcação e envie o pedido o mais rápido possível. Guarde uma cópia deste aviso.',
    },
  },
  hotel_cancellation: {
    withDate: {
      en: 'If you might not go, cancel in writing before {date} to avoid paying {amount}. Ask for written confirmation.',
      de: 'Falls Sie eventuell nicht anreisen, stornieren Sie schriftlich vor dem {date}, um {amount} zu vermeiden. Bitten Sie um schriftliche Bestätigung.',
      fr: "Si vous risquez de ne pas venir, annulez par écrit avant le {date} pour éviter de payer {amount}. Demandez une confirmation écrite.",
      es: 'Si puede que no vaya, cancele por escrito antes del {date} para no pagar {amount}. Pida confirmación por escrito.',
      it: 'Se potresti non andare, cancella per iscritto entro il {date} per evitare di pagare {amount}. Chiedi una conferma scritta.',
      pt: 'Se talvez não for, cancele por escrito antes de {date} para evitar pagar {amount}. Peça confirmação por escrito.',
    },
    noDate: {
      en: 'Find the free-cancellation deadline on the original (not detected). Cancel in writing before it to avoid paying {amount}.',
      de: 'Suchen Sie die Frist für kostenlose Stornierung im Original (nicht erkannt) und stornieren Sie vorher schriftlich, um {amount} zu vermeiden.',
      fr: "Cherchez la date limite d'annulation gratuite sur l'original (non détectée) et annulez par écrit avant pour éviter {amount}.",
      es: 'Busque en el original el plazo de cancelación gratuita (no detectado) y cancele por escrito antes para no pagar {amount}.',
      it: "Cerca sull'originale la scadenza per la cancellazione gratuita (non rilevata) e cancella per iscritto prima per evitare {amount}.",
      pt: 'Procure no original o prazo de cancelamento gratuito (não detetado) e cancele por escrito antes para evitar {amount}.',
    },
  },
  visa_entry: {
    withDate: {
      en: 'Send the requested documents / payment ({amount}) before {date} and keep proof that you sent them.',
      de: 'Senden Sie die angeforderten Unterlagen / Zahlung ({amount}) vor dem {date} und bewahren Sie einen Nachweis auf.',
      fr: "Envoyez les pièces / le paiement demandés ({amount}) avant le {date} et gardez une preuve d'envoi.",
      es: 'Envíe los documentos / el pago solicitados ({amount}) antes del {date} y guarde el justificante de envío.',
      it: "Invia i documenti / il pagamento richiesti ({amount}) entro il {date} e conserva la prova dell'invio.",
      pt: 'Envie os documentos / o pagamento pedidos ({amount}) até {date} e guarde o comprovativo de envio.',
    },
    noDate: {
      en: 'Find what is requested and by when on the original (deadline not detected). Reply in writing and keep proof.',
      de: 'Prüfen Sie im Original, was bis wann verlangt wird (Frist nicht erkannt). Antworten Sie schriftlich und bewahren Sie einen Nachweis auf.',
      fr: "Vérifiez sur l'original ce qui est demandé et pour quand (date non détectée). Répondez par écrit et gardez une preuve.",
      es: 'Compruebe en el original qué se pide y para cuándo (plazo no detectado). Responda por escrito y guarde justificante.',
      it: "Verifica sull'originale cosa viene richiesto ed entro quando (scadenza non rilevata). Rispondi per iscritto e conserva la prova.",
      pt: 'Verifique no original o que é pedido e até quando (prazo não detetado). Responda por escrito e guarde comprovativo.',
    },
  },
  rental_move_in: {
    withDate: {
      en: 'Photograph every room now, note all existing damage on the sheet and return it signed before {date}. Your deposit ({amount}) depends on it.',
      de: 'Fotografieren Sie jetzt alle Räume, notieren Sie alle Schäden im Protokoll und geben Sie es vor dem {date} unterschrieben zurück. Ihre Kaution ({amount}) hängt davon ab.',
      fr: "Photographiez chaque pièce maintenant, notez tous les défauts sur la fiche et rendez-la signée avant le {date}. Votre dépôt ({amount}) en dépend.",
      es: 'Fotografíe ahora cada habitación, anote todos los desperfectos en la hoja y devuélvala firmada antes del {date}. Su fianza ({amount}) depende de ello.',
      it: 'Fotografa ora ogni stanza, annota tutti i danni sul verbale e restituiscilo firmato entro il {date}. Il tuo deposito ({amount}) dipende da questo.',
      pt: 'Fotografe agora cada divisão, anote todos os danos na folha e devolva-a assinada até {date}. A sua caução ({amount}) depende disso.',
    },
    noDate: {
      en: 'Photograph every room now, note all existing damage on the sheet and return it signed quickly (deadline not detected). Your deposit ({amount}) depends on it.',
      de: 'Fotografieren Sie jetzt alle Räume, notieren Sie alle Schäden und geben Sie das Protokoll zügig unterschrieben zurück (Frist nicht erkannt). Ihre Kaution ({amount}) hängt davon ab.',
      fr: 'Photographiez chaque pièce, notez tous les défauts et rendez la fiche signée rapidement (date non détectée). Votre dépôt ({amount}) en dépend.',
      es: 'Fotografíe cada habitación, anote todos los desperfectos y devuelva la hoja firmada pronto (plazo no detectado). Su fianza ({amount}) depende de ello.',
      it: 'Fotografa ogni stanza, annota tutti i danni e restituisci il verbale firmato presto (scadenza non rilevata). Il tuo deposito ({amount}) dipende da questo.',
      pt: 'Fotografe cada divisão, anote todos os danos e devolva a folha assinada rapidamente (prazo não detetado). A sua caução ({amount}) depende disso.',
    },
  },
  unknown: {
    withDate: {
      en: 'Document type not recognised. A date was found ({date}); ask someone who reads the language to check what it means.',
      de: 'Dokumenttyp nicht erkannt. Ein Datum wurde gefunden ({date}); lassen Sie es von jemandem prüfen, der die Sprache liest.',
      fr: "Type de document non reconnu. Une date a été trouvée ({date}) ; faites vérifier par quelqu'un qui lit la langue.",
      es: 'Tipo de documento no reconocido. Se encontró una fecha ({date}); pida a alguien que lea el idioma que lo revise.',
      it: 'Tipo di documento non riconosciuto. È stata trovata una data ({date}); fallo controllare da qualcuno che legge la lingua.',
      pt: 'Tipo de documento não reconhecido. Foi encontrada uma data ({date}); peça a alguém que leia a língua para verificar.',
    },
    noDate: {
      en: 'Document type not recognised. Ask someone who reads the language, or the sender, what you need to do and by when.',
      de: 'Dokumenttyp nicht erkannt. Fragen Sie jemanden, der die Sprache liest, oder den Absender, was bis wann zu tun ist.',
      fr: "Type de document non reconnu. Demandez à quelqu'un qui lit la langue, ou à l'expéditeur, quoi faire et pour quand.",
      es: 'Tipo de documento no reconocido. Pregunte a alguien que lea el idioma, o al remitente, qué debe hacer y para cuándo.',
      it: 'Tipo di documento non riconosciuto. Chiedi a qualcuno che legge la lingua, o al mittente, cosa fare ed entro quando.',
      pt: 'Tipo de documento não reconhecido. Pergunte a alguém que leia a língua, ou ao remetente, o que fazer e até quando.',
    },
  },
};

const PROPERTY_CANCELLED: T = {
  en: 'The hotel cancelled your stay. Keep the notice and check whether a refund applies.',
  de: 'Das Hotel hat Ihren Aufenthalt storniert. Bewahren Sie das Schreiben auf und prüfen Sie, ob Ihnen eine Erstattung zusteht.',
  fr: "L’hôtel a annulé votre séjour. Conservez le courrier et vérifiez si vous avez droit à un remboursement.",
  es: 'El hotel ha cancelado su estancia. Guarde el aviso y compruebe si le corresponde un reembolso.',
  it: 'L’hotel ha cancellato il tuo soggiorno. Conserva la comunicazione e verifica se hai diritto a un rimborso.',
  pt: 'O hotel cancelou a sua estadia. Guarde o aviso e verifique se tem direito a um reembolso.',
};
const CANCELLATION_CONFIRMED: T = {
  en: 'Keep the cancellation confirmation and check for any refund or charges.',
  de: 'Bewahren Sie die Stornierungsbestätigung auf und prüfen Sie mögliche Erstattungen oder Gebühren.',
  fr: "Conservez la confirmation d’annulation et vérifiez les éventuels remboursements ou frais.",
  es: 'Guarde la confirmación de cancelación y compruebe si hay reembolsos o cargos.',
  it: 'Conserva la conferma di cancellazione e verifica eventuali rimborsi o addebiti.',
  pt: 'Guarde a confirmação do cancelamento e verifique se há reembolsos ou encargos.',
};
export const CHECK_REQUEST: T = {
  en: 'Verify the request directly with the hotel using a trusted contact before {date}.',
  de: 'Prüfen Sie die Anfrage vor dem {date} direkt beim Hotel über eine vertrauenswürdige Kontaktadresse.',
  fr: "Vérifiez la demande directement auprès de l’hôtel avant le {date} en utilisant des coordonnées fiables.",
  es: 'Verifique la solicitud directamente con el hotel antes del {date} por un medio de confianza.',
  it: 'Verifica la richiesta direttamente con l’hotel tramite un contatto affidabile entro il {date}.',
  pt: 'Confirme o pedido diretamente com o hotel através de um contacto de confiança antes de {date}.',
};
const HOTEL_CANCELLED_REPLY: T = {
  en: 'Hello,\nThank you for the cancellation notice for my reservation{refPart}. Could you clarify whether any refund or charges apply?\nKind regards',
  de: 'Guten Tag,\nvielen Dank für die Stornierungsmitteilung zu meiner Reservierung{refPart}. Können Sie mir mitteilen, ob ich eine Erstattung erhalte oder Gebühren anfallen?\nMit freundlichen Grüßen',
  fr: 'Bonjour,\nMerci pour votre avis d’annulation de ma réservation{refPart}. Pourriez-vous me préciser si un remboursement ou des frais sont prévus ?\nCordialement',
  es: 'Hola,\nGracias por el aviso de cancelación de mi reserva{refPart}. ¿Podrían aclararme si corresponde algún reembolso o cargo?\nUn saludo',
  it: 'Buongiorno,\nGrazie per la comunicazione di cancellazione della mia prenotazione{refPart}. Potreste indicarmi se sono previsti rimborsi o addebiti?\nCordiali saluti',
  pt: 'Olá,\nAgradeço o aviso de cancelamento da minha reserva{refPart}. Podem esclarecer se há algum reembolso ou encargo?\nCom os melhores cumprimentos',
};

/** Unknown type, but the letter is in the user's own language: no "ask someone who reads the language". */
const UNKNOWN_OWN: { withDate: T; noDate: T } = {
  withDate: {
    en: 'Read what this letter asks you to do by {date}. If anything is unclear, ask the sender.',
    de: 'Lesen Sie, was dieses Schreiben bis {date} von Ihnen verlangt. Wenn etwas unklar ist, fragen Sie den Absender.',
    fr: "Lisez ce que ce courrier vous demande de faire d'ici le {date}. Si quelque chose n'est pas clair, demandez à l'expéditeur.",
    es: 'Lea lo que esta carta le pide hacer antes del {date}. Si algo no está claro, pregunte al remitente.',
    it: 'Leggi cosa ti chiede di fare questa lettera entro il {date}. Se qualcosa non è chiaro, chiedi al mittente.',
    pt: 'Leia o que esta carta lhe pede para fazer até {date}. Se algo não estiver claro, pergunte ao remetente.',
  },
  noDate: {
    en: 'Read what this letter asks you to do and by when. If anything is unclear, ask the sender.',
    de: 'Lesen Sie, was dieses Schreiben von Ihnen verlangt und bis wann. Wenn etwas unklar ist, fragen Sie den Absender.',
    fr: "Lisez ce que ce courrier vous demande de faire et pour quand. Si quelque chose n'est pas clair, demandez à l'expéditeur.",
    es: 'Lea lo que esta carta le pide hacer y para cuándo. Si algo no está claro, pregunte al remitente.',
    it: 'Leggi cosa ti chiede di fare questa lettera ed entro quando. Se qualcosa non è chiaro, chiedi al mittente.',
    pt: 'Leia o que esta carta lhe pede para fazer e até quando. Se algo não estiver claro, pergunte ao remetente.',
  },
};

/** Short reply drafts. {refPart} becomes e.g. " (ref. 12345)" or "". */
const REPLY: Record<DocType, T> = {
  ...V1_REPLY,
  rent_notice: { en: "Thank you for the lease notice{refPart}. Please confirm the proposed changes and the deadline for my response.", de: "Vielen Dank für Ihre Mitteilung zum Mietvertrag{refPart}. Bitte bestätigen Sie die vorgeschlagenen Änderungen und die Antwortfrist.", fr: "Merci pour votre avis concernant le bail{refPart}. Merci de confirmer les modifications proposées et le délai de réponse.", es: "Gracias por el aviso de alquiler{refPart}. Confirme los cambios propuestos y el plazo para responder.", it: "Grazie per l’avviso di locazione{refPart}. Vi chiedo di confermare le modifiche proposte e il termine per rispondere.", pt: "Obrigado pelo aviso de arrendamento{refPart}. Peço que confirme as alterações propostas e o prazo de resposta." },
  parking_fine: {
    en: 'Dear Sir or Madam,\nRegarding the notice{refPart}: I am a visitor and do not fully understand it. Could you please confirm the amount due, the payment deadline and how I can pay from abroad?\nKind regards',
    de: 'Sehr geehrte Damen und Herren,\nbezüglich des Bescheids{refPart}: Ich bin Besucher und verstehe ihn nicht vollständig. Könnten Sie mir bitte den fälligen Betrag, die Zahlungsfrist und die Zahlungsmöglichkeiten aus dem Ausland bestätigen?\nMit freundlichen Grüßen',
    fr: "Madame, Monsieur,\nConcernant l'avis{refPart} : je suis de passage et je ne le comprends pas entièrement. Pourriez-vous me confirmer le montant dû, la date limite de paiement et comment payer depuis l'étranger ?\nCordialement",
    es: 'Estimados señores:\nEn relación con la notificación{refPart}: soy visitante y no la entiendo del todo. ¿Podrían confirmarme el importe, el plazo de pago y cómo puedo pagar desde el extranjero?\nAtentamente',
    it: "Gentili Signori,\nin merito al verbale{refPart}: sono un visitatore e non lo comprendo del tutto. Potreste confermarmi l'importo dovuto, la scadenza di pagamento e come pagare dall'estero?\nCordiali saluti",
    pt: 'Exmos. Senhores,\nRelativamente à notificação{refPart}: sou visitante e não a compreendo totalmente. Poderiam confirmar o valor devido, o prazo de pagamento e como posso pagar a partir do estrangeiro?\nCom os melhores cumprimentos',
  },
  medicine_label: {
    en: 'Hello,\nI have this medicine and cannot fully read the label. Could you please confirm whether it is right for me, how I should take it, and whether it is safe with my other medicines?\nThank you',
    de: 'Guten Tag,\nich habe dieses Arzneimittel und kann das Etikett nicht vollständig lesen. Können Sie mir bitte bestätigen, ob es für mich geeignet ist, wie ich es einnehmen soll und ob es mit meinen anderen Medikamenten verträglich ist?\nVielen Dank',
    fr: "Bonjour,\nJ'ai ce médicament et je ne peux pas lire entièrement l'étiquette. Pourriez-vous me confirmer s'il me convient, comment le prendre et s'il est compatible avec mes autres médicaments ?\nMerci",
    es: 'Hola:\nTengo este medicamento y no puedo leer bien la etiqueta. ¿Podría confirmarme si es adecuado para mí, cómo debo tomarlo y si es seguro con mis otros medicamentos?\nGracias',
    it: "Buongiorno,\nho questo farmaco e non riesco a leggere bene l'etichetta. Potrebbe confermarmi se è adatto a me, come devo assumerlo e se è sicuro con gli altri farmaci che prendo?\nGrazie",
    pt: 'Olá,\nTenho este medicamento e não consigo ler bem o rótulo. Pode confirmar se é adequado para mim, como devo tomá-lo e se é seguro com os meus outros medicamentos?\nObrigado',
  },
  airline_cancellation: {
    en: 'Dear Sir or Madam,\nMy flight{refPart} has been cancelled. I request a full refund to my original payment method (or: rebooking on the next available flight). Please confirm in writing.\nKind regards',
    de: 'Sehr geehrte Damen und Herren,\nmein Flug{refPart} wurde annulliert. Ich beantrage die vollständige Erstattung auf mein ursprüngliches Zahlungsmittel (oder: Umbuchung auf den nächsten verfügbaren Flug). Bitte bestätigen Sie dies schriftlich.\nMit freundlichen Grüßen',
    fr: "Madame, Monsieur,\nMon vol{refPart} a été annulé. Je demande le remboursement intégral sur mon moyen de paiement initial (ou : un réacheminement sur le prochain vol disponible). Merci de me confirmer par écrit.\nCordialement",
    es: 'Estimados señores:\nMi vuelo{refPart} ha sido cancelado. Solicito el reembolso completo en mi método de pago original (o: un cambio al siguiente vuelo disponible). Por favor, confírmenlo por escrito.\nAtentamente',
    it: 'Gentili Signori,\nil mio volo{refPart} è stato cancellato. Chiedo il rimborso completo sul metodo di pagamento originale (oppure: la riprotezione sul primo volo disponibile). Vi prego di confermare per iscritto.\nCordiali saluti',
    pt: 'Exmos. Senhores,\nO meu voo{refPart} foi cancelado. Solicito o reembolso total no meio de pagamento original (ou: a remarcação no próximo voo disponível). Agradeço confirmação por escrito.\nCom os melhores cumprimentos',
  },
  hotel_cancellation: {
    en: 'Dear Sir or Madam,\nI would like to cancel my reservation{refPart} free of charge, within the free cancellation period. Please confirm the cancellation in writing.\nKind regards',
    de: 'Sehr geehrte Damen und Herren,\nich möchte meine Reservierung{refPart} innerhalb der kostenlosen Stornierungsfrist stornieren. Bitte bestätigen Sie die Stornierung schriftlich.\nMit freundlichen Grüßen',
    fr: "Madame, Monsieur,\nJe souhaite annuler sans frais ma réservation{refPart}, dans le délai d'annulation gratuite. Merci de me confirmer l'annulation par écrit.\nCordialement",
    es: 'Estimados señores:\nDeseo cancelar sin coste mi reserva{refPart}, dentro del plazo de cancelación gratuita. Les ruego que me confirmen la cancelación por escrito.\nAtentamente',
    it: 'Gentili Signori,\ndesidero cancellare senza penali la mia prenotazione{refPart}, entro il termine di cancellazione gratuita. Vi prego di confermare la cancellazione per iscritto.\nCordiali saluti',
    pt: 'Exmos. Senhores,\nGostaria de cancelar sem custos a minha reserva{refPart}, dentro do prazo de cancelamento gratuito. Agradeço confirmação do cancelamento por escrito.\nCom os melhores cumprimentos',
  },
  visa_entry: {
    en: 'Dear Sir or Madam,\nRegarding my application{refPart}: I have received your letter. Could you please confirm exactly which documents are still required and how I should send them?\nKind regards',
    de: 'Sehr geehrte Damen und Herren,\nbezüglich meines Antrags{refPart}: Ich habe Ihr Schreiben erhalten. Könnten Sie mir bitte genau bestätigen, welche Unterlagen noch fehlen und wie ich sie einreichen soll?\nMit freundlichen Grüßen',
    fr: 'Madame, Monsieur,\nConcernant ma demande{refPart} : j\'ai bien reçu votre courrier. Pourriez-vous me confirmer précisément les pièces encore requises et comment les transmettre ?\nCordialement',
    es: 'Estimados señores:\nEn relación con mi solicitud{refPart}: he recibido su carta. ¿Podrían confirmarme exactamente qué documentos faltan y cómo debo enviarlos?\nAtentamente',
    it: 'Gentili Signori,\nin merito alla mia domanda{refPart}: ho ricevuto la vostra lettera. Potreste confermarmi esattamente quali documenti mancano e come devo inviarli?\nCordiali saluti',
    pt: 'Exmos. Senhores,\nRelativamente ao meu pedido{refPart}: recebi a vossa carta. Poderiam confirmar exatamente que documentos ainda faltam e como os devo enviar?\nCom os melhores cumprimentos',
  },
  rental_move_in: {
    en: 'Dear Sir or Madam,\nRegarding the rental{refPart}: I have received the move-in sheet. I will return it signed and list any existing damage, with photos, before the deadline. Please confirm receipt.\nKind regards',
    de: 'Sehr geehrte Damen und Herren,\nbezüglich des Mietverhältnisses{refPart}: Ich habe das Übergabeprotokoll erhalten. Ich sende es fristgerecht unterschrieben zurück und liste vorhandene Schäden mit Fotos auf. Bitte bestätigen Sie den Eingang.\nMit freundlichen Grüßen',
    fr: "Madame, Monsieur,\nConcernant la location{refPart} : j'ai bien reçu l'état des lieux. Je le renverrai signé avant la date limite, avec la liste et les photos des défauts existants. Merci de confirmer la réception.\nCordialement",
    es: 'Estimados señores:\nEn relación con el alquiler{refPart}: he recibido la hoja de entrada. La devolveré firmada antes del plazo, indicando los desperfectos existentes con fotos. Por favor, confirmen la recepción.\nAtentamente',
    it: "Gentili Signori,\nin merito alla locazione{refPart}: ho ricevuto il verbale di consegna. Lo restituirò firmato entro il termine, indicando i danni esistenti con foto. Vi prego di confermare la ricezione.\nCordiali saluti",
    pt: 'Exmos. Senhores,\nRelativamente ao arrendamento{refPart}: recebi o auto de entrega. Devolvê-lo-ei assinado dentro do prazo, indicando os danos existentes com fotografias. Agradeço confirmação da receção.\nCom os melhores cumprimentos',
  },
  unknown: {
    en: 'Hello,\nI received this document but cannot fully read it. Could you please tell me what I need to do and by when?\nThank you',
    de: 'Guten Tag,\nich habe dieses Dokument erhalten, kann es aber nicht vollständig lesen. Könnten Sie mir bitte sagen, was ich bis wann tun muss?\nVielen Dank',
    fr: "Bonjour,\nJ'ai reçu ce document mais je ne peux pas le lire entièrement. Pourriez-vous me dire ce que je dois faire et pour quand ?\nMerci",
    es: 'Hola:\nHe recibido este documento pero no puedo leerlo del todo. ¿Podrían decirme qué debo hacer y para cuándo?\nGracias',
    it: 'Buongiorno,\nho ricevuto questo documento ma non riesco a leggerlo del tutto. Potreste dirmi cosa devo fare ed entro quando?\nGrazie',
    pt: 'Olá,\nRecebi este documento mas não consigo lê-lo totalmente. Poderiam dizer-me o que devo fazer e até quando?\nObrigado',
  },
};

const REF_WORD: T = { en: 'ref.', de: 'Az.', fr: 'réf.', es: 'ref.', it: 'rif.', pt: 'ref.' };
const LOCALE: Record<string, string> = { en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', pt: 'pt-PT', tr: 'tr-TR', ar: 'ar-u-nu-latn', pl: 'pl-PL', ru: 'ru-RU', uk: 'uk-UA', fa: 'fa-IR-u-ca-gregory', ro: 'ro-RO', vi: 'vi-VN', zh: 'zh-CN', tl: 'fil-PH', hi: 'hi-IN', ur: 'ur-PK' };

export function formatDate(iso: string, lang: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString((LOCALE[lang] ?? 'en-GB'), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/** Compact date for chips and lists ("19 Oct 2026", "19. Okt. 2026"): always one line on a 320 px phone. */
export function formatDateShort(iso: string, lang: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const mon = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString((LOCALE[lang] ?? 'en-GB'), { month: 'short', timeZone: 'UTC' }).replace(/^de\s+|\s+de$/g, '');
  return lang === 'de' ? `${d}. ${mon} ${y}` : `${d} ${mon} ${y}`;
}
/** The amount as shown on the card: both readings when the decimal point may have been lost ("US$84.50 / US$8,450.00"). */
export function formatAmount(v: { amount: number; currency: string; alt?: number }, lang: string): string {
  return v.alt !== undefined ? `${formatMoney(v.alt, v.currency, lang)} / ${formatMoney(v.amount, v.currency, lang)}` : formatMoney(v.amount, v.currency, lang);
}
export function formatMoney(amount: number, currency: string, lang: string): string {
  if (!currency) return new Intl.NumberFormat(LOCALE[lang] ?? 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  try {
    return new Intl.NumberFormat((LOCALE[lang] ?? 'en-GB'), { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function datedTime(date: string, deadline: { kind?: ActionCard['deadline']['kind']; appointmentTime?: string }): string {
  return deadline.kind === 'appointment' && deadline.appointmentTime ? date + ' · ' + deadline.appointmentTime : date;
}

/** Field-specific actions take precedence over a generic document template. */
export function fieldAction(card: ActionCard, lang: UiLangCode): string | null {
  const t = makeT(lang);
  const d = card.deadline;
  const date = d.value ? datedTime(formatDate(d.value, lang), d) : '';
  if (date && d.kind === 'appointment') return t('action_attend', { date });
  if (card.docType.value === 'rent_notice') {
    return date && card.amount.newRent ? t('action_rent', { date }) : t('action_lease');
  }
  const m = card.amount;
  if (!m.value || (!m.edited && (m.confidence !== 'high' || m.value.alt !== undefined))) return null;
  const amount = formatMoney(m.value.amount, m.value.currency, lang);
  if (m.value.amount === 0 && card.docType.value !== 'medicine_label') return t('sum_zero', { amount });
  if (m.credit && ['unknown', 'utility_bill'].includes(card.docType.value ?? 'unknown')) {
    return t('action_refund', { amount }) + (date ? ' ' + t('deadline') + ' · ' + date : '');
  }
  if (m.fullAmount && date && !m.edited && !d.edited) {
    return t('sum_discount', { amount, date, full: formatMoney(m.fullAmount, m.value.currency, lang) });
  }
  return null;
}

export function nextActionText(type: DocType, lang: Lang, deadline: string | null, amount: { amount: number; currency: string } | null, docLang?: string | null, status: HotelStatus = 'active'): string {
  if (type === 'hotel_cancellation' && status !== 'active') {
    const notice = status === 'property' ? PROPERTY_CANCELLED : CANCELLATION_CONFIRMED;
    return notice[lang] + (deadline ? ' ' + CHECK_REQUEST[lang].replace('{date}', formatDate(deadline, lang)) : '');
  }
  const table = type === 'unknown' && docLang === lang ? UNKNOWN_OWN : NEXT[type];
  const t = table[deadline ? 'withDate' : 'noDate'][lang];
  return (amount ? t : t.replace(/\s?\(\{amount\}\)/g, ''))
    .replace('{date}', deadline ? formatDate(deadline, lang) : '')
    .replace('{amount}', amount ? formatMoney(amount.amount, amount.currency, lang) : THE_AMOUNT[lang])
    .replace(/\s\(\s*\)/g, '');
}

/** Replies for a letter in the user's own language: readable, so no "cannot fully read it". */
const REPLY_OWN: Partial<Record<DocType, T>> = {
  unknown: {
    en: 'Hello,\nThank you for your letter{refPart}, which I have received. Could you please confirm what you need from me and by when?\nThank you',
    de: 'Guten Tag,\nvielen Dank für Ihr Schreiben{refPart}, das ich erhalten habe. Könnten Sie mir bitte bestätigen, was Sie bis wann von mir benötigen?\nVielen Dank',
    fr: "Bonjour,\nJ'ai bien reçu votre courrier{refPart}, merci. Pourriez-vous me confirmer ce que vous attendez de moi et pour quand ?\nMerci",
    es: 'Hola:\nHe recibido su carta{refPart}, gracias. ¿Podrían confirmarme qué necesitan de mí y para cuándo?\nGracias',
    it: 'Buongiorno,\nho ricevuto la vostra lettera{refPart}, grazie. Potreste confermarmi cosa vi serve da parte mia ed entro quando?\nGrazie',
    pt: 'Olá,\nRecebi a vossa carta{refPart}, obrigado. Poderiam confirmar-me o que precisam de mim e até quando?\nObrigado',
  },
  medicine_label: {
    en: 'Hello,\nI have this medicine. Could you please confirm whether it is right for me, how I should take it, and whether it is safe with my other medicines?\nThank you',
    de: 'Guten Tag,\nich habe dieses Arzneimittel. Können Sie mir bitte bestätigen, ob es für mich geeignet ist, wie ich es einnehmen soll und ob es mit meinen anderen Medikamenten verträglich ist?\nVielen Dank',
    fr: "Bonjour,\nJ'ai ce médicament. Pourriez-vous me confirmer s'il me convient, comment le prendre et s'il est compatible avec mes autres médicaments ?\nMerci",
    es: 'Hola:\nTengo este medicamento. ¿Podría confirmarme si es adecuado para mí, cómo debo tomarlo y si es seguro con mis otros medicamentos?\nGracias',
    it: "Buongiorno,\nho questo farmaco. Potrebbe confermarmi se è adatto a me, come devo assumerlo e se è sicuro con gli altri farmaci che prendo?\nGrazie",
    pt: 'Olá,\nTenho este medicamento. Pode confirmar se é adequado para mim, como devo tomá-lo e se é seguro com os meus outros medicamentos?\nObrigado',
  },
};

/** ownLanguage: the letter is in the user's app language (no "cannot fully read it"). */
export function replyText(type: DocType, lang: Lang, ref: string | null, ownLanguage = false, status: HotelStatus = 'active'): string {
  if (type === 'hotel_cancellation' && status !== 'active') return HOTEL_CANCELLED_REPLY[lang].replace('{refPart}', ref ? ` (${REF_WORD[lang]} ${ref})` : '');
  return ((ownLanguage && REPLY_OWN[type]) || REPLY[type])[lang].replace('{refPart}', ref ? ` (${REF_WORD[lang]} ${ref})` : '');
}

/** Appended when the document only gives a relative deadline whose start date is not printed. */
const START_DATE: Record<DeadlineCalc['anchor'], T> = {
  arrival: { en: 'arrival date', de: 'Anreisedatum', fr: 'la date d’arrivée', es: 'la fecha de llegada', it: 'la data di arrivo', pt: 'a data de chegada' },
  departure: { en: 'departure date', de: 'Abreisedatum', fr: 'la date de départ', es: 'la fecha de salida', it: 'la data di partenza', pt: 'a data de partida' },
  appointment: { en: 'appointment date', de: 'Termin', fr: 'la date du rendez-vous', es: 'la fecha de la cita', it: 'la data dell’appuntamento', pt: 'a data da marcação' },
  'move-in': { en: 'move-in date', de: 'Einzugsdatum', fr: 'la date d’emménagement', es: 'la fecha de mudanza', it: 'la data del trasloco', pt: 'a data da mudança' },
  issue: { en: 'issue date', de: 'Ausstellungsdatum', fr: 'la date d’émission', es: 'la fecha de emisión', it: 'la data di emissione', pt: 'a data de emissão' },
  receipt: { en: 'date you received it', de: 'Empfangsdatum', fr: 'la date de réception', es: 'la fecha de recepción', it: 'la data di ricezione', pt: 'a data de receção' },
  unspecified: { en: 'start date', de: 'Startdatum', fr: 'la date de début', es: 'la fecha de inicio', it: 'la data di inizio', pt: 'a data de início' },
};

export function missingStart(calc: DeadlineCalc, lang: Lang): string {
  const date = START_DATE[calc.anchor][lang];
  const rule = calc.ruleSnippet;
  return {
    en: `“${rule}” Check the ${date} to calculate the deadline.`,
    de: `„${rule}“ Für die Berechnung der Frist benötigen Sie diese Angabe (${date}).`,
    fr: `« ${rule} » Vérifiez ${date} pour calculer le délai.`,
    es: `«${rule}» Compruebe ${date} para calcular el plazo.`,
    it: `«${rule}» Verifica ${date} per calcolare la scadenza.`,
    pt: `«${rule}» Confirme ${date} para calcular o prazo.`,
  }[lang];
}

/** Document type name in any UI language (six card languages, else the UI-only table, else English). */
export function typeLabelUi(type: DocType, ul: string): string {
  const six = DOC_TYPE_LABEL[type] as Record<string, string>;
  return six[ul] ?? V1_TYPE_EXTRA[type]?.[ul] ?? six.en;
}
