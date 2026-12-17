#!/bin/bash
set -eu
export PATH="$PWD/build/env/bin:$PATH"
if ! command -v cmake >/dev/null; then
  python3 -m venv build/env
  build/env/bin/pip install cmake
fi
export CFLAGS="-ffile-prefix-map=$PWD=."
export CXXFLAGS="$CFLAGS"
cmake -S native -B build/cmake -DCMAKE_BUILD_TYPE=Release
cmake --build build/cmake --target infer -j 5
