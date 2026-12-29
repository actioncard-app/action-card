// Letters READ in one of the twelve extra languages: the text, dates, amounts, IBAN and reference are found by the
// language-independent rules, but the wording rules (deadline phrases, document type, reply drafts) only exist for
// the six card languages, so the card records the reading language and leaves docLanguage empty.
import type { ActionCard, Lang, ReadLang } from './types';
import { isRuleLang } from './types';
import { detectLanguage } from './extract/language';
import { detectExtraLanguage, detectExtraStrong } from './extract/script';

/** Prefer distinctive scripts, then confident wording rules, then weaker language hints. */
export function guessLanguage(text: string): ReadLang | null {
  const strong = detectExtraStrong(text);
  if (strong) return strong;
  const d = detectLanguage(text);
  if (d.value && d.confidence !== 'low') return d.value;
  return detectExtraLanguage(text) ?? d.value;
}

export const ruleLang = (l: ReadLang | 'auto' | null | undefined): Lang | null => (isRuleLang(l) ? l : null);

export function withReadLanguage(card: ActionCard, lang: ReadLang | 'auto' | null | undefined): ActionCard {
  if (!lang || lang === 'auto' || isRuleLang(lang)) return card;
  return { ...card, readLanguage: lang, docLanguage: { value: null, snippet: null, confidence: null, note: 'Read in a language without wording rules.' } };
}
