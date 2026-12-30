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

python3 ci/serve.py ci/fixtures 8777 > /dev/null 2>&1 &     # the small test website (pages, videos in pieces) for the browser checks
SERVER=$!
trap 'kill $SERVER 2> /dev/null' EXIT
SITE=http://localhost:8777/

DATA=""     # the app's own folder inside the simulator, known once the app is installed
shot() {   # shot <name> <longest wait in seconds> [extra launch arguments]. The app says when the screen is up.
  local name=$1 max=$2 t0=$SECONDS ready=no; shift 2
  xcrun simctl terminate "$UDID" $ID > /dev/null 2>&1
  [ -n "$DATA" ] && rm -f "$DATA/Library/Caches/ready.txt"
  xcrun simctl launch "$UDID" $ID "$@" -screen "$name" > /dev/null || echo "launch failed: $name" >> "$OUT/simulator.txt"
  local t1=$SECONDS
  while [ $((SECONDS - t1)) -lt "$max" ]; do
    [ -z "$DATA" ] && DATA=$(xcrun simctl get_app_container "$UDID" $ID data 2> /dev/null)
    if [ -n "$DATA" ] && [ -f "$DATA/Library/Caches/ready.txt" ]; then ready=yes; break; fi
    sleep 1
  done
  local waited=$((SECONDS - t1))
  sleep 2                                                   # let the animations finish
  xcrun simctl io "$UDID" screenshot "$OUT/screens/$name.png" > /dev/null 2>&1
  sips -Z 1300 "$OUT/screens/$name.png" > /dev/null 2>&1    # smaller pictures keep the results branch light
  echo "$name: ready $ready after $waited s (start took $((t1 - t0)) s)" >> "$OUT/simulator.txt"
}

shot empty 90                                   # first start is slow, and there are no videos yet
shot videos 90 -uitest                          # -uitest adds the two sample clips
for s in select add sort downloads item player-plain player player-menu player-boost player-checkpoints player-clean player-blur player-lock queue settings intro; do
  shot "$s" 60 -uitest
done
shot selftest 150 -uitest
shot x-live 60 -uitest                          # after the self-test, so "already saved" shows
shot folders 60 -uitest                         # from here on the screens really change the saved videos
shot trash 60 -uitest
shot deleted 60 -uitest
shot b-start 60 -uitest                         # the browser: start page first, then a real page from the test website
for s in b-web b-small b-menu b-search; do
  shot "$s" 60 -uitest -site "${SITE}page.html"
done
shot selftest-web 480 -uitest -site "$SITE"     # compiling the big blocking lists for the first time takes a while
for s in b-tabs b-settings b-history; do
  shot "$s" 60 -uitest -site "${SITE}tapped.html"
done
for s in p-offer p-pay p-fail p-done p-active p-lock p-ended p-trim p-speed; do     # the pretend Premium
  shot "$s" 60 -uitest
done

DATA=$(xcrun simctl get_app_container "$UDID" $ID data)
cp "$DATA/Library/Caches/selftest.txt" "$OUT/selftest.txt" 2>/dev/null || echo "FAIL the self-test wrote no result" > "$OUT/selftest.txt"
cp "$DATA/Library/Caches/selftest-web.txt" "$OUT/selftest-web.txt" 2>/dev/null || echo "FAIL the browser self-test wrote no result" > "$OUT/selftest-web.txt"
xcrun simctl shutdown "$UDID" > /dev/null 2>&1
cat "$OUT/selftest.txt" "$OUT/selftest-web.txt"
cp "$DATA/Library/Caches/problem.txt" "$OUT/problem.txt" 2> /dev/null && cat "$OUT/problem.txt"
if grep -q "^FAIL" "$OUT/selftest.txt" "$OUT/selftest-web.txt" || grep -q "ready no" "$OUT/simulator.txt"; then exit 1; fi
