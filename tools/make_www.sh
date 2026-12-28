#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Puts the screens and all the courses together, for Windows and Android.
# Usage: tools/make_www.sh OUTPUT_FOLDER
set -euo pipefail
mkdir -p "$1"; OUT=$(cd "$1" && pwd); cd "$(dirname "$0")/.."; cp www/* "$OUT/"
python3 - "$OUT" <<'PY'
import glob, json, sys
texts = [open(f, encoding="utf-8").read() for f in sorted(glob.glob("content/*.txt"))]
open(sys.argv[1] + "/courses.js", "w", encoding="utf-8").write("var CONTENT_FILES = " + json.dumps(texts, ensure_ascii=False) + ";\n")
PY
