#!/usr/bin/env bash
set -euo pipefail
app=build/dd/Build/Products/Debug-iphonesimulator/App.app
bundle=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")
device=$(xcrun simctl list devices available -j | python3 -c '
import sys, json
devices = json.load(sys.stdin)["devices"]
print(next(d["udid"] for runtime in reversed(list(devices)) if ".iOS-" in runtime
           for d in devices[runtime] if d["name"].startswith("iPhone")))')

xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
docs="$(xcrun simctl get_app_container "$device" "$bundle" data)/Documents"
mkdir -p "$docs" test-results
cp -R test-docs/photo-suite/{heic,clean} "$docs/"
xcrun simctl launch "$device" "$bundle"
for ((i=0; i<1200; i++)); do
  if [[ -f "$docs/suite.error" ]]; then cat "$docs/suite.error"; exit 1; fi
  if [[ -f "$docs/suite.done" ]]; then
    cp "$docs/photo-suite-ios.json" test-results/
    node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { jobs } from './tests/photo-suite/common.mjs';
const { rows } = JSON.parse(readFileSync('test-results/photo-suite-ios.json'));
const expected = jobs(JSON.parse(readFileSync('test-docs/photo-suite/expected.json')));
if (rows.length !== expected.length) throw Error('Incomplete suite');
if (!rows.some(r => r.kind === 'photo' && r.ocrLog.some(s => s.startsWith('[ocr] Apple Vision,')))) {
  throw Error('No successful Vision OCR calls. Check plugin registration and Simulator runtime.');
}
JS
    exit 0
  fi
  if ((i % 30 == 0)) && [[ -s "$docs/photo-suite-ios.json" ]]; then
    cp "$docs/photo-suite-ios.json" test-results/
    node -e 'console.log(require("./test-results/photo-suite-ios.json").rows.length, "scans complete")' || true
  fi
  sleep 1
done
echo 'Simulator did not finish in 20 minutes' >&2
exit 1
