import { readFileSync } from 'node:fs';
import { addPage, classifyAddedPage, extractPages } from '../src/lib/pages';
import assert from 'node:assert/strict';
import { digitalPdf } from './digital-pdf.mjs';
import { spawnSync } from 'node:child_process';

// Exercise independent realms: the app polyfill cannot cover the worker global.
if (process.argv[2] !== 'worker') {
  const child = spawnSync(process.execPath, ['--import', 'tsx', process.argv[1], 'worker'], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
}
const original = Object.getOwnPropertyDescriptor(Promise, 'withResolvers');
try {
  Reflect.deleteProperty(Promise, 'withResolvers');
  assert.equal(Promise.withResolvers, undefined);
  if (process.argv[2] === 'worker') {
    const worker = await import('../src/lib/pdf.worker');
    assert.equal(typeof worker.WorkerMessageHandler.setup, 'function');
  } else {
    const { pdfToPages } = await import('../src/lib/pdfimport');
    const pdf = new Blob([digitalPdf()]);
    // Use PDF.js's own Node canvas dependency for actual rendering and text extraction.
    const { createCanvas } = await import('@napi-rs/canvas');
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) });
    assert.equal((await task.promise).numPages, 2);
    await task.destroy();
    Object.assign(globalThis, { document: { createElement() {
      const canvas = createCanvas(1, 1);
      canvas.toBlob = callback => callback(new Blob([canvas.toBuffer('image/jpeg')]));
      return canvas;
    } } });
    const visits: number[] = [];
    const result = await pdfToPages(pdf, i => visits.push(i), 1);
    assert.deepEqual(visits, [1]);
    assert.equal(result.total, 2);
    assert.ok(result.pages[0].text);
    const pro = await pdfToPages(new Blob([digitalPdf(11)]), undefined, 10);
    assert.equal(pro.total, 11);
    assert.equal(pro.pages.length, 10);
    const inkasso = await pdfToPages(new Blob([readFileSync(new URL('../test-docs/pdf/digital_inkasso_2pages.pdf', import.meta.url))]));
    const [first, second] = inkasso.pages.map(p => ({ text: p.text!, confidence: 100 }));
    const main = extractPages([first], 'en', null);
    assert.equal(classifyAddedPage(main, second), null);
    const combined = addPage(main, second, null);
    assert.equal(combined.deadline.value, '2026-10-27');
    assert.equal(combined.amount.value?.amount, 186.4);
    Reflect.deleteProperty(globalThis, 'document');
  }
  const { promise, resolve } = Promise.withResolvers<number>();
  resolve(123);
  assert.equal(await promise, 123);
  const failed = Promise.withResolvers();
  failed.reject(new Error('rejected'));
  await assert.rejects(failed.promise, /rejected/);
} finally {
  if (original) Object.defineProperty(Promise, 'withResolvers', original);
  else Reflect.deleteProperty(Promise, 'withResolvers');
}
console.log('PDF.js app and worker compatibility checks passed');
