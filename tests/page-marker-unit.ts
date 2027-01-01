import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { missingPages, pageMarker } from '../src/lib/pagemarker';
import { extractRules } from '../src/lib/extract';
import { addPage } from '../src/lib/pages';
import { UiLang, tr } from '../src/lib/i18n';
import { UI_LANGS } from '../src/lib/types';
import CardView from '../src/components/CardView';

// German Tesseract output for set 2, letter 1.
const page1 = `Nordring Inkasso GmbH
Ref. LS-DE-7101 + 1/2
Letzte Mahnung - offene Rechnung
Frau Emma Beispiel, Hafenweg 8, Kiel
Wir handeln im Auftrag der Förde Möbel GmbH.
Ihre Rechnung für die Lieferung eines Schranks ist noch offen.
Bitte prüfen Sie die Forderung und teilen Sie uns Einwände
schriftlich mit.
Die Zahlungsdaten finden Sie auf der Rückseite.
SAMPLE - LetterScan test document - not a real letter
`;
const page2 = `Nordring Inkasso GmbH
Ref. LS-DE-7101 + 2/2
Forderungsaufstellung - Möbelkauf
Hauptforderung 450,00 EUR
Mahnkosten 32,63 EUR
Gesamtforderung: 482,63 EUR
Bitte überweisen Sie den Gesamtbetrag bis zum 17.03.2028.
IBAN: DE89 3704 0044 0532 0130 00
Ref. LS-DE-7101 + 2/2
SAMPLE - LetterScan test document - not a real letter
`;

const footer = 'Ref. LS-DE-7101 · 1 / 2';
const first = { page: 1, total: 2 };
assert.deepEqual(pageMarker(page1), first);
assert.deepEqual(pageMarker(page2), { page: 2, total: 2 });
for (const separator of '+*•●~=·|–—-') {
  assert.deepEqual(pageMarker(`Ref. LS-DE-7101${separator}1/2`), first);
  assert.deepEqual(pageMarker(`Page ${separator} 1/2`), first);
}
for (const text of [
  'S. 1/2', 'P. 1/2', 'Blatt 1 von 2', 'Hoja 1 de 2', 'Folio 1/2', 'Feuille 1/2',
  'Page : 1/2', 'Reference: A 123 : 1/2', 'Reference: A 123 + 1/2', 'Ihr Aktenzeichen 12 AB 45 • 1/2', 'Az. 34/56 – 1/2',
  'Réf. A 123 ~ 1/2', 'Expediente 12/34 = 1/2', 'Rif. ABC 89 * 1/2',
  'A\nB\nOur Ref. A 123 + 1/2\nC\nD\nE\nF', 'A\nB\nC\nD\nOur Ref. A 123 + 1/2\nE\nF',
  'Seite 1 von 2', 'Seite 1/2', 'Seite   l von  2', 'Page 1/2', 'page 1 of 2',
  'página 1 de 2', 'Página 1 / 2', 'pagina 1 di 2', 'page 1 sur 2', 'pagina 1 van 2',
  'Sayfa 1 / 2', 'Strona 1 z 2', 'Pagina 1 din 2', 'Pág. | 1/2', 'Page – 1 / 2',
  'Intro\nBody\nSeite\n1/2\nMore\nEnd', '1/2\nLetter\nBody', 'Letter\nBody\n- 1/2 -', footer,
]) assert.deepEqual(pageMarker(text), first, text);
for (const text of [
  'Invoice 1234 1/2', 'Invoice 1234 + 1/2', 'Ref. A 123 1/2', 'Ref. X + 01/02/2027',
  'Ref. X + 1/2 kg', 'Ref. X + 111/12', 'Ref. X + 1/234', 'Ref. X + 1/2 EUR',
  'A\nB\nC\nOur Ref. A 123 + 1/2\nD\nE\nF', 'Ref. ' + 'long text '.repeat(12) + '+ 1/2',
  'Single page letter', '- 1 -', '01/02/2027', '1/2/27', 'Page 1/2/27', 'Page 01 / 02 / 2027',
  '1/2 kg', 'Page 1/2 kg', '€ 1/2', 'Amount 1/2 EUR', 'Apt. 1/2', 'Apartment 1/2',
  '1231/2', '1/234', 'Page 111/12', 'Page 0/2', 'Page 1/1', 'Page 3/2', 'Page 1/21',
  'Intro\nBody\n1/2\nMore\nEnd', 'Ref. LS-DE-7101 · 1/2 kg',
]) assert.equal(pageMarker(text), null, text);
assert.deepEqual(pageMarker('Page 1 of 20\nPage 12 of 20'), { page: 12, total: 20 });
const missing = (...texts: string[]) => missingPages(texts.map(text => ({ text })));
for (const text of ['2/2', 'Seite 2 von 2', 'No marker']) assert.equal(missing(text), null);
assert.deepEqual(missing(page1), { page: 2, total: 2 });
assert.equal(missing(page1, page2), null);
assert.deepEqual(missing(footer), { page: 2, total: 2 });
assert.equal(missing(footer, 'Page 2/2'), null);
assert.equal(missing(footer, 'No marker'), null);
assert.equal(missing('Page 1/3', 'Page 3/3'), null);
assert.deepEqual(missing('Page 1/4', 'Page 3/4'), { page: 2, total: 4 });
assert.deepEqual(missing('Page 1/4', 'Page 2/2'), { page: 3, total: 4 });
assert.deepEqual(missing('No marker', 'Page 2/3'), { page: 3, total: 3 });

const scan = (text: string) => extractRules(text, { userLanguage: 'en' });
const render = (card: ReturnType<typeof scan>, lang: typeof UI_LANGS[number] = 'en') =>
  renderToStaticMarkup(createElement(UiLang.Provider, { value: lang }, createElement(CardView, {
    current: { card, thumbnail: '', saved: false }, onChange() {}, onAddPage() {}, async onSave() {}, async onSteps() {}, onNew() {},
  })));
const card = scan(page1);
const original = card.nextAction.text;
const html = render(card);
assert.match(html, /role="status" data-testid="missing-pages-banner"/);
assert.match(html, /This letter has 2 pages\. Add page 2 to read everything\./);
assert.match(html, /data-testid="missing-pages-add-btn"/);
assert.match(html, /Add page 2 first, then check the card again\./);
assert.equal(card.nextAction.text, original);
for (const lang of UI_LANGS) {
  const translated = render(card, lang);
  for (const key of ['missing_pages', 'missing_pages_action'] as const)
    assert.ok(translated.includes(tr(lang, key, { n: 2, p: 2 })), lang + ' ' + key);
}
const edited = render({ ...card, nextAction: { text: 'Call tomorrow', edited: true } });
assert.match(edited, /Call tomorrow/);
assert.doesNotMatch(edited, /Add page 2 first/);
for (const text of ['Amount due: €100.00', 'Due date: 10 January 2028']) {
  const populated = render(scan(text + '\nPage 1/2'));
  assert.match(populated, /missing-pages-banner/);
  assert.doesNotMatch(populated, /Add page 2 first/);
}
const pdf = render({ ...card, freePdfTotalPages: 2 });
assert.match(pdf, /pdf-pages-note/);
assert.doesNotMatch(pdf, /missing-pages-banner|Add page 2 first/);
assert.doesNotMatch(render(addPage(card, { text: 'Seite 2 von 2', confidence: 99 }, null)), /missing-pages-banner|Add page 2 first/);
console.log('Page markers, missing pages and translated CardView checks passed');
