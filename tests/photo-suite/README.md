# Phone photo accuracy

Run from the repository root with Node 22+, Python 3.10+, Pillow, NumPy, and the browser installations used by `tests/browser.mjs`. For HEIC output use macOS `sips` or Linux `heif-enc` with HEVC support. When Linux lacks the encoder plugin, install `pillow-heif` alongside Pillow.

```sh
npm ci
npm run photo-suite:generate
npm run photo-suite:degrade
npm run build
npm run photo-suite:web
npm run photo-suite:score -- --report test-results/photo-suite.md
```

Use `ENGINE=webkit` or `--engines=chromium,webkit` to select engines. Chromium defaults to `/usr/bin/google-chrome` and accepts `CHROME_PATH`. A quick run with `npm run photo-suite:web -- --limit=3 --engines=chromium` includes the three page-flow checks and the first clean control. The limit applies to letters. A limited run replaces the selected engine’s previous results. Scoring reads all available engine files and labels limited runs. Without `--report` it writes to `/workspace/qa/letterscan/photo-suite-2026-12-29.md`.

Use a root-path build with AI and Pro disabled. Each scan selects the known reading language and English card wording. This isolates OCR and extraction from automatic language selection. Clean controls exercise the warning dialog separately. An unexpected page warning on a genuine continuation is recorded before choosing Add anyway to examine the combined card. Accuracy misses are reported without failing the command. Missing scans and infrastructure errors return a nonzero exit code.

The print fallback uses the same wording and different typography. Synthetic rows contain language, type, ISO date, appointment time, amount with currency, direction and text, separated by pipes. A tilde breaks lines and a double slash starts another page. Credit notes and zero balances are utility bills. Polish and Turkish have OCR support only, so the scorer omits type, direction and action for them.

The iOS workflow injects a test entry point into a separate build, stages HEICs and clean controls in the installed app’s Documents directory, and submits files to the app’s existing inputs. The app performs HEIC normalization, photo checks, Vision recognition with its usual Tesseract fallback, and extraction. Per-scan OCR logs distinguish the engines. The simulator run fails if no degraded page used Vision. The workflow rebuilds the normal web app for the Chromium smoke test.

Run `node tests/photo-suite/suite.test.mjs` for the corpus, flow and scoring tests. Those tests use temporary example results and do not measure OCR accuracy.
