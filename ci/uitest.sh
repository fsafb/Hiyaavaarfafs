#!/bin/bash
# Runs the finger tests (UITests/) in the simulator that ci/shots.sh used and collects their result lines and pictures.
# Usage: ci/uitest.sh <build number> <folder for the results>
set -uo pipefail
OUT="$2"; mkdir -p "$OUT/screens"
UDID=$(sed -n 's/^Simulator: \([0-9A-F-]*\).*/\1/p' "$OUT/simulator.txt" | head -1)
if [ -z "$UDID" ]; then echo "FAIL no simulator to test in" | tee "$OUT/ui-test.txt"; exit 1; fi
python3 ci/serve.py ci/fixtures 8777 > /dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2> /dev/null' EXIT
xcrun simctl boot "$UDID" > /dev/null 2>&1; xcrun simctl bootstatus "$UDID" -b > /dev/null
# the simulator gets a "face" for Face ID, so the pretend purchase can be confirmed for real
xcrun simctl spawn "$UDID" notifyutil -s com.apple.BiometricKit.enrollmentChanged 1
xcrun simctl spawn "$UDID" notifyutil -p com.apple.BiometricKit.enrollmentChanged
SHOTS="$PWD/$OUT/screens"
TEST_RUNNER_HIYAA_SHOTS="$SHOTS" xcodebuild test -project Hiyaa.xcodeproj -scheme Hiyaa -configuration Debug \
  -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath dd ARCHS=arm64 CURRENT_PROJECT_VERSION="$1" > ui-test.log 2>&1
status=$?
grep -o "UIRESULT .*" ui-test.log | sed 's/^UIRESULT //' | sort -u > "$OUT/ui-test.txt"
grep -E "error:|Test Suite .* (passed|failed)|Executed [0-9]+ test|TEST (SUCCEEDED|FAILED)|BUILD (SUCCEEDED|FAILED)" ui-test.log | sort -u | head -60 >> "$OUT/ui-test.txt"
for f in "$SHOTS"/ui-*.png; do [ -f "$f" ] && sips -Z 1300 "$f" > /dev/null 2>&1; done
cat "$OUT/ui-test.txt"
if [ "$status" -ne 0 ] || ! grep -q "^PASS" "$OUT/ui-test.txt" || grep -q "^FAIL" "$OUT/ui-test.txt"; then exit 1; fi
