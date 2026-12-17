#!/bin/bash
set -eu
swiftc -parse-as-library -DTEST_WINDOW native/Capture.swift tests/OwnWindow.swift -o build/test-window
/usr/bin/time -l build/test-window window-test
