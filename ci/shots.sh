#!/bin/bash
# Starts the app in an iPhone simulator, opens each test screen and saves a picture of it.
# Usage: ci/shots.sh <path to Hiyaa.app> <folder for the results>
set -uo pipefail
APP="$1"; OUT="$2"; ID=app.hiyaa.Hiyaa
mkdir -p "$OUT/screens"

if [ -n "${SIM_UDID:-}" ]; then
  UDID="$SIM_UDID $(xcrun simctl list devices | grep "$SIM_UDID" | head -1 | xargs)"      # a simulator the build chose
else
  UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
best = None
for runtime, devices in sorted(json.load(sys.stdin)["devices"].items()):       # the newest iOS comes last
    if "iOS" not in runtime: continue
    phones = [d for d in devices if d["name"].startswith("iPhone") and "SE" not in d["name"]]
    plain = [d for d in phones if "Max" not in d["name"] and "Plus" not in d["name"]]
    if phones: best = (plain or phones)[0], runtime
if best: print(best[0]["udid"], best[0]["name"], best[1].split(".")[-1])')
fi
if [ -z "$UDID" ]; then echo "No iPhone simulator found on this machine" | tee "$OUT/simulator.txt"; exit 1; fi
echo "Simulator: $UDID" | tee "$OUT/simulator.txt"
UDID=${UDID%% *}

xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b > /dev/null
echo "boot: $SECONDS s" >> "$OUT/simulator.txt"
xcrun simctl install "$UDID" "$APP" || { echo "install failed" >> "$OUT/simulator.txt"; exit 1; }

shot() {   # shot <name> <seconds to wait> [extra launch arguments]
  local name=$1 wait=$2 t0=$SECONDS; shift 2
  xcrun simctl terminate "$UDID" $ID > /dev/null 2>&1; local t1=$SECONDS
  xcrun simctl launch "$UDID" $ID "$@" > /dev/null || echo "launch failed: $name" >> "$OUT/simulator.txt"; local t2=$SECONDS
  sleep "$wait"
  xcrun simctl io "$UDID" screenshot "$OUT/screens/$name.png" > /dev/null 2>&1
  sips -Z 1300 "$OUT/screens/$name.png" > /dev/null 2>&1    # smaller pictures keep the results branch light
  echo "$name: stop $((t1 - t0)) s, start $((t2 - t1)) s, wait $wait s, picture $((SECONDS - t2 - wait)) s" >> "$OUT/simulator.txt"
}

shot empty 20                                   # first start is slow, and there are no videos yet
shot videos 12 -uitest                          # -uitest adds the two sample clips
for s in select add sort downloads trash player-plain player player-menu player-boost player-checkpoints player-clean player-blur player-lock queue settings; do
  shot "$s" 7 -uitest -screen "$s"
done
shot selftest 60 -uitest -screen selftest
shot x-live 14 -uitest -screen x-live           # after the self-test, so "already saved" shows
shot deleted 6 -uitest -screen deleted          # last, because it really moves a video to the trash

DATA=$(xcrun simctl get_app_container "$UDID" $ID data)
cp "$DATA/Library/Caches/selftest.txt" "$OUT/selftest.txt" 2>/dev/null || echo "FAIL the self-test wrote no result" > "$OUT/selftest.txt"
xcrun simctl shutdown "$UDID" > /dev/null 2>&1
cat "$OUT/selftest.txt"
if grep -q "^FAIL" "$OUT/selftest.txt"; then exit 1; fi
