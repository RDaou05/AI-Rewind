#!/bin/bash
set -euo pipefail
version="$(node -p "require('./package.json').version")"
bundle="${1:-dist/$version/AIRewind-darwin-arm64/AIRewind.app}"
resources="$bundle/Contents/Resources"
codesign --verify --deep --strict "$bundle"
name="$(plutil -extract CFBundleName raw "$bundle/Contents/Info.plist")"
test -x "$bundle/Contents/Frameworks/$name Helper.app/Contents/MacOS/$name Helper"
test -x "$bundle/Contents/Frameworks/$name Helper (Renderer).app/Contents/MacOS/$name Helper (Renderer)"
node_modules/.bin/asar list "$resources/app.asar"
node_modules/.bin/electron-fuses read --app "$bundle"
"$resources/engine/capture" list | node -e 'const d=JSON.parse(require("fs").readFileSync(0)); if(!d.length) process.exit(1);console.log("Detected displays:",d.length)'
if [[ "${ISOLATED_SMOKE:-0}" == 1 ]]; then
  REWIND_TEST_RESOURCES="$(cd "$resources" && pwd)" npm run smoke
  exit
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
for pass in 1 2; do
  "$bundle/Contents/MacOS/AIRewind" --verify-startup --user-data-dir="$tmp" > "$tmp/run.log" 2>&1 &
  pid=$!
  for ((i=0; i<240; i++)); do
    if grep -q 'AI Rewind timeline ready' "$tmp/run.log"; then break; fi
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 0.25
  done
  cat "$tmp/run.log"
  kill -0 "$pid"
  ps -p "$pid" -o pid,rss,%cpu,etime
  if lsof -nP -a -p "$pid" -i; then echo "Unexpected open socket"; kill "$pid"; exit 1; fi
  if ! grep -q 'AI Rewind timeline ready' "$tmp/run.log" || [[ ! -s "$tmp/Private/history.sqlite" ]] || ! pgrep -P "$pid" -f 'Helper \(Renderer\)' >/dev/null; then
    echo "Test launch failed to open the temporary vault or renderer"
    kill -KILL "$pid" 2>/dev/null || true
    exit 1
  fi
  sleep 2
  kill -TERM "$pid"
  wait "$pid" || [[ $? == 143 ]]
  if grep -q 'startup failed' "$tmp/run.log"; then exit 1; fi
  test -s "$tmp/Private/history.sqlite"
  test -s "$tmp/Private/key.vault"
  test "$(sqlite3 "$tmp/Private/history.sqlite" 'select count(*) from moments')" = "0"
done
"$resources/engine/capture" selftest > /dev/null
echo 'apple harvest' | "$resources/engine/infer" embed "$resources/engine/minilm.gguf" 2 2>/dev/null | node -e 'const v=JSON.parse(require("fs").readFileSync(0)); if(v.length!==384)process.exit(1)'
echo 'PASS bundle launch, restart, native OCR and embedding'
