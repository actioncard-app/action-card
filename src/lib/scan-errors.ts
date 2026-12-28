// User-facing messages that say WHICH step of a scan failed (camera, picture decoding, OCR data), so bug reports
// can tell them apart. Before, a native camera failure showed the raw browser error ("Load failed" on iOS).
import { CameraError } from './native';
import { ImageOpenError } from './image';
import type { TFn } from './i18n';

const msgOf = (e: unknown) => (e as Error)?.message ?? String(e);

/** Native camera (Take photo / Add page) failed. */
export function cameraErrorText(e: unknown, t: TFn): string {
  const msg = msgOf(e);
  if (e instanceof CameraError) {
    if (e.step === 'denied') return t('err_camera_denied');
    if (e.step === 'decode') return t('err_camera_decode', { msg });
  }
  if (/denied|permission/i.test(msg)) return t('err_camera_denied');
  return t('err_camera', { msg });
}

/** Failures while loading the OCR engine or its language data (tesseract.js worker/core/traineddata, lazy chunks). */
export function isOcrLoadError(e: unknown): boolean {
  const msg = msgOf(e);
  return /TesseractCore|traineddata|Network error while fetching|worker|wasm|dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)
    && !(e instanceof ImageOpenError);
}

/** A photo/PDF that was picked could not be turned into a card. */
export function processErrorText(e: unknown, t: TFn): string {
  if (e instanceof ImageOpenError) return t('err_image_open');
  if (isOcrLoadError(e)) return t('err_ocr_load', { msg: msgOf(e) });
  return t('err_process', { msg: msgOf(e) });
}
