#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Build the Windows version on Linux:
#   nix-shell -p curl unzip zip nsis librsvg imagemagick python3 gnutar bzip2 --run windows/build.sh
# Makes windows/build/HistoryWithSona-Setup.exe and HistoryWithSona-Windows.zip
set -euo pipefail
cd "$(dirname "$0")"
EV=45.4.1   # Electron version
URL=https://github.com/electron/electron/releases/download/v$EV
ZIP=electron-v$EV-win32-x64.zip
VERSION=$(sed -n 's/.*"version": "\([^"]*\)".*/\1/p' app/package.json)
mkdir -p cache; rm -rf build; mkdir -p build/HistoryWithSona
[ -f cache/$ZIP ] || { curl -fL --retry 3 -o cache/$ZIP.part $URL/$ZIP; mv cache/$ZIP.part cache/$ZIP; }
curl -fsSL -o cache/SHASUMS256.txt $URL/SHASUMS256.txt
(cd cache && grep -F "*$ZIP" SHASUMS256.txt | sha256sum -c -)
D=build/HistoryWithSona; A=$D/resources/app
unzip -q cache/$ZIP -d $D
mv $D/electron.exe $D/HistoryWithSona.exe
mv $D/LICENSE $D/LICENSE.electron.txt
rm -f $D/resources/default_app.asar
cp ../LICENSE $D/LICENSE-HISTORY-WITH-SONA.txt; cp ../VOICES.md $D/VOICES.txt
cp -r app $A
../tools/make_www.sh $A/www
../tools/get_voices.sh windows $A
rsvg-convert -w 256 -h 256 ../data/org.sona.History.svg -o build/icon.png
magick build/icon.png -define icon:auto-resize=256,64,48,32,16 $A/icon.ico
# Nothing may be missing.
for f in main.js www/index.html www/app.js www/courses.js icon.ico voices/cristy/voice.onnx voices/marshall/voice.onnx voices/espeak-ng-data/en_dict node_modules/sherpa-onnx-win-x64/sherpa-onnx.node; do [ -s "$A/$f" ] || { echo "MISSING: $f"; exit 1; }; done
(cd build && zip -qr6 HistoryWithSona-Windows.zip HistoryWithSona) &
makensis -V2 -DSRC=build/HistoryWithSona -DOUT=build/HistoryWithSona-Setup.exe -DVERSION=$VERSION -NOCD installer.nsi
wait $!
ls -l build
