#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Tests the Windows app's own code with Electron for Linux, on a hidden screen, with
# private folders and no sound. It never touches the real screen, sound or screen reader.
# Usage: tests/check_web.sh ELECTRON NEW_OUTPUT_FOLDER [PART...]   (all parts run side by side)
# ELECTRON is the program from nixpkgs, the same version as in windows/build.sh.
# CXXLIB is the folder that holds libstdc++.so.6.
set -u
cd "$(dirname "$0")/.."
if [ -z "${HISTORY_ONE:-}" ]; then
  EL=$1; mkdir "$2" || exit 1; OUT=$(readlink -f "$2"); shift 2; [ $# -gt 0 ] || set -- words0 words1 words2 soak reading quiz
  A=$OUT/app; cp -r windows/app "$A"; tools/make_www.sh "$A/www"; tools/get_voices.sh linux "$A"; cp data/org.sona.History.svg "$A/icon.ico"
  for p in "$@"; do HISTORY_ONE=$p "$0" "$EL" "$OUT" > "$OUT/$p.log" 2>&1 & done; wait
  for p in "$@"; do echo "=== $p"; cat "$OUT/$p.log"; done; exit
fi
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS AT_SPI_BUS_ADDRESS PULSE_SERVER
export PART=$HISTORY_ONE OUT=$2 APPDIR=$2/app; T=$(mktemp -d /tmp/hws.XXXX)
export XDG_RUNTIME_DIR=$T/run HOME=$T/home DATA=$T/data XDG_CONFIG_HOME=$T/home/.config XDG_CACHE_HOME=$T/home/.cache XDG_DATA_HOME=$T/home/.local/share
mkdir -p "$XDG_RUNTIME_DIR" "$HOME" "$DATA"; chmod 700 "$XDG_RUNTIME_DIR"
case $PART in words0) N=181 ;; words1) N=182 ;; words2) N=183 ;; soak) N=184 ;; reading) N=185 ;; *) N=186 ;; esac     # a hidden screen of its own
case "$XDG_RUNTIME_DIR$HOME" in /tmp/*/tmp/*) ;; *) echo "UNSAFE"; exit 1 ;; esac
export NO_AT_BRIDGE=1 PULSE_SERVER=unix:/nonexistent PIPEWIRE_REMOTE=/nonexistent ALSA_CONFIG_PATH=/dev/null
export LD_LIBRARY_PATH=$APPDIR/node_modules/sherpa-onnx-linux-x64:${CXXLIB:-}
timeout 200 dbus-run-session -- xvfb-run -n $N -s "-screen 0 1100x850x24" "$1" --no-sandbox --ozone-platform=x11 --disable-gpu "$PWD/tests/web_main.js" 2>&1 | grep -v "ERROR:\|dbus\|^$\|Gtk-\|libva\|WARNING:\|ALSA lib\|to the bus"
