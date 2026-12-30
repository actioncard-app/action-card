import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileFor, jobs, scan } from './common.mjs';

const key = JSON.parse(readFileSync('test-docs/photo-suite/expected.json'));
test('corpus and scheduled coverage', () => {
  const all = jobs(key);
  assert.equal(new Set(key.map(l => l.id)).size, key.length);
  assert.ok(key.filter(l => l.source === 'synthetic').length >= 36);
  assert.ok(key.flatMap(l => l.pages).length >= 60);
  assert.ok(all.filter(j => j.kind === 'clean').length >= 10);
  assert.ok(key.filter(l => l.category === 'debt_collection' && l.pages.length === 2).length >= 3);
  assert.equal(all.filter(j => j.check).length, 3);
  assert.equal(fileFor(all[0], all[0].pages[0], 'heic'), 'heic/print-01-1.heic');
});

test('unexpected warning does not discard page two', async () => {
  const job = jobs(key)[1];
  const events = ['photo-warning', 'action-card', 'page-new-scan', 'page-count'];
  const clicks = [], uploads = [];
  const row = { photoWarnings: [] };
  await scan(job, {
    upload: p => uploads.push(p),
    wait(ids) { const event = events.shift(); assert.ok(ids.includes(event)); return event; },
    click: id => clicks.push(id), card: () => ({ amount: 1234.56 }),
  }, row);
  assert.deepEqual(clicks, ['photo-use', 'page-add-anyway']);
  assert.deepEqual(uploads, job.pages);
  assert.deepEqual(row.photoWarnings, [job.pages[0]]);
  assert.equal(row.pageWarning, 'unrelated');
  assert.equal(row.actual.amount, 1234.56);
});

test('scorer combines runs and counts two wrong fields as one hard failure', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'letterscan-score-'));
  t.after(() => rmSync(cwd, { recursive: true }));
  mkdirSync(join(cwd, 'test-results'));
  mkdirSync(join(cwd, 'test-docs/photo-suite'), { recursive: true });
  writeFileSync(join(cwd, 'test-docs/photo-suite/expected.json'), JSON.stringify(key));
  for (const engine of ['chromium', 'webkit', 'ios']) {
    const rows = jobs(key).map(job => {
      const e = key.find(l => l.id === job.id).expected;
      return { ...job, pageWarning: job.kind === 'flow' ? job.check.slice(10) : null,
        photoWarnings: [], actual: { ...e, nextAction: e.nextActionKeywords.join(' '), ocr: 'Example OCR' } };
    });
    if (engine === 'ios') Object.assign(rows[0].actual, { direction: 'receive', deadline: null });
    writeFileSync(join(cwd, 'test-results/photo-suite-' + engine + '.json'), JSON.stringify({ engine, rows }));
  }
  execFileSync(process.execPath, [resolve('tests/photo-suite/score.mjs'), '--report', 'result.md'], { cwd, stdio: 'ignore' });
  const report = readFileSync(join(cwd, 'result.md'), 'utf8');
  assert.match(report, /wrongMoneyDirection 1 · wrongDeadline 1 · hard failures 1/);
  assert.match(report, /Example OCR/);
  assert.equal(report.match(/100.0%\) letters passed/g)?.length, 2);
  assert.equal(report.match(/PASS multipage_/g)?.length, 9);
});
