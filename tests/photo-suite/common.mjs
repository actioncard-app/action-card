// The same jobs and DOM decoding run in Playwright and in the Simulator WebView.
export function jobs(letters, limit) {
  const selected = letters.slice(0, limit);
  const debt = selected.find(l => l.category === 'debt_collection' && l.pages.length === 2);
  const other = selected.find(l => l.category === 'parking_fine');
  const scans = selected.map(({ id, lang, pages }) => ({
    id, lang, pages, kind: 'photo', ...(id === debt?.id && { check: 'multipage_valid' }),
  }));
  if (debt && other) {
    for (const [check, second] of [['multipage_duplicate', debt], ['multipage_unrelated', other]]) {
      scans.push({ id: debt.id, kind: 'flow', check, lang: debt.lang, pages: [debt.pages[0], second.pages[0]] });
    }
  }
  for (const { id, lang, pages, cleanCheck } of selected) {
    if (cleanCheck) scans.push({ id, lang, pages, kind: 'clean' });
  }
  return scans;
}

export function readCard() {
  const field = name => document.querySelector(`[data-field="${name}"]`)?.dataset.value || null;
  const [money, currency] = field('amount')?.split(' ') ?? [];
  const badge = document.querySelector('[data-testid="summary-direction"]');
  const raw = badge?.className.match(/\bdir-(\w+)/)?.[1];
  const direction = badge?.textContent.trim() === 'Nothing to pay' ? 'nothing'
    : ({ refund: 'receive', pay: 'pay', fee: 'pay', deposit: 'pay' })[raw] ?? raw ?? null;
  return {
    docType: field('docType'), deadline: field('deadline'),
    appointmentTime: document.querySelector('.todo-chips bdi.sum-value')?.textContent ?? null,
    amount: money ? Number(money) : null, currency: currency ?? null, direction,
    directionLabel: badge?.textContent ?? null,
    nextAction: document.querySelector('[data-testid="next-action"] .next-text')?.firstChild?.textContent.trim() ?? '',
    ocr: document.querySelector('[data-testid="ocr-text"] pre')?.textContent ?? '',
    hardToRead: !!document.querySelector('[data-testid="hard-to-read"]'),
  };
}

export function fileFor(job, page, format) {
  return job.kind === 'clean' ? page : page.replace('clean/', format === 'jpg' ? 'degraded/' : 'heic/').replace('.png', '.' + format);
}

export const outcomes = ['scan-error', 'page-error', 'photo-warning', 'page-skip', 'page-new-scan'];

export async function scan(job, ui, row) {
  for (const [i, page] of job.pages.entries()) {
    await ui.upload(page, i);
    const ready = i ? 'page-count' : 'action-card';
    let event = await ui.wait([...outcomes, ready]);
    if (event === 'photo-warning') {
      row.photoWarnings.push(page);
      await ui.click('photo-use');
      event = await ui.wait([...outcomes.filter(x => x !== 'photo-warning'), ready]);
    }
    if (event.endsWith('-error')) throw Error(await ui.text(event));
    if (event === 'page-skip' || event === 'page-new-scan') {
      row.pageWarning = event === 'page-skip' ? 'duplicate' : 'unrelated';
      if (job.kind === 'flow') return;
      await ui.click('page-add-anyway');
      await ui.wait([ready]);
    }
  }
  row.actual = await ui.card();
}
