#!/usr/bin/env bash
# Tests the built app on a hidden screen, with private folders. It never touches the
# real screen, sound or screen reader.
# Usage: tests/check.sh BUILT_APP OUTPUT_FOLDER [PART...]   (all parts run side by side)
set -u
if [ $# -ne 3 ]; then
  APP=$1; OUT=$2; shift 2; [ $# -gt 0 ] || set -- pages words0 words1 words2 soak reading quiz close
  mkdir -p "$OUT"; for p in "$@"; do "$0" "$APP" "$OUT" "$p" > "$OUT/$p.log" 2>&1 & done; wait
  for p in "$@"; do echo "=== $p"; grep -v "dbus-daemon\|atk-bridge\|connection to the bus" "$OUT/$p.log"; done; exit
fi
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS AT_SPI_BUS_ADDRESS PULSE_SERVER
APP=$(readlink -f "$1"); OUT=$(readlink -f "$2"); PART=$3
T=$(mktemp -d /tmp/hws.XXXX)
export XDG_RUNTIME_DIR=$T/run
export HOME=$T/home
export XDG_CONFIG_HOME=$T/home/.config
export XDG_CACHE_HOME=$T/home/.cache
export XDG_DATA_HOME=$T/home/.local/share
mkdir -p "$XDG_RUNTIME_DIR" "$HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_DATA_HOME"; chmod 700 "$XDG_RUNTIME_DIR"
case "$XDG_RUNTIME_DIR$HOME" in /tmp/*/tmp/*) ;; *) echo "UNSAFE"; exit 1 ;; esac
case $PART in pages) N=171 ;; reading) N=172 ;; quiz) N=173 ;; soak) N=175 ;; words0) N=176 ;; words1) N=177 ;; words2) N=178 ;; *) N=174 ;; esac     # a hidden screen of its own
export NO_AT_BRIDGE=1 GDK_BACKEND=x11 APP OUT
if [ "${PART%?}" = words ]; then
  HISTORY_SILENT=1 HISTORY_SELFTEST=words HISTORY_PART=${PART#words} timeout 300 dbus-run-session -- xvfb-run -n $N "$APP/bin/history-with-sona" 2>&1 | tail -15; exit
fi
if [ "$PART" = soak ]; then     # thousands of pieces, one after the other, without sound
  export HISTORY_VOICE_LOG=$OUT/soak-said.txt; rm -f "$HISTORY_VOICE_LOG"
  HISTORY_ESPEAK=1 HISTORY_FAKE_AUDIO=fast HISTORY_SELFTEST=soak timeout 120 dbus-run-session -- xvfb-run -n $N "$APP/bin/history-with-sona" 2>&1 | grep -v "atk-bridge" | tail -15; exit
fi
if [ "$PART" = pages ]; then
  HISTORY_SILENT=1 HISTORY_SELFTEST=1 timeout 300 dbus-run-session -- xvfb-run -n $N "$APP/bin/history-with-sona" 2>&1 | tail -15; exit
fi
export PART HISTORY_FAKE_AUDIO=1 HISTORY_VOICE_LOG=$OUT/$PART-said.txt; rm -f "$HISTORY_VOICE_LOG"
cat > "$T/drive.sh" <<'SH'
[ -n "${DISPLAY:-}" ] && [ "$DISPLAY" != ":0" ] || exit 1
"$APP/bin/history-with-sona" 2>"$OUT/$PART-errors.txt" & P=$!
for i in $(seq 40); do grep -q . "$HISTORY_VOICE_LOG" 2>/dev/null && break; sleep 0.5; done     # the voices are ready
k() { for x in "$@"; do xdotool key "$x"; sleep 0.7; done; }
shot() { sleep 0.5; import -window root "$OUT/$1.png"; }
note() { echo "-- $1" >> "$HISTORY_VOICE_LOG"; }
xdotool search --name "History With Sona" windowfocus; sleep 0.5
k Return; xdotool type --delay 40 "Pat"; k Tab Tab Tab Return; sleep 2; shot level-$PART
[ $PART = quiz ] && k Tab Tab Tab Tab Tab     # sixth grade; the others stay in first grade
k Return; sleep 1
case $PART in
reading) shot courses; k Return; shot course; k Return; sleep 12; shot textbook; note "F6 pause"; k F6; sleep 3; note "F6 go on"; k F6; sleep 4; note F8; k F8; sleep 4; note F7; k F7; sleep 4; note "Escape twice"; k Escape Escape; sleep 3 ;;
quiz) k ctrl+3; shot study; k Return Tab Return; sleep 9; shot question; note "answer 2"; k 2; sleep 5; shot answer; k ctrl+6; sleep 3; shot settings ;;
close) k ctrl+s; sleep 3; shot saved; k ctrl+5; sleep 4; shot account ;;
esac
kill -0 $P && echo "still running: good"; xdotool key ctrl+q; sleep 2
kill -0 $P 2>/dev/null && { echo "DID NOT CLOSE"; kill $P; }; wait $P; echo "ended with $?"
SH
dbus-run-session -- xvfb-run -n $N -s "-screen 0 1100x850x24" bash "$T/drive.sh"
echo "saved: $(tr -d '\n ' < "$XDG_CONFIG_HOME/history-with-sona/learners.json" | head -c 60)"
grep -v -i "at-spi\|dbind\|dconf\|atk-bridge\|^$" "$OUT/$PART-errors.txt" | head -20
