// node tests/e2e-v11.mjs. The normal release build omits Pro, so in that case
// build a private Pro-enabled dist under test-results without changing the release.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { preview } from 'vite';
import { launch, deviceProfile } from './browser.mjs';

const hasPro = readdirSync('dist/assets').some(f =>
  f.endsWith('.js') && readFileSync('dist/assets/' + f, 'utf8').includes('actioncard.pro.mock'));
mkdirSync('test-results', { recursive: true });
const temp = hasPro ? null : mkdtempSync('test-results/v11-');
const outDir = temp ? temp + '/dist' : 'dist';
let browser, server;
try {
  if (temp) execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', outDir], {
    env: { ...process.env, VITE_PRO_ENABLED: 'true', BASE_PATH: '/' }, stdio: ['ignore', 'ignore', 'inherit'],
  });
  server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 4199, strictPort: true } });
  browser = await launch('chromium');
  const { name, ...mobile } = deviceProfile('chromium');
  const ctx = await browser.newContext({ ...mobile, locale: 'en-GB', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const id = key => page.getByTestId(key);
  const click = key => id(key).click();
  const fill = (key, value) => id(key).fill(value);
  const visible = key => id(key).waitFor({ state: 'visible' });
  const absent = async key => assert.equal(await id(key).count(), 0, key);
  const open = async () => {
    await click('tab-history');
    await id('history-item').getByRole('button').first().click();
    await visible('action-card');
  };
  const setup = async () => {
    await click('applock-setup-btn');
    await fill('applock-pin1', '5273');
    await fill('applock-pin2', '5273');
    await click('applock-save-btn');
    await visible('applock-enabled');
    await absent('applock-bio-toggle');
  };
  const unlock = async () => {
    await fill('lock-code-input', '5273');
    await click('lock-unlock-btn');
    await visible('tab-settings');
  };
  await page.goto('http://127.0.0.1:4199/');
  await page.evaluate(() => {
    localStorage.setItem('actioncard.intro.v1', '1');
    localStorage.setItem('actioncard.pro.mock', JSON.stringify({ result: 'purchased' }));
    localStorage.setItem('actioncard.pro.v1', 'owned');
  });
  await page.reload();
  await click('tab-settings');
  await setup();
  await click('applock-now-btn');
  await visible('lock-screen');
  await absent('tab-scan');
  assert.equal(await page.locator('.app').count(), 0);
  await page.keyboard.press('Shift+Tab');
  assert.ok(await id('forgot-pin').evaluate(el => el === document.activeElement));
  await fill('lock-code-input', '0000');
  await click('lock-unlock-btn');
  await visible('lock-error');
  await fill('lock-code-input', '5273');
  assert.ok(await id('lock-unlock-btn').isDisabled());
  await unlock();
  await page.evaluate(() => {
    const real = Date.now;
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
      if (state === 'visible') Date.now = () => real() + 6000;
      document.dispatchEvent(new Event('visibilitychange'));
    }
    Date.now = real;
    delete document.visibilityState;
  });
  await visible('lock-screen');
  await unlock();
  await click('applock-disable-btn');
  await fill('applock-current-pin', '5273');
  await click('applock-confirm-disable');
  await visible('applock-setup-btn');
  await page.reload();
  await visible('tab-scan');
  console.log('PASS immediate lock, focus, backoff, unlock, background and disable');

  await click('tab-history');
  await click('add-manual-btn');
  await fill('manual-title', 'Utility invoice');
  await fill('manual-deadline', '2020-01-02');
  await fill('manual-amount', '-1');
  await click('manual-save');
  await id('manual-form').getByRole('alert').waitFor();
  await fill('manual-amount', '1.234,56');
  await click('manual-save');
  await visible('history-item');
  assert.match(await id('dash-needs-action').innerText(), /1 overdue/i);
  await open();
  assert.equal(await page.locator('[data-field=amount]').getAttribute('data-value'), '1234.56 EUR');
  assert.match(await id('value-amount').innerText(), /1,234\.56/);
  await absent('pages');
  assert.equal(await page.locator('.card-top .thumb,.card-top .linklike').count(), 0);
  await visible('summary-days');
  await click('status-btn-paid');
  await page.locator('[data-testid=status-btn-paid].active').waitFor();
  for (const key of ['summary-days', 'days-left', 'remind-btn']) await absent(key);
  await click('back-btn');
  await visible('dash-done');
  assert.equal(await id('dash-needs-action').locator('.dash-over').count(), 0);
  assert.equal(await id('dash-done').locator('.dash-num').innerText(), '1');
  console.log('PASS manual amount, photo controls, paid countdown and dashboard');

  await open();
  await click('status-btn-action_required');
  await visible('mark-replied-btn');
  await click('reply-goal-installments');
  await page.locator('[data-testid=reply-goal-installments].active').waitFor();
  assert.ok(await id('save-btn').isDisabled());
  await click('reply-doc');
  await page.locator('.reply textarea').fill('My personal draft');
  await page.locator('.reply .editor .primary').click();
  page.once('dialog', d => d.dismiss());
  await click('reply-goal-dispute');
  assert.match(await id('reply-doc').innerText(), /My personal draft/);
  await click('mark-replied-btn');
  await click('followup-7');
  await visible('remind-status');
  assert.match(await id('remind-status').innerText(), /no reminder set/i);
  await page.reload();
  await open();
  await page.locator('[data-testid=status-btn-waiting].active').waitFor();
  await page.locator('[data-testid=reply-goal-installments].active').waitFor();
  const history = await id('replied-log').innerText();
  assert.match(history, /follow-up/i);
  await click('back-btn');
  await visible('dash-waiting');
  assert.equal(await id('dash-needs-action').locator('.dash-over').count(), 0);
  assert.equal(await id('dash-waiting').locator('.dash-over').count(), 1);
  console.log('PASS goal persistence, edit protection and follow-up across reload');

  await click('saved-view-renewals');
  await click('add-renewal-btn');
  await fill('renewal-title', 'Permit');
  await fill('renewal-expiry', '2035-03-01');
  await fill('renewal-actby', '2035-03-02');
  await click('renewal-save');
  await page.getByText(/on or before expiry/i).waitFor();
  await absent('renewal-item');
  await fill('renewal-actby', '2035-02-01');
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'letterscan.renewals.v1') {
        Storage.prototype.setItem = write;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      return write.call(this, key, value);
    };
  });
  await click('renewal-save');
  await page.getByText(/could not read or save renewals/i).waitFor();
  assert.equal(await id('renewal-title').inputValue(), 'Permit');
  await absent('renewal-item');
  await click('renewal-save');
  await visible('renewal-item');
  await click('tab-settings');
  const [download] = await Promise.all([page.waitForEvent('download'), click('backup-btn')]);
  const path = await download.path();
  const file = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(file.renewals[0].title, 'Permit');
  assert.equal(file.cards[0].card.status, 'waiting');
  await click('clear-all');
  assert.match(await id('clear-confirm').innerText(), /renewal/i);
  await click('clear-confirm');
  await visible('clear-all');
  await click('tab-scan');
  await absent('action-card');
  await click('tab-history');
  await visible('saved-view-renewals');
  await absent('history-item');
  await click('saved-view-renewals');
  await visible('renewal-empty');
  await click('tab-settings');
  await id('restore-input').setInputFiles(path);
  await visible('restore-preview');
  assert.match(await id('restore-found').innerText(), /renewals.*\+1/i);
  await click('restore-apply');
  await visible('restore-msg');
  await click('tab-history');
  await visible('history-item');
  await click('saved-view-renewals');
  await visible('renewal-item');
  assert.match(await id('renewal-item').innerText(), /Permit/);
  console.log('PASS renewal validation and backup, clear, restore');

  await page.evaluate(() => {
    localStorage.removeItem('actioncard.pro.mock');
    localStorage.removeItem('actioncard.pro.v1');
  });
  await page.reload();
  await open();
  await absent('reply-goals');
  assert.match(await id('reply-doc').innerText(), /My personal draft/);
  assert.equal(await id('replied-log').innerText(), history);
  await click('back-btn');
  await click('saved-view-renewals');
  await click('renewal-edit');
  await click('renewal-stage-180');
  await absent('paywall');
  assert.ok(!await id('renewal-stage-180').evaluate(el => el.classList.contains('active')));
  console.log('PASS Pro lapse preserves personal reply, history and follow-up');

  await click('tab-scan');
  await id('file-input').setInputFiles('test-docs/pdf/digital_inkasso_2pages.pdf');
  await id('action-card').waitFor({ timeout: 120000 });
  await click('save-btn');
  await visible('save-replace');
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      IDBObjectStore.prototype.add = add;
      const request = add.apply(this, args);
      queueMicrotask(() => this.transaction.abort());
      return request;
    };
  });
  await click('save-replace');
  await visible('save-error');
  assert.ok(await id('save-btn').isEnabled());
  await click('tab-history');
  await visible('history-item');
  assert.match(await id('history-item').innerText(), /Utility invoice/);
  console.log('PASS aborted Free replacement keeps the original and settles Save');

  await click('tab-settings');
  await setup();
  await click('applock-now-btn');
  page.once('dialog', d => d.dismiss());
  await click('forgot-pin');
  await visible('lock-screen');
  page.once('dialog', d => d.accept());
  await Promise.all([page.waitForEvent('load'), click('forgot-pin')]);
  await click('tab-history');
  await visible('saved-view-renewals');
  await absent('history-item');
  await click('saved-view-renewals');
  await visible('renewal-empty');
  await click('tab-settings');
  await visible('applock-setup-btn');
  assert.deepEqual(errors, []);
  console.log('PASS forgotten PIN cancellation and destructive reset');
} finally {
  await browser?.close();
  await server?.close();
  if (temp) rmSync(temp, { recursive: true, force: true });
}
