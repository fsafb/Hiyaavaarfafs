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
shot b-engine 60 -uitest
for s in b-web b-small b-menu b-search; do
  shot "$s" 60 -uitest -site "${SITE}page.html"
done
shot selftest-web 480 -uitest -site "$SITE"     # compiling the big blocking lists for the first time takes a while
for s in b-tabs b-settings b-icon b-history b-histmenu; do
  shot "$s" 60 -uitest -site "${SITE}tapped.html"
done
shot b-which 60 -uitest -site "${SITE}two.html"      # two videos on one page: the list with a still of each
# A short film of the tab animation (the page flies into its little window and back), to be looked at frame by frame.
xcrun simctl terminate "$UDID" $ID > /dev/null 2>&1
rm -f "$DATA/Library/Caches/ready.txt"
set -m                                                      # a job of its own, so it hears the "stop" signal below
xcrun simctl io "$UDID" recordVideo --codec=h264 --force "$OUT/tabs.mov" > "$OUT/film.txt" 2>&1 &
FILM=$!
set +m
sleep 3
xcrun simctl launch "$UDID" $ID -uitest -site "${SITE}page.html" -screen b-film > /dev/null
for i in $(seq 1 60); do [ -f "$DATA/Library/Caches/ready.txt" ] && break; sleep 1; done
sleep 1
kill -INT $FILM 2> /dev/null                                # "stop": the recorder then finishes its file
for i in $(seq 1 20); do kill -0 $FILM 2> /dev/null || break; sleep 1; done
kill -KILL $FILM 2> /dev/null                               # it did not stop by itself; the build must not hang on it
echo "film: $(ls -l "$OUT/tabs.mov" 2> /dev/null | awk '{print $5}') bytes, app ready: $([ -f "$DATA/Library/Caches/ready.txt" ] && echo yes || echo no)" >> "$OUT/simulator.txt"
for s in p-offer p-pay p-paid p-fail p-done p-active p-lock p-ended p-trim p-trim-2 p-trim-3 p-speed; do     # the pretend Premium
  shot "$s" 60 -uitest
done

DATA=$(xcrun simctl get_app_container "$UDID" $ID data)
cp "$DATA/Library/Caches/selftest.txt" "$OUT/selftest.txt" 2>/dev/null || echo "FAIL the self-test wrote no result" > "$OUT/selftest.txt"
cp "$DATA/Library/Caches/selftest-web.txt" "$OUT/selftest-web.txt" 2>/dev/null || echo "FAIL the browser self-test wrote no result" > "$OUT/selftest-web.txt"
cp "$DATA/Library/Caches/problem.txt" "$OUT/problem.txt" 2> /dev/null

# Updating over the build that is on the phone (0.2, build 8): its saved list has the older format, without folders.
# A fresh copy of the app gets such a list and an old copy of the pages before its first start; then it must open the
# old video, be able to change it (move it into a folder) and have replaced the old pages.
xcrun simctl terminate "$UDID" $ID > /dev/null 2>&1
xcrun simctl uninstall "$UDID" $ID
xcrun simctl install "$UDID" "$APP"
NEW=$(xcrun simctl get_app_container "$UDID" $ID data)
OLD="$NEW/Library/Application Support/Hiyaa"
mkdir -p "$OLD/videos" "$OLD/thumbs" "$OLD/web"
cp ci/fixtures/clip.mp4 "$OLD/videos/old-one.mp4"
echo '[{"id":"old-one","name":"saved by build 8","file":"old-one.mp4","size":73751,"duration":3,"width":320,"height":180,"added":1798600000,"hasThumb":false,"source":"x:123:0"}]' > "$OLD/index.json"
echo "0.2 (8)" > "$OLD/web/build.txt"; echo "old page" > "$OLD/web/index.html"
xcrun simctl launch "$UDID" $ID -screen folders > /dev/null
for i in $(seq 1 90); do [ -f "$NEW/Library/Caches/ready.txt" ] && break; sleep 1; done
sleep 2
xcrun simctl io "$UDID" screenshot "$OUT/screens/update.png" > /dev/null 2>&1
sips -Z 1300 "$OUT/screens/update.png" > /dev/null 2>&1
if [ -f "$NEW/Library/Caches/ready.txt" ] && grep -q '"folder":"Study"' "$OLD/index.json" && grep -q '"old-one"' "$OLD/index.json" \
   && [ -f "$OLD/videos/old-one.mp4" ] && ! grep -q "old page" "$OLD/web/index.html"; then
  echo "PASS an update over the older build keeps its video, can change it, and replaces the old pages" > "$OUT/update.txt"
else
  { echo "FAIL the update over the older build did not go as expected"; cat "$OLD/index.json"; ls "$OLD" "$OLD/videos"; head -c 200 "$OLD/web/index.html"; } > "$OUT/update.txt" 2>&1
fi

xcrun simctl shutdown "$UDID" > /dev/null 2>&1
cat "$OUT/selftest.txt" "$OUT/selftest-web.txt" "$OUT/update.txt"
[ -f "$OUT/problem.txt" ] && cat "$OUT/problem.txt"
if grep -q "^FAIL" "$OUT/selftest.txt" "$OUT/selftest-web.txt" "$OUT/update.txt" || grep -q "ready no" "$OUT/simulator.txt"; then exit 1; fi
