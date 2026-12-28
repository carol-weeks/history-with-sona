// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests the Android app in an emulator that is already running, by talking to its page.
// (Emulators with a "google_apis" system let tests do that; real phones do not.)
// PAGE_PORT=9377 tests the Windows app instead, begun with --remote-debugging-port=9377.
// Usage: ADB=path/to/adb node tests/check_android.js SERIAL OUTPUT_FOLDER words0|words1|words2|soak|voices|state
"use strict";
const { execFileSync } = require("child_process"), fs = require("fs"), path = require("path");
const [serial, out, part] = process.argv.slice(2), APP = "com.sonagroop.historywithsona";
const adb = (...a) => execFileSync(process.env.ADB || "adb", ["-s", serial, ...a], { encoding: "utf8" }).trim(), wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const port = process.env.PAGE_PORT || adb("forward", "tcp:0", "localabstract:webview_devtools_remote_" + adb("shell", "pidof", APP));
  const page = (await (await fetch("http://127.0.0.1:" + port + "/json")).json()).find(p => p.type === "page"), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  let n = 0; const open = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); if (open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); } };
  const js = async c => { const d = await new Promise(r => { open.set(++n, r); ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression: c, awaitPromise: true, returnByValue: true, userGesture: true } })); }); if (d.result.exceptionDetails) throw new Error(JSON.stringify(d.result.exceptionDetails.exception || d.result).slice(0, 500)); return d.result.result.value; };
  if (part.startsWith("words") || part === "soak") {
    await js(fs.readFileSync(path.join(__dirname, "web_words.js"), "utf8") + "\n1");
    if (part === "soak") console.log(await js("soakTest(" + (process.env.SOAK || 50000) + ")"));
    else { await js("window.SILENT = true; 1"); console.log(await js("wordsTest(" + part.slice(5) + ")")); await js("window.SILENT = false; 1"); }
  } else if (part === "voices") {       // (only on Android) how fast are the voices, and what do they say?
    const L = JSON.parse(fs.readFileSync(process.env.SAY, "utf8")).slice(0, 16);
    for (let i = 0; i < L.length; i++) {
      const r = await js("new Promise(r => { const t = performance.now(); theApp.voices.make(" + JSON.stringify(L[i][0]) + "," + JSON.stringify(L[i][1]) + ", async url => { const took = performance.now() - t; if (!url) { r(null); return; } const b = new Uint8Array(await (await fetch(url)).arrayBuffer()); theApp.voices.free(url); let s = ''; for (let k = 0; k < b.length; k += 8192) s += String.fromCharCode(...b.subarray(k, k + 8192)); r([took, btoa(s)]); }); })");
      if (!r) { console.log("NO VOICE for " + L[i][1]); continue; }
      const wav = Buffer.from(r[1], "base64"), name = "phone-" + String(i).padStart(2, "0"); fs.writeFileSync(out + "/" + name + ".wav", wav); fs.appendFileSync(out + "/phone-made.txt", name + "|" + L[i][0] + "|" + L[i][1] + "\n"); console.log(Math.round(r[0]) + " ms to make " + ((wav.length - 44) / 44100).toFixed(1) + " s");
    }
  } else console.log(await js("JSON.stringify({ page: theApp.pageId, at: document.activeElement.textContent.slice(0, 50), status: document.getElementById('status').textContent, said: window.saidLog, reading: !!theApp.main, paused: theApp.main && theApp.main.paused, voices: theApp.voices.ok, menus: theApp.settings.speakMenus, width: innerWidth, store: localStorage.getItem('historywithsona') })"));
  ws.close();
})().catch(e => { console.log("TEST FAILED " + e.stack); process.exitCode = 1; });
