import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { jobs } from './common.mjs';

const { values } = parseArgs({ options: { report: { type: 'string',
  default: '/workspace/qa/letterscan/photo-suite-2026-12-29.md' } } });
const load = file => JSON.parse(readFileSync(file, 'utf8'));
const letters = load('test-docs/photo-suite/expected.json');
const files = existsSync('test-results') ? readdirSync('test-results').filter(f =>
  /^photo-suite-(chromium|webkit|ios(?:-simulator)?)\.json$/.test(f)).sort() : [];
if (!files.length) throw Error('No photo suite results. Run npm run photo-suite:web first.');
const fields = ['docType', 'deadline', 'appointmentTime', 'amount', 'currency', 'direction', 'nextAction'];
const md = ['# LetterScan phone photo accuracy', '',
  'Each engine is scored separately. Missing and spurious values count as errors. Hard failures count each letter once for a wrong deadline or money direction. Fees and deposits count as outgoing. All action keywords must appear. Reading-only languages omit type, direction and action checks.', ''];
const pct = (n, d) => d ? `${n}/${d} (${(100*n/d).toFixed(1)}%)` : 'N/A';
const cell = v => String(v ?? '—').replaceAll('|', '&#124;').replace(/\s+/g, ' ');
const excerpt = text => (text ?? '').split(/— Page \d+ —/).map(s => s.trim().slice(0, 700)).filter(Boolean).join('\n…\n');

for (const file of files) {
  const { engine, limit, rows } = load('test-results/' + file);
  const queue = jobs(letters, limit);
  const counts = Object.fromEntries(fields.map(k => [k, [0, 0]]));
  const failures = [], checks = [], warnings = [], passes = [];
  let wrongMoneyDirection = 0, wrongDeadline = 0, hard = 0, cleanPages = 0, vision = 0;
  for (const job of queue) {
    const row = rows.find(r => r.id === job.id && r.kind === job.kind && r.check === job.check)
      ?? { error: 'Missing scan result' };
    const { title, expected: e } = letters.find(l => l.id === job.id);
    const a = row.actual ?? {};
    if (row.error) process.exitCode = 1;
    if (job.kind === 'clean') {
      cleanPages += job.pages.length;
      warnings.push(...(row.photoWarnings ?? []));
      if (row.error || row.photoWarnings?.length) checks.push(`FAIL clean ${job.id} — ${row.error ?? row.photoWarnings.join(', ')}`);
      continue;
    }
    if (job.check) {
      const valid = job.check === 'multipage_valid';
      const wanted = valid ? null : job.check.slice('multipage_'.length);
      const ok = !row.error && row.pageWarning === wanted && (!valid ||
        (a.amount === e.amount && a.currency === e.currency && a.deadline === e.deadline));
      checks.push(`${ok ? 'PASS' : 'FAIL'} ${job.check} — expected ${wanted ?? 'no warning'}, saw ${row.pageWarning ?? 'no warning'}${row.error ? ' — ' + row.error : ''}`);
    }
    if (job.kind !== 'photo') continue;
    vision += (row.ocrLog ?? []).filter(line => line.startsWith('[ocr] Apple Vision,')).length;
    const bad = [];
    for (const key of fields) {
      if (e.docType === null && ['docType', 'direction', 'nextAction'].includes(key)) continue;
      const action = key === 'nextAction';
      const ok = !row.error && (action ? e.nextActionKeywords.every(word =>
        a.nextAction?.toLowerCase().includes(word.toLowerCase())) : e[key] === a[key]);
      counts[key][1]++;
      if (ok) counts[key][0]++;
      else bad.push(key);
    }
    if (row.pageWarning) bad.push('pageWarning');
    if (bad.includes('direction')) wrongMoneyDirection++;
    if (bad.includes('deadline')) wrongDeadline++;
    const severe = bad.includes('direction') || bad.includes('deadline');
    if (severe) hard++;
    if (!bad.length) { passes.push(job.id); continue; }
    failures.push(`### ${job.id} — ${title}${severe ? ' (hard failure)' : ''}`, '',
      ...(row.error ? [cell(row.error), ''] : []), '| Field | Expected | Actual |', '|---|---|---|');
    for (const key of bad) {
      const expected = key === 'nextAction' ? e.nextActionKeywords.join(' + ') : e[key];
      failures.push(`| ${key} | ${cell(expected)} | ${cell(key === 'pageWarning' ? row.pageWarning : a[key])} |`);
    }
    failures.push('', 'OCR excerpt', '', '    ' + (excerpt(a.ocr) || '(none)').replaceAll('\n', '\n    '), '');
  }
  const n = queue.filter(j => j.kind === 'photo').length;
  const summary = [
    `${engine} — ${pct(passes.length, n)} letters passed${n < letters.length ? ' (limited run)' : ''}`,
    `wrongMoneyDirection ${wrongMoneyDirection} · wrongDeadline ${wrongDeadline} · hard failures ${hard}`,
    `False photo warnings ${warnings.length} across ${cleanPages} clean pages`,
    ...(engine.startsWith('ios') ? [`Apple Vision used on ${vision} of ${queue.filter(j => j.kind === 'photo').flatMap(j => j.pages).length} degraded pages`] : []),
  ];
  console.log([...summary, ...fields.map(k => k + ' ' + pct(...counts[k])), ...checks].join('\n'));
  md.push('## ' + summary[0], '', ...summary.slice(1).map(s => '- ' + s), '', '| Field | Accuracy |', '|---|---|',
    ...fields.map(k => `| ${k} | ${pct(...counts[k])} |`), '', ...checks.map(s => '- ' + s),
    '', 'Passed letters — ' + (passes.join(', ') || 'none'), '', ...failures);
}
mkdirSync(dirname(values.report), { recursive: true });
writeFileSync(values.report, md.join('\n') + '\n');
console.log(values.report);
