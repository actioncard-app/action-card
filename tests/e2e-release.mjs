// Run against a VITE_PRO_ENABLED=true build with ENGINE=webkit node tests/e2e-release.mjs.
// The native bridge is mocked. IndexedDB, PDF.js (including the worker) and React are real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digitalPdf } from './digital-pdf.mjs';
import { launch } from './browser.mjs';

const dist = process.env.DIST || 'dist';
const pdf = digitalPdf().toString('base64');
const browser = await launch(process.env.ENGINE || 'webkit');
const base = 'https://letterscan.test/';
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  let workers = 0;
  await ctx.route(base + '**', route => {
    const path = new URL(route.request().url()).pathname;
    const file = dist + (path === '/' ? '/index.html' : path);
    if (path.includes('pdf.worker-') && readFileSync(file).length > 100000) {
      workers++;
      return route.fulfill({ contentType: 'application/javascript', body: 'delete Promise.withResolvers;\n' + readFileSync(file, 'utf8') });
    }
    return route.fulfill({ path: file });
  });
  await ctx.addInitScript(data => {
    delete Promise.withResolvers;
    localStorage.setItem('actioncard.intro.v1', '1');
    window.reads = [];
    window.callbacks = {};
    window.files = ['one', 'two'].map(token => ({ token, url: 'file:///Documents/Inbox/' + token + '.pdf' }));
    window.check = new Promise(ok => { window.entitlements = ok; });
    const plugins = {
      App: [], NativePurchases: ['getPurchases', 'getProduct', 'isBillingSupported', 'purchaseProduct'],
      OpenIn: ['pending', 'acknowledge'], Filesystem: ['stat', 'readFile'],
      LocalNotifications: ['getPending', 'checkPermissions', 'cancel', 'schedule'],
    };
    window.CapacitorCustomPlatform = { name: 'ios' };
    window.Capacitor = {
      PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({
        name, methods: [...methods.map(name => ({ name, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }],
      })),
      nativeCallback(_, method, { eventName }, callback) {
        if (method === 'addListener') window.callbacks[eventName] = callback;
        return eventName;
      },
      async nativePromise(plugin, method, opts) {
        switch (method) {
          case 'pending': return { files: window.files };
          // Simulate a bridge still reporting the last URL after a restart.
          case 'acknowledge': return {};
          case 'stat': return { size: opts.path.endsWith('huge.pdf') ? 40 * 1024 * 1024 : data.length };
          case 'readFile': window.reads.push(opts.path); return { data };
          case 'getPurchases': return window.check;
          case 'getProduct': return { product: { priceString: '$1' } };
          case 'isBillingSupported': return { isBillingSupported: true };
          case 'purchaseProduct': throw new Error('Transaction pending');
          case 'checkPermissions': return { display: 'granted' };
          case 'getPending': return { notifications: [] };
          default: return {};
        }
      },
    };
  }, pdf);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const id = key => page.getByTestId(key);
  const queue = id('open-queue');
  const next = queue.locator('button').first();
  const owned = { purchases: [{ productIdentifier: 'com.benjiferguson.letterscan.pro.monthly', expirationDate: '2099-02-01T12:00:00Z' }] };
  await page.goto(base);
  await queue.waitFor();
  assert.deepEqual(await page.evaluate(() => window.reads), []);
  await page.evaluate(result => window.entitlements(result), owned);
  await id('action-card').waitFor();
  assert.equal(await page.locator('.page-thumb').count(), 2);
  assert.ok(workers > 0);
  assert.equal(await next.isDisabled(), true);
  assert.match(await next.innerText(), /1 waiting/);
  await page.evaluate(() => window.callbacks.appUrlOpen({ url: window.files[1].url }));
  await id('status-btn-replied').click();
  await id('followup-7').click();
  assert.equal(await page.evaluate(() => window.reads.length), 1);
  await id('save-btn').click();
  await next.click();
  await queue.waitFor({ state: 'hidden' });
  await id('action-card').waitFor();
  assert.equal(await page.evaluate(() => window.reads.length), 2);
  assert.equal(await page.evaluate(() => localStorage.getItem('letterscan.scans.v2')), null);

  await page.reload();
  await page.evaluate(() => window.entitlements({ purchases: [] }));
  await id('file-input').waitFor({ state: 'attached' });
  await page.waitForFunction(() => !!window.callbacks.appUrlOpen);
  await page.evaluate(() => {
    window.files.push({ token: 'oversize', url: 'file:///external/huge.pdf' });
    window.callbacks.appUrlOpen({});
  });
  await page.getByText(/File too large/).waitFor();
  assert.equal(await page.evaluate(() => window.reads.length), 0);
  await queue.locator('button').last().click();
  await page.evaluate(() => {
    window.files.push({ token: 'fresh', url: window.files[0].url }, { token: 'later', url: window.files[1].url });
    window.callbacks.appUrlOpen({});
  });
  await id('action-card').waitFor();
  assert.equal(await page.locator('.page-thumb').count(), 1);
  await id('status-btn-replied').click();
  await id('followup-7').click();
  await id('replied-log').waitFor();
  assert.equal(await id('reply').count(), 0);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('letterscan.scans.v2')).n), 1);
  await id('pdf-btn').click();
  await id('pro-buy').click();
  await page.getByText(/awaiting approval/).waitFor();
  await page.evaluate(result => {
    window.check = Promise.resolve(result);
    window.callbacks.transactionUpdated(result.purchases[0]);
  }, owned);
  await id('pro-owned').waitFor();
  assert.equal(await id('pro-msg').count(), 0);
  await id('pro-close').click();
  await id('new-btn').click();
  await page.waitForFunction(() => !localStorage.getItem('letterscan.unsaved-reminders.v1'));
  assert.equal(await page.evaluate(() => window.reads.length), 1);

  // A stale editor cannot overwrite a newer IndexedDB revision with an extra photo.
  await id('tab-history').click();
  await page.locator('.hist-open').first().click();
  const other = await ctx.newPage();
  await other.goto(base);
  const row = () => other.evaluate(async () => {
    const db = await new Promise(ok => { const r = indexedDB.open('action-card'); r.onsuccess = () => ok(r.result); });
    const tx = db.transaction('cards', 'readwrite');
    const store = tx.objectStore('cards');
    const [record] = await new Promise(ok => { const r = store.getAll(); r.onsuccess = () => ok(r.result); });
    if (record.revision === 1) {
      record.revision++;
      record.card.title = 'Other tab';
      record.morePhotos.push(record.photo);
      store.put(record);
    }
    await new Promise(ok => { tx.oncomplete = ok; });
    db.close();
    return [record.revision, record.card.title, record.morePhotos.length];
  });
  assert.deepEqual(await row(), [2, 'Other tab', 2]);
  await id('status-btn-paid').click();
  await id('save-error').waitFor();
  assert.deepEqual(await row(), [2, 'Other tab', 2]);

  const lock = { enabled: true, salt: 'example', digits: 4, hash: 'fb:1234567890abcd', biometrics: false, lockOnBackground: false };
  await other.evaluate(cfg => localStorage.setItem('letterscan.applock.v1', JSON.stringify(cfg)), lock);
  await id('lock-screen').waitFor();
  await other.evaluate(() => localStorage.removeItem('letterscan.applock.v1'));
  await id('lock-screen').waitFor({ state: 'hidden' });
  // Same-tab storage writes produce no event. Simulate a missed background update.
  await page.bringToFront();
  await page.evaluate(cfg => {
    localStorage.setItem('letterscan.applock.v1', JSON.stringify(cfg));
    document.dispatchEvent(new Event('visibilitychange'));
  }, lock);
  await id('lock-screen').waitFor();
  assert.deepEqual(errors, []);
  console.log('Release app, worker, import queue, StoreKit, lock and IndexedDB checks passed');
} finally {
  await browser.close();
}
