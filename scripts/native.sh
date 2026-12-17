#!/bin/bash
set -eu
swiftc -parse-as-library -O -target arm64-apple-macos14.2 -file-prefix-map "$PWD=." native/Capture.swift -o build/capture
