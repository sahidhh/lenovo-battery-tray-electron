#!/usr/bin/env bash
# Run the packaged macOS app with --smoke and fail unless exit code 0 and ok:true in the JSON.
set -euo pipefail
APP="$(ls -d release/mac-arm64/*.app | head -n1)"
BIN="$APP/Contents/MacOS/$(ls "$APP/Contents/MacOS" | head -n1)"
OUT="$PWD/release/smoke-mac.json"
rm -f "$OUT"
set +e
"$BIN" --smoke "--smoke-out=$OUT"
code=$?
set -e
echo "exit code: $code"
test -f "$OUT" || { echo "smoke wrote no result file"; exit 1; }
cat "$OUT"
grep -q '"ok": true' "$OUT" || { echo "smoke JSON not ok"; exit 1; }
exit "$code"
