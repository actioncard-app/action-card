// Loaded only by the simulator workflow, before the normal React entry point.
// Each reload starts a fresh card and releases the previous page's image buffers.
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { jobs, fileFor, scan, readCard } from './common.mjs';
import letters from '../../test-docs/photo-suite/expected.json';

const queue = jobs(letters);
const rows = JSON.parse(sessionStorage.getItem('photo-suite-rows') ?? '[]');
const job = queue[rows.length];
const row = { ...job, photoWarnings: [], pageWarning: null, ocrLog: [] };
const directory = Directory.Documents;
const output = (path, data) => Filesystem.writeFile({ directory, path, data, encoding: Encoding.UTF8 });
const by = id => document.querySelector(`[data-testid="${id}"]`);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const info = console.info.bind(console);
console.info = (...args) => {
  if (String(args[0]).startsWith('[ocr]')) row.ocrLog.push(args.join(' '));
  info(...args);
};

async function wait(ids) {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    const found = ids.find(by);
    if (found) return found;
    await sleep(100);
  }
  throw Error('Timed out waiting for ' + ids.join(', ') + ' — ' + document.body.innerText.slice(0, 400));
}

async function upload(page, i) {
  const path = fileFor(job, page, 'heic');
  const { data } = await Filesystem.readFile({ path, directory });
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], path.split('/').pop(), {
    type: job.kind === 'clean' ? 'image/png' : 'image/heic',
  }));
  // The native Add page button launches a physical camera. Deliver the fixture
  // to its sibling file input, which calls the same handleAddPage function.
  const input = by(i ? 'add-page-input' : 'file-input');
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function run() {
  try {
    await wait(['file-input']);
    await scan(job, { upload, wait, click: id => by(id).click(), text: id => by(id).innerText, card: readCard }, row);
  } catch (error) {
    row.error = String(error);
  }
  rows.push(row);
  sessionStorage.setItem('photo-suite-rows', JSON.stringify(rows));
  await output('photo-suite-ios.json', JSON.stringify({ engine: 'ios', rows }));
  if (rows.length === queue.length) await output('suite.done', 'complete');
  else location.reload();
}

localStorage.setItem('actioncard.settings.v1', JSON.stringify({ userLanguage: 'en', docLanguage: job.lang }));
run().catch(error => output('suite.error', String(error)));
