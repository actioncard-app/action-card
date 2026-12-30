import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { preview } from 'vite';
import { launch, deviceProfile } from '../browser.mjs';
import { jobs, scan, readCard, fileFor } from './common.mjs';

const { values } = parseArgs({ options: { engines: { type: 'string' }, limit: { type: 'string' } } });
const engines = (values.engines ?? process.env.ENGINE ?? 'chromium,webkit').split(',');
if (engines.some(x => !['chromium', 'webkit'].includes(x))) throw Error('Expected chromium or webkit');
const root = 'test-docs/photo-suite';
const letters = JSON.parse(readFileSync(root + '/expected.json'));
const limit = Number(values.limit ?? letters.length);
if (!Number.isInteger(limit) || limit < 1) throw Error('Expected positive --limit');
const queue = jobs(letters, limit);
if (!existsSync('dist/index.html')) execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });
mkdirSync('test-results', { recursive: true });
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 4173 } });
try {
  for (const engine of engines) {
    const browser = await launch(engine);
    const result = { engine, limit, rows: [] };
    try {
      for (const job of queue) {
        const row = { ...job, photoWarnings: [], pageWarning: null, ocrLog: [] };
        const page = await browser.newPage({ ...deviceProfile(engine), locale: 'en-US', serviceWorkers: 'block' });
        const by = id => page.getByTestId(id);
        try {
          page.on('console', msg => { if (msg.text().startsWith('[ocr]')) row.ocrLog.push(msg.text()); });
          await page.addInitScript(lang => {
            localStorage.setItem('actioncard.settings.v1', JSON.stringify({ userLanguage: 'en', docLanguage: lang }));
          }, job.lang);
          await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
          await scan(job, {
            async upload(p, i) {
              const path = root + '/' + fileFor(job, p, 'jpg');
              if (!i) return by('file-input').setInputFiles(path);
              const [picker] = await Promise.all([page.waitForEvent('filechooser'), by('add-page-btn').click()]);
              await picker.setFiles(path);
            },
            async wait(ids) {
              const el = await page.waitForSelector(ids.map(id => `[data-testid="${id}"]`).join(','), { timeout: 180000 });
              return el.getAttribute('data-testid');
            },
            click: id => by(id).click(), text: id => by(id).innerText(), card: () => page.evaluate(readCard),
          }, row);
        } catch (error) {
          row.error = error.message;
          process.exitCode = 1;
        } finally {
          await page.close().catch(() => {});
        }
        result.rows.push(row);
        writeFileSync(`test-results/photo-suite-${engine}.json`, JSON.stringify(result, null, 2));
        console.log(engine, job.check ?? job.kind, job.id, row.error ?? row.pageWarning ?? row.actual?.docType,
          row.actual?.deadline, row.actual?.amount, 'photo warnings', row.photoWarnings.length);
      }
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
