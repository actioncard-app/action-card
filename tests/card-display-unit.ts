import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CardView from '../src/components/CardView';
import { cardChoices } from '../src/lib/cardChoices';
import { extractRules } from '../src/lib/extract';
import { makeT, UiLang } from '../src/lib/i18n';
import { cardToPdf } from '../src/lib/pdf';
import { moneyDirection, needsChecking } from '../src/lib/trust';
import { UI_LANGS, type ActionCard, type UiLangCode } from '../src/lib/types';

function render(card: ActionCard, lang: UiLangCode = 'en') {
  return renderToStaticMarkup(createElement(UiLang.Provider, { value: lang }, createElement(CardView, {
    current: { card, thumbnail: '', saved: true }, onChange() {}, async onSave() {}, async onSteps() {}, onNew() {},
  })));
}

// LetterScan-test-letters-ES-DE.pdf p.10, pdftotext -layout with whitespace trimmed.
// Build 171 showed an empty checklist, 10 vs 12 amounts, and 14 date rows.
const text = readFileSync(new URL('./fixtures/es-de-answer-key.txt', import.meta.url), 'utf8');
const card = extractRules(text, { userLanguage: 'en' });
assert.equal(card.reference.value, 'TEST-MUL-270105');
assert.deepEqual(card.amount.value, { amount: 142.5, currency: 'EUR' });
assert.equal(moneyDirection(card).value, 'refund');
assert.deepEqual(needsChecking(card), [
  { label: 'deadline', confidence: 'medium' },
  { label: 'reference', confidence: 'medium' },
  { label: 'doc_type', confidence: 'low' },
]);
assert.deepEqual(card.amountsSeen?.map(a => a.amount), [35, 1234.56, 142.5, 45, 90, 1250, 0]);
assert.match(card.amount.note!, /^7 amounts found/);
assert.equal(card.datesSeen.length, 10);
assert.equal(new Set(card.datesSeen.map(d => d.iso)).size, 10);

const legacy = {
  ...card, amount: { ...card.amount, note: '12 amounts found in the document; check this is the right one.' },
  amountsSeen: [...card.amountsSeen!, ...card.amountsSeen!.slice(0, 3)],
  datesSeen: [...card.datesSeen, ...card.datesSeen.slice(0, 4)],
};
for (const lang of UI_LANGS) {
  const t = makeT(lang);
  const html = render(legacy, lang);
  const panel = html.split('data-testid="needs-checking"')[1].split('</section>')[0];
  assert.ok(!panel.includes(t('check_none')), lang);
  for (const line of [
    t('deadline') + ' — ' + t('conf_medium'), t('reference') + ' — ' + t('conf_medium'),
    t('doc_type') + ' — ' + t('conf_low'),
  ]) assert.ok(panel.includes(line), lang + ' ' + line);
  for (const line of [t('all_amounts', { n: 7 }), t('amount_count_note', { n: 7 }), t('all_dates', { n: 10 })]) {
    assert.ok(html.includes(line), lang + ' ' + line);
  }
  assert.ok(!html.includes('12 amounts found'));
  assert.deepEqual([...html.matchAll(/<details class="seen">([\s\S]*?)<\/details>/g)].map(m => m[1].split('<li>').length - 1), [10, 7]);
}
assert.equal(legacy.amountsSeen.length, 10);
assert.equal(legacy.datesSeen.length, 14);
for (const source of [legacy, card]) {
  const pdf = cardToPdf(source).output();
  assert.match(pdf, /7 amounts found/);
  assert.doesNotMatch(pdf, /12 amounts found|Nothing flagged/);
  assert.match(pdf, /- Deadline . Check this/);
  assert.match(pdf, /- Reference \/ case number . Check this/);
  assert.match(pdf, /- Document type . Guess/);
}

const t = makeT('en');
const first = legacy.amountsSeen[0];
const date = { ...card.datesSeen[0], kind: 'appointment' as const };
const choices = cardChoices({ ...legacy, amountsSeen: [first, first, { ...first, currency: 'USD' }],
  datesSeen: ['09:00', '09:00', '10:00'].map(appointmentTime => ({ ...date, appointmentTime })) }, t);
assert.equal(choices.amounts.length, 2);
assert.equal(choices.dates.length, 2);
for (const amountsSeen of [undefined, [], [first, first]]) {
  assert.equal(cardChoices({ ...legacy, amountsSeen }, t).amount.note, undefined);
}
const warning = 'Check the letter: the decimal point may be missing.';
assert.equal(cardChoices({ ...legacy, amount: { ...legacy.amount, note: warning } }, t).amount.note, warning);

const clear: ActionCard = { ...card, deadline: { ...card.deadline, confidence: 'high' },
  reference: { ...card.reference, confidence: 'high' }, docType: { ...card.docType, confidence: 'high' } };
assert.ok(render(clear).includes(t('check_none')));
for (const confidence of ['medium', 'low'] as const) {
  for (const key of ['deadline', 'reference', 'docType', 'amount', 'docLanguage', 'iban'] as const) {
    const field = { ...clear[key], confidence };
    if (key === 'iban') field.value = 'DE89 3704 0044 0532 0130 00';
    assert.ok(needsChecking({ ...clear, [key]: field }, moneyDirection(clear)).length, key);
    assert.deepEqual(needsChecking({ ...clear, [key]: { ...field, edited: true } }, moneyDirection(clear)), [], key);
  }
  assert.deepEqual(needsChecking(clear, { ...moneyDirection(clear), confidence }), [{ label: 'dir_label', confidence }]);
}
console.log('PASS card display: ES/DE answer key, 18 languages, saved cards, PDF, badges and distinct choices');
