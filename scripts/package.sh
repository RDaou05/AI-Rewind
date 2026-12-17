#!/bin/bash
set -euo pipefail
bash scripts/prepare.sh
version="$(node -p "require('./package.json').version")"
base="AI-Rewind-$version-mac-arm64"
# Clean staging directories and an explicit list prevent inclusion of local data.
stage="$(mktemp -d "$PWD/build/stage.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
src="$stage/source"
engine="$stage/engine"
mkdir -p "$src/app/ui" "$engine/licenses" dist
cp app/{jobs,lamp,main,policy,preload,recall,recorder,vault}.cjs "$src/app/"
cp app/ui/{index.html,lamp.html,style.css,view.js,icons.js,first.svg,mark.svg,dm-sans.woff2,newsreader.woff2,trayTemplate.png,trayTemplate@2x.png} "$src/app/ui/"
node -e 'const {name,version,main,productName,description}=require("./package.json");process.stdout.write(JSON.stringify({name,version,main,productName:productName.replaceAll(" ",""),description}))' > "$src/package.json"
cp build/{capture,infer,qwen.gguf,minilm.gguf} "$engine/"
cp build/licenses/{dm-sans,newsreader,lucide}.txt build/apache.txt THIRD_PARTY.md "$engine/licenses/"
cp build/llama.cpp-b13397/LICENSE "$engine/licenses/llama.txt"
cp node_modules/electron/dist/LICENSE "$engine/licenses/electron.txt"
cp node_modules/electron/dist/LICENSES.chromium.html "$engine/licenses/"
packagerArgs=(--platform=darwin --arch=arm64)
if [[ "${OFFLINE_BUILD:-0}" == 1 ]]; then
  archive="electron-v$(node -p 'require("electron/package.json").version')-darwin-arm64.zip"
  checksum="$(node -p 'require("./node_modules/electron/checksums.json")[process.argv[1]]' "$archive")"
  echo "$checksum  ${ELECTRON_ZIP_DIR:?Set ELECTRON_ZIP_DIR to your cached Electron archive directory}/$archive" | shasum -a 256 -c -
  packagerArgs+=("--electron-zip-dir=$ELECTRON_ZIP_DIR")
fi
node_modules/.bin/electron-packager "$src" "AIRewind" "${packagerArgs[@]}" --overwrite --out="dist/$version" \
  --app-bundle-id=com.rdaou05.airewind --app-category-type=public.app-category.productivity \
  --icon=build/AIRewind.icns --extend-info=scripts/info.plist --asar --no-prune \
  --extra-resource="$engine" --electron-version="$(node -p 'require("electron/package.json").version')"
bundle="dist/$version/AIRewind-darwin-arm64/AIRewind.app"
# A dedicated production name keeps the Keychain service and app data
# separate from development builds. Keep this stable across releases.
node scripts/harden.cjs "$bundle"
codesign --force --deep --sign - --timestamp=none "$bundle"
codesign --verify --deep --strict --verbose=2 "$bundle"
if LC_ALL=C grep -arlF "$HOME/" "$bundle/Contents/Resources/engine" "$bundle/Contents/Resources/app.asar"; then
  echo "Unexpected local path in distribution"; exit 1
fi
if [[ "${VERIFY_BUNDLE:-0}" == "1" ]]; then bash scripts/check-bundle.sh "$bundle"; fi
mkdir "$stage/disk"
ditto --noextattr --noqtn "$bundle" "$stage/disk/AI Rewind.app"
ln -s /Applications "$stage/disk/Applications"
hdiutil create -ov -format UDZO -volname 'AI Rewind' -srcfolder "$stage/disk" "dist/$base.dmg"
hdiutil verify "dist/$base.dmg"
cd dist
shasum -a 256 "$base.dmg" > SHA256SUMS.txt
