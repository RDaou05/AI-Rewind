#!/bin/bash
set -eu
export PATH="$PWD/build/env/bin:$PATH"
if ! command -v cmake >/dev/null; then
  if [[ "${OFFLINE_BUILD:-0}" == 1 ]]; then echo "Missing local CMake"; exit 1; fi
  python3 -m venv build/env
  build/env/bin/pip install cmake
fi
export CFLAGS="-ffile-prefix-map=$PWD=."
export CXXFLAGS="$CFLAGS"
cmake -S native -B build/cmake -DCMAKE_BUILD_TYPE=Release
cmake --build build/cmake --target infer -j 5
