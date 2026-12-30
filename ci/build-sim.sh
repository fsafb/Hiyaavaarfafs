#!/bin/bash
# Makes the Xcode project and builds the app for the iPhone simulator. Usage: ci/build-sim.sh <build number>
set -uo pipefail
mkdir -p results
python3 ci/blocklist.py lists 2>&1 | tee results/blocklist.txt || true      # fresh ad and cookie lists; without them the built-in ones still block
brew list xcodegen > /dev/null 2>&1 || brew install xcodegen
xcodegen generate 2>&1 | tee results/xcodegen.txt
xcodebuild -project Hiyaa.xcodeproj -scheme Hiyaa -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath dd ARCHS=arm64 \
  CURRENT_PROJECT_VERSION="$1" build > sim-build.log 2>&1
status=$?
grep -E "error|warning: |BUILD (SUCCEEDED|FAILED)" sim-build.log | sort -u | head -200 > results/sim-build.txt
exit $status
