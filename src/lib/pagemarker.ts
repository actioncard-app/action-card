type PageMarker = { page: number; total: number };

const label = /\b(?:seite|page|p[áa]gina|p[áa]g\.?|sayfa|strona|[sp]\.|blatt|hoja|folio|feuille)$/i;
const reference = /\b(?:ref|reference|référence)\.?[:\s]+[\p{L}\d_-]+$/iu;
const headerReference = /\b(?:ref|reference|réf|référence|aktenzeichen|az|expediente|rif)\b/iu;
// OCR often turns a printed middle dot into a plus or another small symbol.
const separator = /[·|–—+*•●~=∙▪:;-]{1,3}$/u;
const decoration = /^[\s·|–—-]*$/;

function prefix(line: string) {
  return line.trimEnd().replace(separator, '').trimEnd();
}

// Work line by line so that a fraction in the body can't borrow a distant footer label.
export function pageMarker(text: string): PageMarker | null {
  const lines = text.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
  let last: PageMarker | null = null;
  for (const [i, line] of lines.entries()) {
    for (const match of line.matchAll(/(\d{1,2}|[li])\s*(\/|von|of|de|di|sur|van|z|din)\s*(\d{1,2})/gi)) {
      const before = line.slice(0, match.index);
      const after = line.slice(match.index! + match[0].length);
      // Reject longer numbers, dates, decimal amounts and units.
      if (/\d$/.test(before) || /^[\p{L}\d]|^\s*(?:\/|[.,]\d|\p{Sc}|%|(?:kg|g|lb|oz|ml|l|eur|usd|gbp)\b)/iu.test(after)) continue;
      const page = /^[li]$/i.test(match[1]) ? 1 : Number(match[1]);
      const total = Number(match[3]);
      if (!page || page > total || total < 2 || total > 20) continue;

      const alone = decoration.test(before) && decoration.test(after);
      const previous = lines[i - 1] ?? '';
      const context = prefix(before);
      const labeled = label.test(context) || (alone && label.test(prefix(previous)));
      if (!labeled) {
        if (match[2] !== '/' || !decoration.test(after)) continue;
        const edge = i < 2 || i >= lines.length - 2;
        const afterRef = context !== before && reference.test(context);
        // Allow multi-part references only near the edges, with an explicit separator.
        const header = (i < 3 || i >= lines.length - 3) && line.length <= 80
          && separator.test(before.trimEnd()) && headerReference.test(context);
        const adjacent = reference.test(prefix(previous)) || label.test(prefix(lines[i + 1] ?? ''));
        if (!afterRef && !header && !(alone && (edge || adjacent))) continue;
      }
      last = { page, total };
    }
  }
  return last;
}

export function missingPages(pages: readonly { text: string }[]): PageMarker | null {
  const markers = pages.map(p => pageMarker(p.text));
  const total = markers.reduce((n, m) => Math.max(n, m?.total ?? 0), 0);
  if (pages.length >= total || markers.some(m => m?.page === total)) return null;

  // Assume unnumbered scans fill the earliest gaps in scan order.
  const seen = new Set(markers.map(m => m?.page));
  const gaps = Array.from({ length: total }, (_, i) => i + 1).filter(page => !seen.has(page));
  const unnumbered = markers.filter(m => !m).length;
  return { page: gaps[unnumbered], total };
}
