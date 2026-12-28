// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs the real Windows app (windows/app) with a test on top. Started by tests/check_web.sh,
// on a hidden screen with private folders; its sound is always muted.
"use strict";
const { app, utilityProcess } = require("electron"), fs = require("fs"), path = require("path");
const PART = process.env.PART, OUT = process.env.OUT, asks = [], wait = ms => new Promise(r => setTimeout(r, ms)); let voices = null, made = 0;
app.setPath("userData", process.env.DATA); app.commandLine.appendSwitch("mute-audio");
const fork = utilityProcess.fork.bind(utilityProcess);
utilityProcess.fork = (...a) => {
  const p = voices = fork(...a), post = p.postMessage.bind(p); p.postMessage = m => { if (m.text) asks[m.id] = m; post(m); };
  p.on("message", m => { made++; if ((PART === "reading" || PART === "quiz") && m.wav) { const n = PART + "-" + String(m.id).padStart(4, "0"); fs.writeFileSync(OUT + "/" + n + ".wav", m.wav); fs.appendFileSync(OUT + "/" + PART + "-made.txt", n + "|" + asks[m.id].who + "|" + asks[m.id].text + "\n"); } });
  return p;
};
app.on("web-contents-created", (_e, w) => w.on("console-message", e => { if (e.level === "error" || e.level === "warning") console.log("PAGE " + e.level + ": " + e.message); }));
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  const js = c => win.webContents.executeJavaScript(c), shot = async n => fs.writeFileSync(OUT + "/" + n + ".png", (await win.webContents.capturePage()).toPNG());
  const key = async (k, mods) => { const c = win.webContents; c.sendInputEvent({ type: "keyDown", keyCode: k, modifiers: mods || [] }); if (k === "Return") c.sendInputEvent({ type: "char", keyCode: k }); c.sendInputEvent({ type: "keyUp", keyCode: k, modifiers: mods || [] }); await wait(600); };
  const type = async t => { for (const x of t) { win.webContents.sendInputEvent({ type: "char", keyCode: x }); await wait(30); } };
  const where = () => js("theApp.pageId + ' | ' + document.activeElement.textContent.slice(0, 60) + ' | ' + document.getElementById('status').textContent.slice(0, 90)");
  try {
    win.webContents.focus();
    if (PART.startsWith("words")) { await js("window.SILENT = true; 1"); await js(fs.readFileSync(path.join(__dirname, "web_words.js"), "utf8") + "\n1"); console.log(await js("wordsTest(" + PART.slice(5) + ")")); }
    else if (PART === "soak") {
      await js(fs.readFileSync(path.join(__dirname, "web_words.js"), "utf8") + "\n1"); const run = js("soakTest(50000)"); await wait(12000); console.log("stopping the voices once"); voices.kill(); console.log(await run); console.log("voices made: " + made);
    } else {
      await js("window.saidLog = []; 1"); await wait(6000); console.log("start: " + await where());
      await key("Return"); await type("Pat"); console.log("name: " + await js("document.querySelector('input').value"));
      for (let i = 0; i < 3; i++) await key("Tab");
      await key("Return"); await wait(1500); console.log("level: " + await where());
      if (PART === "quiz") for (let i = 0; i < 5; i++) await key("Tab");
      await key("Return"); await wait(1500); console.log("courses: " + await where()); await shot(PART + "-courses");
      if (PART === "reading") {
        await key("Return"); await key("Return"); await wait(12000); console.log("textbook: " + await where()); await shot("textbook");
        await key("F6"); console.log("paused: " + await js("theApp.main.paused")); await wait(1500); await key("F6"); await wait(4000); await key("F8"); await wait(5000); console.log("forward: " + await js("theApp.nowAt")); await key("F7"); await wait(3000); console.log("back: " + await js("theApp.nowAt"));
        await key("Escape"); console.log("stopped: " + await js("!theApp.main")); await key("Escape"); console.log("escape: " + await where()); await wait(3000);
      } else {
        await js("theApp.startQuiz('quiz', COURSES[40].lessons[1])"); await wait(14000); console.log("question: " + await where()); await shot("question"); await key("2"); await wait(9000); console.log("answer: " + await where()); await shot("answer");
        await key("s", ["control"]); await wait(1500); await key("6", ["control"]); await wait(2500); console.log("settings: " + await where()); await shot("settings");
        await key("5", ["control"]); await wait(2000); console.log("account: " + await where());
        // A password: set it, sign out, try a wrong one, and then the right one.
        const fill = (i, t) => js("document.querySelectorAll('#main input')[" + i + "].value = " + JSON.stringify(t)), press = t => js("[...document.querySelectorAll('#main button')].find(b => b.textContent.startsWith(" + JSON.stringify(t) + ")).click()");
        await press("Change my password"); await fill(0, "rose"); await fill(1, "rose"); await press("Change password"); await wait(500); console.log("password: " + await where());
        await press("Switch learner"); await press("Learn as Pat"); await fill(0, "wrong"); await press("Sign in"); await wait(400); console.log("wrong: " + await where()); await fill(0, "rose"); await press("Sign in"); await wait(400); console.log("right: " + await where());
        console.log("network blocked: " + await js("fetch('https://example.com').then(() => 'NO', () => 'yes')"));
        await js("location.reload()"); await wait(2500); console.log("after starting again: " + await js("document.getElementById('main').innerText.replace(/\\n+/g, ' / ')"));
      }
      fs.writeFileSync(OUT + "/" + PART + "-said.txt", await js("(window.saidLog || []).join('\\n')"));
    }
  } catch (e) { console.log("TEST FAILED " + e.stack); }
  win.close();
}));
app.on("quit", () => console.log("ended"));
require(process.env.APPDIR + "/main.js");
