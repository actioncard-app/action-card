import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Capacitor } from '@capacitor/core';
import { enableAppLock, loadAppLock, resetForgottenPin } from '../src/lib/applock';
import { linesToText } from '../src/lib/vision';
import { findDates } from '../src/lib/extract/dates';

// Check literals and dynamic RegExp patterns, including modules outside the startup path.
for (const file of readdirSync('src', { recursive: true })) {
  if (/\.[jt]sx?$/.test(file)) assert.doesNotMatch(readFileSync('src/' + file, 'utf8'), /\(\?<[!=]/, file);
}
const [date] = findDates('Due:\n10.O3.2026');
assert.equal(date.raw, '10.O3.2026');
assert.equal(date.start, 5);
assert.equal(date.iso, '2026-03-10');

const box = (text: string, x: number, y = 0) => ({ text, x, y, w: .2, h: .05, confidence: 1 });
const invoice = [box('123', .1), box('المبلغ', .7), box('Total', .1, .2), box('123', .7, .2)];
assert.equal(linesToText(invoice, 'ar'), 'المبلغ   123\nTotal   123');
assert.equal(linesToText(invoice), linesToText(invoice, 'ar'));
assert.equal(linesToText([box('42', .1), box('סכום', .7)]), 'סכום   42');

const records = new Map<string, string>();
let reloads = 0;
Object.assign(globalThis, {
  window: {},
  location: { reload: () => reloads++ },
});
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => records.set(key, value),
  removeItem: (key: string) => records.delete(key),
} });
const lock = await enableAppLock('5284');
await assert.rejects(resetForgottenPin(async () => { throw new Error('transaction aborted'); }), /transaction aborted/);
assert.equal(loadAppLock().enabled, true);
assert.equal(loadAppLock().hash, lock.hash);
assert.equal(reloads, 0);
await resetForgottenPin(async () => {});
assert.equal(loadAppLock().enabled, false);
assert.equal(reloads, 1);

// Install the mock bridge before speech.ts registers the plugin.
type Listener = (event: Record<string, unknown>) => void;
const listeners = new Map<string, Listener>();
Object.assign(Capacitor, {
  isNativePlatform: () => true,
  PluginHeaders: [{ name: 'NeuralSpeech', methods: [
    ...['status', 'stop', 'speak'].map(name => ({ name, rtype: 'promise' })),
    { name: 'addListener' }, { name: 'removeListener' },
  ] }],
  nativePromise: async (_plugin: string, method: string) =>
    method === 'status' ? { packs: { de: { installed: true } } } : { ok: true },
  nativeCallback: (_plugin: string, method: string, { eventName }: { eventName: string }, fn: Listener) => {
    if (method === 'addListener') listeners.set(eventName, fn);
    else listeners.delete(eventName);
    return eventName;
  },
});
const { speak } = await import('../src/lib/speech');
const results: (Error | undefined)[] = [];
const outcome = await speak('Guten Tag.', 'de-DE', error => results.push(error));
assert.equal(outcome.natural, true);
assert.equal(outcome.result, 'started');
assert.equal(results.length, 0);
const finish = listeners.get('neuralEnd')!;
listeners.get('neuralError')!({ message: 'Audio output unavailable' });
finish({ reason: 'finished' });
assert.equal(results.length, 1);
assert.equal(results[0]?.message, 'Audio output unavailable');
Object.assign(Capacitor, { isNativePlatform: () => false });
let utterance: SpeechSynthesisUtterance | undefined;
const web = {
  getVoices: () => [{ name: 'Test', lang: 'de-DE', voiceURI: 'test' }],
  cancel: () => {},
  speak: (u: SpeechSynthesisUtterance) => { utterance = u; },
};
Object.assign(globalThis, { speechSynthesis: web, SpeechSynthesisUtterance: class {} });
Object.assign(window, { speechSynthesis: web });
const webResult = await speak('Guten Tag.', 'de-DE', error => results.push(error));
assert.equal(webResult.result, 'started');
assert.ok(utterance?.onerror);
utterance.onerror({ error: 'audio-hardware' } as SpeechSynthesisErrorEvent);
assert.equal(results[1]?.message, 'audio-hardware');
console.log('Release regression tests passed');
