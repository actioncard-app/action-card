// Unit tests: native camera result decoding (no fetch, so the CSP cannot block it) and step-specific scan errors.
import { readFileSync } from 'node:fs';
import { dataUrlToBlob, CameraError } from '../src/lib/native';
import { cameraErrorText, processErrorText, isOcrLoadError } from '../src/lib/scan-errors';
import { ImageOpenError } from '../src/lib/image';
import { makeT } from '../src/lib/i18n';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };

// 1x1 JPEG-ish bytes
const bytes = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9];
const b64 = Buffer.from(bytes).toString('base64');
const blob = dataUrlToBlob(`data:image/jpeg;base64,${b64}`);
const got = [...new Uint8Array(await blob.arrayBuffer())];
ok('dataUrlToBlob decodes base64 JPEG bytes', JSON.stringify(got) === JSON.stringify(bytes), JSON.stringify(got));
ok('dataUrlToBlob keeps the MIME type', blob.type === 'image/jpeg', blob.type);
ok('dataUrlToBlob handles base64 with line breaks', (await dataUrlToBlob(`data:image/jpeg;base64,${b64.slice(0, 4)}\n${b64.slice(4)}`).arrayBuffer()).byteLength === bytes.length);
let threw = false; try { dataUrlToBlob('not a data url'); } catch { threw = true; }
ok('dataUrlToBlob rejects a non-data URL', threw);
threw = false; try { dataUrlToBlob('data:image/jpeg;base64,'); } catch { threw = true; }
ok('dataUrlToBlob rejects an empty result', threw);

const native = readFileSync(new URL('../src/lib/native.ts', import.meta.url), 'utf8');
ok('nativePhoto no longer uses fetch() (blocked by CSP connect-src for data: URLs)', !/fetch\(p\.dataUrl\)/.test(native) && /dataUrlToBlob\(p\.dataUrl\)/.test(native));
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const csp = /connect-src([^;"]*)/.exec(html)?.[1] ?? '';
ok('CSP connect-src still does not allow data: (fix does not loosen the policy)', !/data:/.test(csp), csp);

const t = makeT('en');
ok('camera permission denied -> settings hint', /not allowed to use the camera/.test(cameraErrorText(new CameraError('denied', 'User denied access to camera'), t)));
ok('camera result decode failed -> says the picture was taken but not loaded', /took the picture, but the app could not load it/.test(cameraErrorText(new CameraError('decode', 'camera result is empty'), t)));
ok('other camera failure -> names the camera', /^The camera could not take the picture: Camera not available/.test(cameraErrorText(new CameraError('camera', 'Camera not available while running in Simulator'), t)));
ok('plain "Load failed" is no longer shown bare', cameraErrorText(new TypeError('Load failed'), t) !== 'Load failed');
ok('picture decode error -> picture message', /could not be opened/.test(processErrorText(new ImageOpenError('cannot decode image/heic'), t)));
ok('OCR core load error -> OCR data message', /^The text recognition \(OCR\) data could not be loaded: Failed to load TesseractCore/.test(processErrorText(new Error('Failed to load TesseractCore'), t)));
ok('OCR language data network error -> OCR data message', isOcrLoadError(new Error('Network error while fetching tesseract/lang/tur.traineddata.gz. Response code: 404')));
ok('other processing error -> generic message', /^Could not process this image: toBlob failed/.test(processErrorText(new Error('toBlob failed'), t)));
for (const l of ['de', 'ar', 'zh', 'ur'] as const) ok(`camera decode message translated (${l})`, makeT(l)('err_camera_decode', { msg: 'x' }) !== t('err_camera_decode', { msg: 'x' }) && makeT(l)('err_camera_decode', { msg: 'x' }).includes('x'));

console.log(fails ? `${fails} FAILED` : 'all camera unit checks passed');
process.exit(fails ? 1 : 0);
