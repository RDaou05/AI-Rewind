#!/bin/bash
set -eu
swiftc -parse-as-library -DTEST_DISPLAYS native/Capture.swift tests/Displays.swift -o build/test-displays
/usr/bin/time -l build/test-displays display-test
