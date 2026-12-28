// Localized UI copy for v1.1 features (Paperwork Dashboard, Statuses, Renewal Tracker, Guided Reply Goals, Privacy Lock).
// Full translations in the 6 rule languages (en, de, fr, es, it, pt); UI-only languages fall back cleanly to English via cardLang().
import type { CardStatus, Lang } from './types';
import { cardLang } from './types';
import type { RenewalCategory } from './renewals';
import { platformV11Copy } from './android-copy';

export const STATUS_LABELS: Record<CardStatus, Record<Lang, string>> = {
  action_required: { en: 'Action required', de: 'Handeln nötig', fr: 'Action requise', es: 'Requiere acción', it: 'Azione richiesta', pt: 'Ação necessária' },
  paid: { en: 'Paid', de: 'Bezahlt', fr: 'Payé', es: 'Pagado', it: 'Pagato', pt: 'Pago' },
  replied: { en: 'Replied', de: 'Beantwortet', fr: 'Répondu', es: 'Respondido', it: 'Risposto', pt: 'Respondido' },
  waiting: { en: 'Waiting', de: 'Wartend', fr: 'En attente', es: 'En espera', it: 'In attesa', pt: 'A aguardar' },
  disputed: { en: 'Disputed', de: 'Strittig', fr: 'Contesté', es: 'Impugnado', it: 'Contestato', pt: 'Contestado' },
  resolved: { en: 'Resolved', de: 'Erledigt', fr: 'Résolu', es: 'Resuelto', it: 'Risolto', pt: 'Resolvido' },
};

export const RENEWAL_CATEGORY_LABELS: Record<RenewalCategory, Record<Lang, string>> = {
  passport: { en: 'Passport', de: 'Reisepass', fr: 'Passeport', es: 'Pasaporte', it: 'Passaporto', pt: 'Passaporte' },
  visa: { en: 'Visa', de: 'Visum', fr: 'Visa', es: 'Visado', it: 'Visto', pt: 'Visto' },
  residence_permit: { en: 'Residence permit', de: 'Aufenthaltstitel', fr: 'Titre de séjour', es: 'Permiso de residencia', it: 'Permesso di soggiorno', pt: 'Autorização de residência' },
  work_permit: { en: 'Work permit', de: 'Arbeitserlaubnis', fr: 'Permis de travail', es: 'Permiso de trabajo', it: 'Permesso di lavoro', pt: 'Autorização de trabalho' },
  drivers_license: { en: "Driver's license", de: 'Führerschein', fr: 'Permis de conduire', es: 'Permiso de conducir', it: 'Patente di guida', pt: 'Carta de condução' },
  insurance: { en: 'Insurance', de: 'Versicherung', fr: 'Assurance', es: 'Seguro', it: 'Assicurazione', pt: 'Seguro' },
  lease: { en: 'Lease / rental', de: 'Mietvertrag', fr: 'Bail / location', es: 'Contrato de alquiler', it: 'Contratto di affitto', pt: 'Contrato de arrendamento' },
  contract: { en: 'Contract', de: 'Vertrag', fr: 'Contrat', es: 'Contrato', it: 'Contratto', pt: 'Contrato' },
};

const COPY = {
  clear_all: { en: 'Delete all cards, photos, renewals and reminders', de: 'Alle Karten, Fotos, Fristen und Erinnerungen löschen', fr: 'Supprimer toutes les fiches, photos, échéances et rappels', es: 'Eliminar todas las tarjetas, fotos, renovaciones y alertas', it: 'Elimina tutte le schede, foto, scadenze e promemoria', pt: 'Eliminar todos os cartões, fotos, renovações e lembretes' },
  web_reminder: { en: 'No reminder set. Browser notifications are unavailable.', de: 'Keine Erinnerung gestellt. Browser-Mitteilungen sind nicht verfügbar.', fr: 'Aucun rappel créé. Notifications indisponibles dans le navigateur.', es: 'No se creó el aviso. Las notificaciones del navegador no están disponibles.', it: 'Nessun promemoria impostato. Notifiche non disponibili nel browser.', pt: 'Nenhum lembrete criado. Notificações indisponíveis no navegador.' },
  // Remind me feedback (build 168): always shown right under the Remind me button.
  rem_set_for: { en: '{n} reminder(s) set. Next reminder: {when}.', de: '{n} Erinnerung(en) eingestellt. Nächste Erinnerung: {when}.', fr: '{n} rappel(s) programmé(s). Prochain rappel : {when}.', es: '{n} recordatorio(s) programado(s). Próximo recordatorio: {when}.', it: '{n} promemoria impostati. Prossimo promemoria: {when}.', pt: '{n} lembrete(s) definido(s). Próximo lembrete: {when}.' },
  rem_denied: { en: 'Notifications are off for LetterScan — turn them on in iPhone Settings.', de: 'Mitteilungen für LetterScan sind aus – schalten Sie sie in den iPhone-Einstellungen ein.', fr: 'Les notifications sont désactivées pour LetterScan — activez-les dans les Réglages de l’iPhone.', es: 'Las notificaciones de LetterScan están desactivadas: actívalas en los Ajustes del iPhone.', it: 'Le notifiche per LetterScan sono disattivate: attivale nelle Impostazioni di iPhone.', pt: 'As notificações do LetterScan estão desativadas — ative-as nas Definições do iPhone.' },
  rem_past: { en: 'No reminder set: this deadline has already passed.', de: 'Keine Erinnerung gestellt: Diese Frist ist bereits vorbei.', fr: 'Aucun rappel : cette date limite est déjà passée.', es: 'Sin recordatorio: este plazo ya ha pasado.', it: 'Nessun promemoria: questa scadenza è già passata.', pt: 'Nenhum lembrete: este prazo já passou.' },
  rem_failed: { en: 'Could not set the reminder. Please try again.', de: 'Die Erinnerung konnte nicht eingestellt werden. Bitte versuchen Sie es erneut.', fr: 'Impossible de programmer le rappel. Veuillez réessayer.', es: 'No se pudo crear el recordatorio. Inténtalo de nuevo.', it: 'Impossibile impostare il promemoria. Riprova.', pt: 'Não foi possível definir o lembrete. Tente novamente.' },
  title_required: { en: 'Enter a title.', de: 'Bitte einen Titel eingeben.', fr: 'Saisissez un titre.', es: 'Escribe un título.', it: 'Inserisci un titolo.', pt: 'Introduza um título.' },
  hard_to_read: { en: 'Hard to read — try another photo.', de: 'Schwer lesbar – versuchen Sie ein anderes Foto.', fr: 'Difficile à lire — essayez une autre photo.', es: 'Difícil de leer: prueba con otra foto.', it: 'Difficile da leggere: prova con un’altra foto.', pt: 'Difícil de ler — tente outra foto.' },
  lock_wait: { en: 'Try again in {n}s', de: 'Erneut versuchen in {n} s', fr: 'Réessayez dans {n} s', es: 'Inténtalo de nuevo en {n} s', it: 'Riprova tra {n} s', pt: 'Tente novamente em {n} s' },
  lock_setup_short: { en: 'Your new passcode must be {n} digits.', de: 'Ihr neuer Code muss {n} Ziffern haben.', fr: 'Votre nouveau code doit comporter {n} chiffres.', es: 'Tu nuevo código debe tener {n} dígitos.', it: 'Il nuovo codice deve avere {n} cifre.', pt: 'O seu novo código deve ter {n} dígitos.' },
  lock_save_passcode: { en: 'Save passcode', de: 'Code speichern', fr: 'Enregistrer le code', es: 'Guardar código', it: 'Salva codice', pt: 'Guardar código' },
  invalid_dates: { en: 'Act-by must be on or before expiry.', de: 'Die Handlungsfrist darf nicht nach dem Ablaufdatum liegen.', fr: 'La date d’action doit précéder ou égaler la date d’expiration.', es: 'La fecha de actuación no puede ser posterior al vencimiento.', it: 'La data di intervento non può superare la scadenza.', pt: 'A data de ação não pode ser posterior ao vencimento.' },
  reset_pin: { en: 'Forgot PIN? Erase local data', de: 'PIN vergessen? Lokale Daten löschen', fr: 'Code oublié ? Effacer les données locales', es: '¿Olvidaste el PIN? Borrar datos locales', it: 'PIN dimenticato? Elimina dati locali', pt: 'Esqueceu o PIN? Apagar dados locais' },
  reset_confirm: { en: 'Permanently erase all cards, photos, drafts, renewals, reminders and settings on this device and remove the PIN? This cannot be undone.', de: 'Alle Karten, Fotos, Entwürfe, Fristen, Erinnerungen und Einstellungen auf diesem Gerät unwiderruflich löschen und die PIN entfernen?', fr: 'Effacer définitivement toutes les fiches, photos, brouillons, échéances, rappels et préférences de cet appareil et supprimer le code ?', es: '¿Eliminar para siempre todas las tarjetas, fotos, borradores, renovaciones, alertas y ajustes de este dispositivo y quitar el PIN?', it: 'Eliminare definitivamente tutte le schede, foto, bozze, scadenze, promemoria e impostazioni dal dispositivo e rimuovere il PIN?', pt: 'Eliminar definitivamente todos os cartões, fotos, rascunhos, renovações, lembretes e definições neste dispositivo e remover o PIN?' },
  view_letters: { en: 'Letters', de: 'Briefe', fr: 'Courriers', es: 'Cartas', it: 'Lettere', pt: 'Cartas' },
  view_renewals: { en: 'Renewals', de: 'Fristen & Pässe', fr: 'Renouvellements', es: 'Renovaciones', it: 'Rinnovi', pt: 'Renovações' },
  dash_all: { en: 'All', de: 'Alle', fr: 'Tous', es: 'Todo', it: 'Tutti', pt: 'Todos' },
  dash_needs_action: { en: 'Needs action', de: 'Handeln', fr: 'À traiter', es: 'Pendiente', it: 'Da fare', pt: 'Por tratar' },
  dash_waiting: { en: 'Waiting', de: 'Wartend', fr: 'En attente', es: 'En espera', it: 'In attesa', pt: 'Em espera' },
  dash_done: { en: 'Done', de: 'Erledigt', fr: 'Terminé', es: 'Hecho', it: 'Fatto', pt: 'Concluído' },
  dash_overdue_badge: { en: '{n} overdue', de: '{n} überfällig', fr: '{n} en retard', es: '{n} vencido(s)', it: '{n} scaduti', pt: '{n} em atraso' },
  search_placeholder: { en: 'Search title, sender, ref or text…', de: 'Titel, Absender, Ref. oder Text suchen…', fr: 'Rechercher titre, expéditeur, réf.…', es: 'Buscar título, remitente, ref.…', it: 'Cerca titolo, mittente, rif.…', pt: 'Pesquisar título, remetente, ref.…' },
  no_matches: { en: 'No saved items match this filter.', de: 'Keine Einträge für diesen Filter.', fr: 'Aucun élément ne correspond à ce filtre.', es: 'Ningún elemento coincide con este filtro.', it: 'Nessun elemento corrisponde al filtro.', pt: 'Nenhum item corresponde a este filtro.' },
  add_manual: { en: 'Add manually', de: 'Manuell hinzufügen', fr: 'Ajouter manuellement', es: 'Añadir manualmente', it: 'Aggiungi manualmente', pt: 'Adicionar manualmente' },
  manual_title: { en: 'Title (e.g. Electricity bill)', de: 'Titel (z. B. Stromrechnung)', fr: 'Titre (ex. Facture électricité)', es: 'Título (p. ej. Factura de luz)', it: 'Titolo (es. Bolletta luce)', pt: 'Título (ex. Fatura de luz)' },
  manual_sender: { en: 'Sender / provider (optional)', de: 'Absender / Anbieter (optional)', fr: 'Expéditeur / organisme (facultatif)', es: 'Remitente / proveedor (opcional)', it: 'Mittente / fornitore (opzionale)', pt: 'Remetente / entidade (opcional)' },
  manual_notes: { en: 'Notes / next step (optional)', de: 'Notizen / nächster Schritt (optional)', fr: 'Notes / prochaine étape (facultatif)', es: 'Notas / próximo paso (opcional)', it: 'Note / prossimo passo (opzionale)', pt: 'Notas / próximo passo (opcional)' },
  manual_save: { en: 'Save item', de: 'Eintrag speichern', fr: 'Enregistrer', es: 'Guardar', it: 'Salva', pt: 'Guardar' },
  status_label: { en: 'Status', de: 'Status', fr: 'Statut', es: 'Estado', it: 'Stato', pt: 'Estado' },
  done_section: { en: 'Paid & resolved', de: 'Bezahlt & erledigt', fr: 'Payés & résolus', es: 'Pagados y resueltos', it: 'Pagati e risolti', pt: 'Pagos e resolvidos' },
  reply_goal_label: { en: 'Reply goal', de: 'Ziel der Antwort', fr: 'Objectif de la réponse', es: 'Objetivo de la respuesta', it: 'Obiettivo della risposta', pt: 'Objetivo da resposta' },
  mark_replied: { en: 'Mark as replied', de: 'Als beantwortet markieren', fr: 'Marquer comme répondu', es: 'Marcar como respondido', it: 'Segna come risposto', pt: 'Marcar como respondido' },
  replied_on: { en: 'Replied on {date}', de: 'Beantwortet am {date}', fr: 'Répondu le {date}', es: 'Respondido el {date}', it: 'Risposto il {date}', pt: 'Respondido em {date}' },
  followup_prompt: { en: 'Set a follow-up reminder if no reply?', de: 'Nachfass-Erinnerung ohne Antwort?', fr: 'Rappel de relance sans réponse ?', es: '¿Recordatorio si no responden?', it: 'Promemoria se non rispondono?', pt: 'Lembrete se não responderem?' },
  followup_7: { en: 'In 7 days', de: 'In 7 Tagen', fr: 'Dans 7 jours', es: 'En 7 días', it: 'Tra 7 giorni', pt: 'Em 7 dias' },
  followup_14: { en: 'In 14 days', de: 'In 14 Tagen', fr: 'Dans 14 jours', es: 'En 14 días', it: 'Tra 14 giorni', pt: 'Em 14 dias' },
  followup_none: { en: 'No reminder', de: 'Keine Erinnerung', fr: 'Pas de rappel', es: 'Sin recordatorio', it: 'Nessun promemoria', pt: 'Sem lembrete' },
  followup_set: { en: 'Follow-up date: {date}', de: 'Nachfassen am {date}', fr: 'Relance prévue le {date}', es: 'Seguimiento el {date}', it: 'Controllo previsto il {date}', pt: 'Acompanhamento em {date}' },
  // Renewals
  renewals_title: { en: 'Renewals & expiries', de: 'Fristen & Abläufe', fr: 'Renouvellements & expirations', es: 'Renovaciones y vencimientos', it: 'Rinnovi e scadenze', pt: 'Renovações e validades' },
  renewals_sub: { en: 'Track passports, visas, permits, insurance, leases and contracts with early Act-by alerts.', de: 'Behalten Sie Pässe, Visa, Genehmigungen, Versicherungen und Verträge rechtzeitig im Blick.', fr: 'Suivez passeports, visas, titres, assurances, baux et contrats avec alertes anticipées.', es: 'Controla pasaportes, visados, permisos, seguros, alquileres y contratos con avisos anticipados.', it: 'Tieni traccia di passaporti, visti, permessi, assicurazioni, affitti e contratti con avvisi anticipati.', pt: 'Acompanhe passaportes, vistos, autorizações, seguros, arrendamentos e contratos com alertas antecipados.' },
  add_renewal: { en: 'Add renewal', de: 'Eintrag hinzufügen', fr: 'Ajouter un suivi', es: 'Añadir renovación', it: 'Aggiungi rinnovo', pt: 'Adicionar renovação' },
  renewal_empty: { en: 'No renewals tracked yet. Add a passport, visa, permit or lease.', de: 'Noch keine Einträge. Fügen Sie Pass, Visum, Genehmigung oder Vertrag hinzu.', fr: 'Aucun suivi enregistré. Ajoutez un passeport, visa, titre ou bail.', es: 'Aún no hay renovaciones. Añade un pasaporte, visado, permiso o contrato.', it: 'Nessun rinnovo salvato. Aggiungi passaporto, visto, permesso o contratto.', pt: 'Ainda sem renovações. Adicione um passaporte, visto, autorização ou contrato.' },
  renewal_title: { en: 'Name (e.g. Residence permit)', de: 'Bezeichnung (z. B. Aufenthaltstitel)', fr: 'Nom (ex. Titre de séjour)', es: 'Nombre (p. ej. Permiso de residencia)', it: 'Nome (es. Permesso di soggiorno)', pt: 'Nome (ex. Autorização de residência)' },
  renewal_issuer: { en: 'Country / issuer (optional)', de: 'Land / Behörde (optional)', fr: 'Pays / organisme (facultatif)', es: 'País / emisor (opcional)', it: 'Paese / ente (opzionale)', pt: 'País / entidade (opcional)' },
  renewal_docno: { en: 'Document / policy # (optional)', de: 'Dokument- / Vertragsnr. (optional)', fr: 'N° de document / contrat (facultatif)', es: 'N.º de documento / póliza (opcional)', it: 'N. documento / polizza (opzionale)', pt: 'N.º de documento / apólice (opcional)' },
  renewal_expiry: { en: 'Expiry date', de: 'Ablaufdatum', fr: "Date d'expiration", es: 'Fecha de vencimiento', it: 'Data di scadenza', pt: 'Data de validade' },
  renewal_actby: { en: 'Act-by date (start renewing)', de: 'Handeln bis (Verlängerung starten)', fr: 'Agir avant le (lancer les démarches)', es: 'Actuar antes del (iniciar trámite)', it: 'Agire entro il (avviare rinnovo)', pt: 'Agir até (iniciar renovação)' },
  renewal_reminders: { en: 'Reminder days before Act-by', de: 'Erinnerung Tage vor Handeln-bis', fr: 'Rappels (jours avant la date)', es: 'Recordatorios (días antes)', it: 'Promemoria (giorni prima)', pt: 'Lembretes (dias antes)' },
  renewal_urgent: { en: 'Act soon / overdue', de: 'Bald handeln / überfällig', fr: 'À traiter bientôt / en retard', es: 'Actuar pronto / vencido', it: 'Agire presto / scaduto', pt: 'Agir em breve / em atraso' },
  renewal_upcoming: { en: 'Upcoming', de: 'Anstehend', fr: 'À venir', es: 'Próximos', it: 'In arrivo', pt: 'Próximos' },
  renewal_done: { en: 'Renewed', de: 'Verlängert', fr: 'Renouvelés', es: 'Renovados', it: 'Rinnovati', pt: 'Renovados' },
  mark_renewed: { en: 'Mark renewed', de: 'Als verlängert', fr: 'Marquer renouvelé', es: 'Marcar renovado', it: 'Segna rinnovato', pt: 'Marcar renovado' },
  edit_btn: { en: 'Edit', de: 'Bearbeiten', fr: 'Modifier', es: 'Editar', it: 'Modifica', pt: 'Editar' },
  reopen_renewal: { en: 'Reopen', de: 'Wieder öffnen', fr: 'Rouvrir', es: 'Reabrir', it: 'Riapri', pt: 'Reabrir' },
  export_ics: { en: 'Calendar (.ics)', de: 'Kalender (.ics)', fr: 'Calendrier (.ics)', es: 'Calendario (.ics)', it: 'Calendario (.ics)', pt: 'Calendário (.ics)' },
  renewal_pro_hint: { en: 'Free includes 1 renewal (30/14/7-day alerts). Pro unlocks unlimited renewals and 180/90/60-day alerts.', de: 'Gratis enthält 1 Eintrag (30/14/7 Tage). Pro schaltet unbegrenzte Einträge und 180/90/60-Tage-Erinnerungen frei.', fr: 'Gratuit : 1 suivi (rappels 30/14/7 j). Pro débloque un nombre illimité et les rappels 180/90/60 j.', es: 'Gratis incluye 1 seguimiento (30/14/7 días). Pro desbloquea ilimitados y avisos a 180/90/60 días.', it: 'Gratis include 1 rinnovo (30/14/7 gg). Pro sblocca rinnovi illimitati e avvisi a 180/90/60 giorni.', pt: 'Grátis inclui 1 renovação (30/14/7 dias). Pro desbloqueia ilimitadas e alertas de 180/90/60 dias.' },
  // Privacy Lock
  lock_title: { en: 'Privacy lock', de: 'Privatsphäre-Sperre', fr: 'Verrouillage privé', es: 'Bloqueo de privacidad', it: 'Blocco privacy', pt: 'Bloqueio de privacidade' },
  lock_sub: { en: 'Protect saved letters, passports and permits with a local passcode on this device.', de: 'Schützen Sie gespeicherte Briefe, Pässe und Dokumente mit einem lokalen Code auf diesem Gerät.', fr: 'Protégez vos courriers, passeports et titres enregistrés par un code local sur cet appareil.', es: 'Protege tus cartas, pasaportes y permisos guardados con un código local en este dispositivo.', it: 'Proteggi lettere, passaporti e permessi salvati con un codice locale su questo dispositivo.', pt: 'Proteja cartas, passaportes e autorizações guardados com um código local neste dispositivo.' },
  lock_enable: { en: 'Turn on passcode lock', de: 'Code-Sperre aktivieren', fr: 'Activer le verrouillage par code', es: 'Activar bloqueo por código', it: 'Attiva blocco con codice', pt: 'Ativar bloqueio por código' },
  lock_disable: { en: 'Turn off lock', de: 'Sperre ausschalten', fr: 'Désactiver le verrouillage', es: 'Desactivar bloqueo', it: 'Disattiva blocco', pt: 'Desativar bloqueio' },
  lock_now: { en: 'Lock now', de: 'Jetzt sperren', fr: 'Verrouiller maintenant', es: 'Bloquear ahora', it: 'Blocca ora', pt: 'Bloquear agora' },
  lock_digits_4: { en: '4 digits', de: '4 Ziffern', fr: '4 chiffres', es: '4 dígitos', it: '4 cifre', pt: '4 dígitos' },
  lock_digits_6: { en: '6 digits', de: '6 Ziffern', fr: '6 chiffres', es: '6 dígitos', it: '6 cifre', pt: '6 dígitos' },
  lock_enter_new: { en: 'New passcode', de: 'Neuer Code', fr: 'Nouveau code', es: 'Nuevo código', it: 'Nuovo codice', pt: 'Novo código' },
  lock_confirm_new: { en: 'Confirm passcode', de: 'Code bestätigen', fr: 'Confirmer le code', es: 'Confirmar código', it: 'Conferma codice', pt: 'Confirmar código' },
  lock_enter_current: { en: 'Enter current passcode to turn off', de: 'Aktuellen Code zum Ausschalten eingeben', fr: 'Entrez le code actuel pour désactiver', es: 'Introduce el código actual para desactivar', it: 'Inserisci il codice attuale per disattivare', pt: 'Introduza o código atual para desativar' },
  lock_mismatch: { en: 'Passcodes do not match.', de: 'Die Codes stimmen nicht überein.', fr: 'Les codes ne correspondent pas.', es: 'Los códigos no coinciden.', it: 'I codici non corrispondono.', pt: 'Os códigos não coincidem.' },
  lock_wrong: { en: 'Incorrect passcode. Try again.', de: 'Falscher Code. Bitte erneut versuchen.', fr: 'Code incorrect. Réessayez.', es: 'Código incorrecto. Inténtalo de nuevo.', it: 'Codice errato. Riprova.', pt: 'Código incorreto. Tente novamente.' },
  lock_biometrics: { en: 'Allow Face ID / Touch ID when available on iOS', de: 'Face ID / Touch ID auf iOS erlauben, wenn verfügbar', fr: 'Autoriser Face ID / Touch ID sur iOS si disponible', es: 'Permitir Face ID / Touch ID en iOS cuando esté disponible', it: 'Consenti Face ID / Touch ID su iOS se disponibile', pt: 'Permitir Face ID / Touch ID no iOS quando disponível' },
  lock_bg: { en: 'Re-lock when returning from background', de: 'Bei Rückkehr aus dem Hintergrund sperren', fr: 'Reverrouiller au retour en arrière-plan', es: 'Volver a bloquear al regresar del fondo', it: 'Riblocca al ritorno dallo sfondo', pt: 'Bloquear novamente ao regressar' },
  lock_screen_title: { en: 'LetterScan is locked', de: 'LetterScan ist gesperrt', fr: 'LetterScan est verrouillé', es: 'LetterScan está bloqueado', it: 'LetterScan è bloccato', pt: 'O LetterScan está bloqueado' },
  lock_screen_sub: { en: 'Enter your {n}-digit passcode to view your saved paperwork.', de: 'Geben Sie Ihren {n}-stelligen Code ein, um Ihre Dokumente zu öffnen.', fr: 'Entrez votre code à {n} chiffres pour accéder à vos documents.', es: 'Introduce tu código de {n} dígitos para ver tus documentos.', it: 'Inserisci il codice a {n} cifre per aprire i tuoi documenti.', pt: 'Introduza o seu código de {n} dígitos para ver os documentos.' },
  lock_unlock: { en: 'Unlock', de: 'Entsperren', fr: 'Déverrouiller', es: 'Desbloquear', it: 'Sblocca', pt: 'Desbloquear' },
  lock_use_faceid: { en: 'Unlock with Face ID', de: 'Mit Face ID entsperren', fr: 'Déverrouiller avec Face ID', es: 'Desbloquear con Face ID', it: 'Sblocca con Face ID', pt: 'Desbloquear com Face ID' },
} as const;

export type V11Key = keyof typeof COPY;

export function tv11(uiLang: string, key: V11Key, vars?: Record<string, string | number>): string {
  const L = cardLang(uiLang);
  let s: string = platformV11Copy(key, COPY[key][L] ?? COPY[key].en, L); // Android: phone Settings instead of iPhone Settings
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export const statusLabel = (st: CardStatus, uiLang: string): string => (STATUS_LABELS[st] ?? STATUS_LABELS.action_required)[cardLang(uiLang)];
export const renewalCategoryLabel = (cat: RenewalCategory, uiLang: string): string => (RENEWAL_CATEGORY_LABELS[cat] ?? RENEWAL_CATEGORY_LABELS.contract)[cardLang(uiLang)];
