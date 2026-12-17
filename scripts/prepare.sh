#!/bin/bash
set -euo pipefail
[[ "$(uname -sm)" = "Darwin arm64" ]] || { echo "Requires Apple Silicon macOS"; exit 1; }
mkdir -p build
if [[ "${OFFLINE_BUILD:-0}" == 1 ]]; then
  test -x node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
else
  node node_modules/electron/install.js
fi
fetch_verified(){
  if [[ ! -f "build/$1" ]]; then
    if [[ "${OFFLINE_BUILD:-0}" == 1 ]]; then echo "Missing cached file $1"; exit 1; fi
    curl -fLsS --retry 3 "$2" -o "build/$1.part"
    mv "build/$1.part" "build/$1"
  fi
  echo "$3  build/$1" | shasum -a 256 -c -
}
fetch_verified qwen.gguf https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf 9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031
fetch_verified minilm.gguf https://huggingface.co/second-state/All-MiniLM-L6-v2-Embedding-GGUF/resolve/544f204f2eaa2d71361ffc74d6df7170285b286a/all-MiniLM-L6-v2-ggml-model-f16.gguf 797b70c4edf85907fe0a49eb85811256f65fa0f7bf52166b147fd16be2be4662
fetch_verified apache.txt https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/LICENSE 5de36594c10839788a8c589443a8ef9d8b8d17c65a1b5807206ae037fc36c6bd
fetch_verified src.tar.gz https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/b13397 dbe13fd34b89ff50bd2ec46c016a704f058041fb03e0247a087c9f517597f846
tar xzf build/src.tar.gz -C build
bash scripts/compile.sh
cp build/cmake/infer build/infer
bash scripts/native.sh
node scripts/assets.cjs
iconutil -c icns build/AIRewind.iconset
