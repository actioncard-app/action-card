import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Capacitor } from '@capacitor/core';
import type { IncomingDocument, NotifDriver } from '../src/lib/native';

Object.assign(globalThis, { document: { addEventListener() {} } });
const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
} });

// Install a mock Capacitor bridge before loading the app plugins.
const original = 'file:///external/Documents/Inbox/private%20letter.pdf';
const files = [
  { token: 'one', url: original },
  { token: 'two', url: 'file:///app/Documents/Inbox/photo.heic' },
  { token: 'huge', url: 'file:///app/Documents/Inbox/large.pdf' },
];
let onUrl: () => void;
let reads = 0, active = 0, peak = 0, conversions = 0;
const acknowledgements: string[] = [];
const bytes = Buffer.alloc(198765, 235);
const headers = (name: string, methods: string[]) => ({ name, methods: methods.map(name => ({ name, rtype: 'promise' })) });
Object.assign(Capacitor, {
  getPlatform: () => 'ios', isNativePlatform: () => true,
  PluginHeaders: [
    headers('OpenIn', ['pending', 'acknowledge']),
    headers('Filesystem', ['readFile', 'stat']),
    headers('VisionOCR', ['decodeImage']),
    { name: 'App', methods: [{ name: 'addListener' }, { name: 'removeListener' }] },
  ],
  nativeCallback(_: string, method: string, opts: { eventName: string }, handler: () => void) {
    if (method === 'addListener') onUrl = handler;
    return opts.eventName;
  },
  async nativePromise(plugin: string, method: string, options: Record<string, string>) {
    if (method === 'pending') return { files };
    if (method === 'acknowledge') { acknowledgements.push(options.token); return {}; }
    if (method === 'stat') return { size: options.path.endsWith('large.pdf') ? 40 * 1024 * 1024 : bytes.length };
    if (method === 'readFile') {
      reads++;
      peak = Math.max(peak, ++active);
      await new Promise(ok => setTimeout(ok, 5));
      active--;
      return { data: bytes.toString('base64') };
    }
    if (method === 'decodeImage') {
      conversions++;
      assert.equal(options.image, bytes.toString('base64'));
      return { jpeg: '/9j/2Q==' };
    }
    throw new Error('Unexpected call ' + plugin + '.' + method);
  },
});

const native = await import('../src/lib/native');
const gate = { entitlementReady: true, foreground: true, locked: false, scanning: false, saving: false, current: null, paused: false };
assert.ok(native.importAvailability(gate).automatic);
for (const block of [{ entitlementReady: false }, { locked: true }, { foreground: false }, { scanning: true }, { saving: true }, { current: { saved: false } }]) {
  const result = native.importAvailability({ ...gate, ...block });
  assert.ok(!result.automatic && !result.next);
}
for (const ready of [{ paused: true }, { current: { saved: true } }]) {
  const result = native.importAvailability({ ...gate, ...ready });
  assert.ok(!result.automatic && result.next);
}
const incoming: IncomingDocument[] = [];
const listen = () => native.listenOpenFile(f => incoming.push(f), assert.fail);
const handle = await listen();
onUrl!();
await new Promise(ok => setImmediate(ok));
assert.equal(incoming.length, 3);
assert.equal(reads, 0);
await assert.rejects(incoming[2].read(), native.OpenFileTooLarge);
assert.equal(reads, 0);
assert.deepEqual(acknowledgements, []);
const [pdf, photo] = await Promise.all(incoming.slice(0, 2).map(f => f.read()));
assert.equal(pdf.name, 'private letter.pdf');
assert.equal(photo.type, 'image/heic');
assert.equal(peak, 1);
assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), bytes);
assert.deepEqual(acknowledgements, ['one', 'two']);
assert.equal(await incoming[0].read(), pdf); // retry does not consume another native delivery
assert.equal(reads, 2);
assert.ok(![...store.values()].join('').includes('private'));
await handle!.remove();
incoming.length = 0;
files.push({ token: 'fresh', url: original });
const reloaded = await listen();
assert.equal(incoming.length, 2); // oversized item remains, a fresh delivery of the same URL is allowed
await incoming[0].dismiss!();
assert.equal((await incoming[1].read()).name, pdf.name);
assert.equal(reads, 3);
await reloaded!.remove();

const { normalizeImage, ImageOpenError } = await import('../src/lib/image');
Object.assign(globalThis, { FileReader: class {
  onload!: () => void;
  result = '';
  async readAsDataURL(blob: Blob) {
    this.result = 'data:image/heic;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
    this.onload();
  }
} });
const jpeg = await normalizeImage(photo);
assert.equal(jpeg.type, 'image/jpeg');
assert.equal(jpeg.name, 'photo.jpg');
assert.deepEqual([...new Uint8Array(await jpeg.arrayBuffer())], [255, 216, 255, 217]);
await assert.rejects(normalizeImage(new File([bytes], 'broken.png')), ImageOpenError);
assert.equal(conversions, 1);

type Alert = Parameters<NotifDriver['schedule']>[0]['notifications'][number];
const pending = new Map<number, Alert>();
let display = 'granted';
native.setNotifDriverForTests({
  checkPermissions: async () => ({ display }), requestPermissions: async () => ({ display }),
  getPending: async () => ({ notifications: JSON.parse(JSON.stringify([...pending.values()])) }),
  schedule: async ({ notifications }) => { notifications.forEach(item => pending.set(item.id, item)); },
  cancel: async ({ notifications }) => { notifications.forEach(item => pending.delete(item.id)); },
});
const oldZone = process.env.TZ;
try {
  process.env.TZ = 'Europe/London';
  for (let i = 0; i < 64; i++) await native.scheduleFollowUpReminder(String(i), '2098-07-01', 'Follow', 'Body');
  await native.scheduleRenewalReminders('expiry', '2099-01-15', [7], 'Old', String);
  assert.ok(native.hasDeferredReminders('renewal:expiry'));
  display = 'denied';
  const denied = await native.scheduleRenewalReminderResult('expiry', '2100-01-15', [7], 'New', String);
  assert.ok(denied.denied);
  assert.ok(!native.hasDeferredReminders('renewal:expiry'));
  display = 'granted';
  await native.cancelFollowUpReminder('1');
  assert.equal(pending.size, 63);
  assert.ok(![...pending.values()].some(p => p.title === 'Old'));

  // A pending deadline and a deferred follow-up both belong to the same unsaved scan.
  const { extractRules } = await import('../src/lib/extract');
  const card = extractRules('Pay by 2098-03-01', { userLanguage: 'en' });
  card.deadline.value = '2098-03-01';
  native.trackUnsavedReminders(card.id);
  await native.scheduleDeadlineReminders(card, 'Unsaved', '', 'Today', [0]);
  await native.scheduleFollowUpReminder(card.id, '2099-02-01', 'Unsaved', '');
  assert.ok(native.hasDeferredReminders('followup:' + card.id));
  await native.cleanupUnsavedReminders(card.id, async () => false);
  assert.equal(pending.size, 64);
  await native.cleanupUnsavedReminders(undefined, async () => false);
  assert.equal(pending.size, 63);
  assert.ok(!native.hasDeferredReminders());
  assert.ok(![...pending.values()].some(p => p.title === 'Unsaved'));
  native.trackUnsavedReminders('kept');
  await native.scheduleFollowUpReminder('kept', '2098-07-02', 'Saved', '');
  await native.cleanupUnsavedReminders(undefined, async id => id === 'kept');
  assert.equal(pending.size, 64);
  await native.scheduleRenewalReminders('travel', '2099-01-15', [7], 'Travel', String);
  assert.ok(native.hasDeferredReminders('renewal:travel'));
  process.env.TZ = 'America/Los_Angeles';
  assert.notEqual([...pending.values()][0].schedule.at.getHours(), 9);
  await native.backfillReminders();
  assert.equal(pending.size, 64);
  assert.ok([...pending.values()].every(p => p.schedule.at.getHours() === 9));
  await native.cancelFollowUpReminder('0');
  const promoted = [...pending.values()].find(p => p.title === 'Travel')!;
  assert.equal(+promoted.schedule.at, +new Date(2099, 0, 8, 9));
  assert.equal(promoted.extra?.localDate, '2099-01-08');
  assert.ok(!native.hasDeferredReminders());
  display = 'denied';
  await native.scheduleRenewalReminders('travel', '2101-01-01', [7], 'Changed', String);
  assert.ok(!pending.has(promoted.id));
} finally {
  if (oldZone === undefined) delete process.env.TZ;
  else process.env.TZ = oldZone;
  native.setNotifDriverForTests(null);
}

// Source checks for the iOS-only boundaries. Runtime UIKit/audio coverage needs Xcode.
const delegate = readFileSync('ios/App/App/SceneDelegate.swift', 'utf8');
assert.match(delegate, /parent\.path == inbox\.path/);
assert.match(delegate, /url\.resolvingSymlinksInPath\(\)\.deletingLastPathComponent\(\)\.path == inbox\.path/);
const speech = readFileSync('ios/App/App/NeuralSpeechPlugin.swift', 'utf8');
assert.doesNotMatch(speech, /playStart/);
assert.match(speech, /\.dataPlayedBack/);
assert.match(speech, /bufferedSec \+= duration/);
assert.match(speech, /bufferedSec - duration/);
assert.match(speech, /\.now\(\) \+ bufferedSec/);
assert.match(readFileSync('.github/workflows/ios.yml', 'utf8'), /pro_enabled:\n[^\n]*\n\s+type: boolean\n\s+default: true/);
console.log('Open-in, iOS bridge and reminder regressions passed');
