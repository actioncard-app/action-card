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
  const ctx = await browser.newContext({ serviceWorkers: 'block', hasTouch: true });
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
      App: [], Camera: ['getPhoto'], VisionOCR: ['supportedLanguages', 'recognize'], NativePurchases: ['getPurchases', 'getProduct', 'isBillingSupported', 'purchaseProduct'],
      OpenIn: ['pending', 'acknowledge'], Filesystem: ['stat', 'readFile', 'writeFile', 'deleteFile'], Share: ['share'],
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
          case 'supportedLanguages': return { languages: ['en-US'] };
          case 'getPhoto': {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 600;
            return { dataUrl: canvas.toDataURL('image/jpeg'), format: 'jpeg' };
          }
          case 'writeFile': window.exportedPdf = opts.data; return { uri: 'file:///tmp/card.pdf' };
          case 'recognize': return { lines: [{ text: window.nextText ?? 'Invoice for new services\nCustomer reference: OTHER-8822', confidence: 1, x: 0, y: 0, w: 1, h: 1 }] };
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
  await id('tab-history').click();
  await id('saved-view-renewals').click();
  await id('add-renewal-btn').click();
  await id('renewal-title').fill('Unfinished renewal');
  await page.evaluate(() => {
    window.files.push({ token: 'oversize', url: 'file:///external/huge.pdf' });
    window.callbacks.appUrlOpen({});
  });
  await queue.waitFor();
  assert.equal(await next.isDisabled(), true);
  assert.equal(await id('renewal-title').inputValue(), 'Unfinished renewal');
  await id('renewal-form').getByRole('button', { name: 'Cancel' }).click();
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
  assert.equal(await id('pro-length').getAttribute('data-plan'), 'month');
  assert.match(await id('pro-renew').innerText(), /every month/);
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
  // Simulate the other tab's successful erase, including its marker-before-unlock order.
  await page.evaluate(() => { window.files = []; window.check = Promise.resolve({ purchases: [] }); });
  await other.evaluate(async () => {
    const db = await new Promise(ok => { const r = indexedDB.open('action-card'); r.onsuccess = () => ok(r.result); });
    const tx = db.transaction('cards', 'readwrite');
    tx.objectStore('cards').clear();
    await new Promise(ok => { tx.oncomplete = ok; });
    db.close();
    localStorage.setItem('letterscan.reset.v1', String(Date.now()));
    localStorage.removeItem('letterscan.applock.v1');
  });
  await id('file-input').waitFor({ state: 'attached' });
  assert.equal(await id('action-card').count(), 0);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('action-card-current')), null);

  // A queued delivery waits for the manual form, even across a double submit.
  await id('tab-history').click();
  await id('add-manual-btn').click();
  await id('manual-title').fill('One manual card');
  await page.evaluate(() => {
    window.files.push({ token: 'manual', url: 'file:///Documents/Inbox/manual.pdf' });
    window.callbacks.appUrlOpen({});
  });
  await queue.waitFor();
  assert.equal(await next.isDisabled(), true);
  assert.equal(await id('manual-title').inputValue(), 'One manual card');
  await id('manual-form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
  await id('action-card').waitFor();
  await id('tab-history').click();
  await id('history-item').first().waitFor();
  assert.equal(await id('history-item').count(), 1);
  await id('tab-scan').click();

  // Inject a different letter through the same file input as the simulator harness.
  async function capturePage(saveAtCapture = false) {
    await id('add-page-input').evaluate(async (input, save) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 600;
      const transfer = new DataTransfer();
      transfer.items.add(new File([await new Promise(ok => canvas.toBlob(ok))], 'letter.png', { type: 'image/png' }));
      input.files = transfer.files;
      if (save) document.querySelector('[data-testid="save-btn"]').click();
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, saveAtCapture);
    await id('photo-use').or(id('page-new-scan')).waitFor();
    if (await id('photo-use').isVisible()) await id('photo-use').click();
  }
  async function differentLetter() {
    await capturePage();
    await id('page-new-scan').click();
  }
  await differentLetter();
  await id('save-limit-close').click();
  await id('action-card').waitFor();
  assert.match(await id('ocr-text').textContent(), /TEST-0921/);
  await differentLetter();
  await id('save-replace').click();
  await id('action-card').waitFor();
  assert.match(await id('ocr-text').textContent(), /OTHER-8822/);
  await id('tab-history').click();
  await page.locator('.hist-open').first().click();
  assert.match(await id('ocr-text').textContent(), /TEST-0921/);
  // A save finishing during OCR advances the revision without losing the captured photo.
  await page.evaluate(result => {
    window.check = Promise.resolve(result);
    window.callbacks.transactionUpdated(result.purchases[0]);
  }, owned);
  await page.waitForFunction(() => !document.querySelector('[data-testid="add-page-btn"]').dataset.pro);
  await id('new-btn').click();
  await id('file-input').setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: digitalPdf(1) });
  await id('action-card').waitFor();
  await capturePage(true);
  await id('page-add-anyway').click();
  await id('page-count').waitFor();
  assert.equal(await page.locator('.page-thumb').count(), 2);
  assert.equal(await id('save-btn').isEnabled(), true);
  await id('save-btn').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="save-btn"]').disabled);
  await id('tab-history').click();
  await page.locator('.hist-open').first().click();
  await id('page-count').waitFor();
  assert.equal(await page.locator('.page-thumb').count(), 2);
  // With space to save, New scan preserves the original automatically.
  await id('new-btn').click();
  await id('file-input').setInputFiles({ name: 'original.pdf', mimeType: 'application/pdf', buffer: digitalPdf(1) });
  await id('action-card').waitFor();
  await differentLetter();
  await id('action-card').waitFor();
  assert.match(await id('ocr-text').textContent(), /OTHER-8822/);
  await id('tab-history').click();
  await id('history-item').first().waitFor();
  assert.equal(await id('history-item').count(), 3);
  await page.locator('.hist-open').first().click();
  assert.match(await id('ocr-text').textContent(), /TEST-0921/);
  assert.equal(await page.locator('.page-thumb').count(), 1);
  // Saved Pro card. Compare the actual native share payload, including embedded photos.
  async function exportCard() {
    await page.evaluate(() => { window.exportedPdf = null; });
    await id('pdf-btn').click();
    await page.waitForFunction(() => window.exportedPdf && !document.querySelector('[data-testid=pdf-btn]').disabled);
    const bytes = Buffer.from(await page.evaluate(() => window.exportedPdf), 'base64');
    // jsPDF generates a fresh timestamp and file ID on every export.
    return bytes.toString('latin1').replace(/\/CreationDate \([^)]*\)/, '').replace(/\/ID \[[^\]]*\]/, '');
  }
  await page.setViewportSize({ width: 393, height: 852 });
  async function addCameraPhoto() {
    await id('add-page-btn').tap();
    await id('photo-use').or(id('page-different')).or(id('page-duplicate')).waitFor();
    if (await id('photo-use').isVisible()) await id('photo-use').tap();
  }
  const session = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('action-card-current')));
  await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('action-card-current'))?.saved);
  const before = await session();
  const originalPdf = await exportCard();
  assert.ok(originalPdf.includes('TEST-0921') && !originalPdf.includes('OTHER-8822'));
  for (const action of ['page-cancel', 'Escape', 'page-skip']) {
    if (action === 'page-skip') await page.evaluate(text => { window.nextText = text; }, before.card.pages[0].text);
    await addCameraPhoto();
    await id(action === 'page-skip' ? 'page-duplicate' : 'page-different').waitFor();
    // Require a fresh session write after processing.
    await page.evaluate(() => sessionStorage.removeItem('action-card-current'));
    if (action === 'Escape') {
      await page.keyboard.press('Escape');
    } else await id(action).tap();
    await id('action-card').waitFor();
    assert.equal(await id('page-count').count(), 0);
    assert.deepEqual(await page.locator('.page-no').allTextContents(), ['1']);
    assert.ok(await id('add-page-btn').isVisible() && await id('add-page-btn').isEnabled());
    assert.ok(await id('save-btn').isDisabled());
    assert.ok(await exportCard() === originalPdf, action + ' changed the PDF');
    await page.waitForFunction(() => sessionStorage.getItem('action-card-current'));
    assert.deepEqual(await session(), before);
    console.log(action, 'preserved saved state, one thumbnail, Add page, session and PDF');
  }
  await page.evaluate(() => { delete window.nextText; });
  await addCameraPhoto();
  await id('page-new-scan').tap();
  await id('action-card').waitFor();
  assert.match(await id('ocr-text').textContent(), /OTHER-8822/);
  assert.doesNotMatch(await id('ocr-text').textContent(), /TEST-0921/);
  assert.deepEqual(await page.locator('.page-no').allTextContents(), ['1']);
  await id('tab-history').click();
  await page.locator('.hist-open').first().click();
  await id('action-card').waitFor();
  assert.ok(await exportCard() === originalPdf, 'saved copy changed');
  await addCameraPhoto();
  await id('page-add-anyway').tap();
  await id('page-count').waitFor();
  assert.deepEqual(await page.locator('.page-no').allTextContents(), ['1', '2']);
  assert.ok(await id('add-page-btn').isVisible() && await id('save-btn').isEnabled());
  const combinedPdf = await exportCard();
  assert.ok(combinedPdf.includes('OTHER-8822'));
  const imageCount = pdf => pdf.match(/\/Subtype \/Image\b/g).length;
  assert.equal(imageCount(combinedPdf), imageCount(originalPdf) + 1);
  console.log('Add anyway produced two thumbnails, Add page, unsaved edits and a PDF with the extra text and photo');
  assert.deepEqual(errors, []);
  console.log('Release app, worker, import queue, StoreKit, lock and IndexedDB checks passed');
} finally {
  await browser.close();
}
