import './promise-with-resolvers';
// PDF.js also imports this entry on the main thread if worker startup fails.
// @ts-expect-error PDF.js ships no declarations for the worker entry.
export { WorkerMessageHandler } from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
