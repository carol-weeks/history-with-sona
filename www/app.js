// SPDX-License-Identifier: AGPL-3.0-or-later
// History With Sona for Windows and Android: the screens.
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
// Keep in step with linux/main.js. The courses come from courses.js (made by
// tools/make_www.sh), the quizzes and progress from history.js. The voices of Cristy and
// Marshall are made on the device by the shell around this page (window.AppNative).
"use strict";
loadContent(CONTENT_FILES);
const NATIVE = window.AppNative || {}, KEY = "historywithsona";      // SK, the sound maker, is in sounds.js
const DEFAULTS = { voice: true, autoRead: true, speakMenus: null, reader: "both", speed: 100, voiceVolume: 100, sounds: true, soundVolume: 60, large: false, contrast: false };
const LENGTH = { cristy: 0.95, marshall: 1.02 };
const TABS = [["courses", "Courses"], ["books", "Textbooks"], ["study", "Study Guide"], ["progress", "My Progress"], ["account", "Sign In and Save Progress"], ["settings", "Settings"]];
const $ = id => document.getElementById(id);

// ---- Settings and learners
// If the saved progress cannot be read, it is set aside and never written over.
function loadStore() {
  const raw = localStorage.getItem(KEY); if (!raw) return { last: "", users: {} };
  try { const st = JSON.parse(raw); if (!st.users) throw new Error("no users"); return st; } catch (e) { try { localStorage.setItem(KEY + "-unreadable-" + Date.now(), raw); } catch (x) {} return { last: "", users: {} }; }
}
function saveStore(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); return true; } catch (e) { return false; } }
async function hashPin(pin, salt) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pin)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
function readerOn() { try { return !!(NATIVE.isScreenReaderOn && NATIVE.isScreenReaderOn()); } catch (e) { return false; } }
function fillSettings(s) { const out = {}; s = s || {}; for (const k in DEFAULTS) out[k] = k in s ? s[k] : DEFAULTS[k]; if (out.speakMenus === null) out.speakMenus = !readerOn(); return out; }

// ---- The voices
// Cristy's voice can babble when a very short piece ends with a period (see linux/voice_helper.py).
const NOT_AN_END = ["mr.", "mrs.", "ms.", "dr.", "st.", "a.m.", "p.m.", "u.s.", "no."];
function tidy(text) {
  const pieces = text.trim().split(/(?<=[.!?])\s+/);
  return pieces.map((p, i) => {
    const last = i === pieces.length - 1; if (last && /[\p{L}\p{N}]$/u.test(p)) p += ".";
    const words = p.split(/\s+/), end = words[words.length - 1];
    if (/[^.]\.$/.test(p) && words.length <= 3 && !NOT_AN_END.includes(end.toLowerCase()) && !(/^[A-Z]\.$/.test(end) && !last)) p = p.slice(0, -1) + "!";
    return p;
  }).join(" ");
}
// Plays sounds, one at a time. Each player is made once and used again and again.
class Player {
  constructor() {
    this.a = new Audio(); this.now = null;
    const end = ok => { const n = this.now; if (n) { this.now = null; n.done(ok); } };
    this.a.addEventListener("ended", () => end(true)); this.a.addEventListener("error", () => end(false));
  }
  play(url, volume, done) {
    this.stop(); const n = { done: done, go: () => { const p = this.a.play(); if (p) p.catch(e => { if (this.now === n && e.name !== "AbortError") { this.now = null; done(false); } }); } };
    n.pause = () => { if (this.now === n) this.a.pause(); }; n.resume = () => { if (this.now === n) n.go(); }; n.finish = () => { if (this.now === n) this.stop(); };
    this.now = n; this.a.src = url; this.a.volume = volume; n.go(); return n;
  }
  stop() { if (this.now) { this.now = null; this.a.pause(); } }
}
class Voices {
  constructor(settings) {
    this.settings = settings; this.waiting = new Map(); this.id = 0; this.effects = {}; this.reader = new Player(); this.namer = new Player(); this.ok = !!NATIVE.make;
    const got = (id, url, ms) => { const fn = this.waiting.get(id); this.waiting.delete(id); if (fn) fn(url, ms); else this.free(url); };
    window.appVoice = got;                                                         // Android: the address of a sound file
    if (NATIVE.onVoice) NATIVE.onVoice((id, bytes, ms) => got(id, bytes ? URL.createObjectURL(new Blob([bytes], { type: "audio/wav" })) : "", ms));   // Windows: the sound itself
  }
  make(who, text, fn, tries, best) {
    if (!this.ok) { setTimeout(() => fn(""), 0); return; }
    const say = tidy(spoken(text)), length = LENGTH[who] * 100 / this.settings.speed, id = ++this.id;
    this.waiting.set(id, (url, ms) => {
      // Short lines that come out much too long are made again, and the shortest one is used.
      if (url && best) { if (best.ms <= ms) { this.free(url); url = best.url; ms = best.ms; } else this.free(best.url); } else if (!url && best) { url = best.url; ms = best.ms; }
      if (url && say.length <= 25 && ms / 1000 / length >= 0.75 + 0.085 * say.length && (tries || 0) < 3) this.make(who, text, fn, (tries || 0) + 1, { url: url, ms: ms }); else fn(url);
    });
    NATIVE.make(id, who, 1 / length, say);
  }
  free(url) { if (!url) return; if (url.startsWith("blob:")) URL.revokeObjectURL(url); else if (NATIVE.free) NATIVE.free(url); }
  forget() { if (this.ok && this.waiting.size) NATIVE.drop(this.id); this.waiting.clear(); }
  effect(name) {
    if (!this.settings.sounds) return;
    let e = this.effects[name]; if (!e) e = this.effects[name] = { url: URL.createObjectURL(new Blob([SK.wavBytes(SK.makeSound(name))], { type: "audio/wav" })), player: new Player() };
    e.player.play(e.url, this.settings.soundVolume / 100, () => {});
  }
}
// A list of things to say, one after the other. The next pieces are made while one plays.
class Track {
  constructor(voices, parts, onMark, onEnd, player) {
    this.v = voices; this.player = player; this.failed = 0; this.onMark = onMark; this.onEnd = onEnd; this.bits = []; this.paused = false; this.over = false; this.pb = null;
    parts.forEach(p => sentences(p.text).forEach(s => this.bits.push({ text: s, who: p.who, mark: p.mark, url: null, asked: false, tries: 0 })));
    this.at = -1; this.mark = undefined; this.step();
  }
  fetch(i) { const b = this.bits[i]; if (!b || b.asked) return; b.asked = true; this.v.make(b.who, b.text, url => { if (this.over) { this.v.free(url); return; } b.url = url; if (i === this.at && !this.pb) this.start(); }); }
  step() {
    if (this.over) return;
    this.at++;
    if (this.at >= this.bits.length) { this.over = true; if (this.onEnd) this.onEnd(); return; }
    const b = this.bits[this.at];
    if (b.mark !== this.mark) { this.mark = b.mark; if (this.onMark && b.mark !== undefined) this.onMark(b.mark); }
    this.fetch(this.at); this.fetch(this.at + 1); this.fetch(this.at + 2);
    if (b.url !== null && !this.pb) this.start();
  }
  start() {
    if (this.paused || this.over || this.pb) return;
    const b = this.bits[this.at]; if (!b.url) { this.again(); return; }
    this.pb = this.player.play(b.url, this.v.settings.voiceVolume / 100, played => {
      this.pb = null; this.v.free(b.url); if (!played) { this.again(); return; }
      b.url = null; this.failed = 0; if (window.saidLog) window.saidLog.push(b.who + ": " + b.text); this.step();
    });
  }
  // A piece that could not be made or played is made again, so that nothing is left out.
  again() {
    const b = this.bits[this.at];
    if (++b.tries < 4) { b.url = null; b.asked = false; this.fetch(this.at); return; }
    if (++this.failed < 3) { this.step(); return; }
    this.stop(); if (this.onEnd) this.onEnd("no voice");
  }
  pause() { if (this.over) return; this.paused = true; if (this.pb) this.pb.pause(); }
  resume() { if (this.over || !this.paused) return; this.paused = false; if (this.pb) this.pb.resume(); else if (this.bits[this.at] && this.bits[this.at].url !== null) this.start(); }
  stop() { if (this.over) return; this.over = true; if (this.pb) { this.pb.finish(); this.pb = null; } this.bits.forEach(b => { if (b.url) this.v.free(b.url); b.url = null; }); }
}

// ---- The screens
class App {
  constructor() {
    this.store = loadStore(); this.user = ""; this.signedIn = false; this.guest = newProgress(); this.settings = fillSettings({}); this.voices = new Voices(this.settings);
    this.main = null; this.aside = null; this.lastTold = []; this.rng = makeRng((Date.now() ^ 0x5eed) >>> 0); this.box = $("main");
    document.addEventListener("keydown", e => { if (this.onKey(e)) e.preventDefault(); });
    this.box.addEventListener("focusin", e => this.onFocus(e.target));
    this.applyStyle(); this.signInPage(true);
  }
  // ---- speaking
  who(kind) { const r = this.settings.reader; return r !== "both" ? r : kind === "lesson" || kind === "question" ? "marshall" : "cristy"; }
  hush() { if (this.aside) { this.aside.stop(); this.aside = null; } if (this.main) { this.main.stop(); this.main = null; } this.voices.forget(); this.held = false; this.markPara(-1); this.pauseLabel(); }
  tell(parts, onMark, onEnd) {
    this.hush(); this.lastTold = parts.filter(p => p.mark === undefined); this.listing = false; this.told = parts.map(p => p.text).join(" ");
    if (!this.settings.voice || window.SILENT) return;
    const t = new Track(this.voices, parts, onMark, why => { if (this.main === t || !this.main) { this.main = null; this.markPara(-1); this.pauseLabel(); if (why) this.announce("The voices are not working on this device. You can still read everything on the page."); else if (onEnd) onEnd(); } }, this.voices.reader);
    if (!t.over) this.main = t;
    this.pauseLabel();
  }
  show(text) { $("status").textContent = text; }
  // For the screen reader, when Cristy does not say it.
  announce(text) { this.show(text); const l = $("live"); l.textContent = ""; setTimeout(() => { l.textContent = text; }, 150); }
  // With a screen reader, the screen reader says the menus and messages, and the voices read
  // the books, lessons, study guides, questions and answers.
  say(text, kind) { if (!kind && (!this.settings.speakMenus || !this.settings.voice)) { this.hush(); this.announce(text); return; } this.show(text); this.tell([{ text: text, who: this.who(kind || "menu") }]); }
  sayPage(text, kind) {
    if (!this.settings.speakMenus || !this.settings.voice) { if (kind) this.say(text, kind); else { this.hush(); this.announce(text); } return; }
    this.show(text); const who = this.who(kind || "menu"), parts = [{ text: text, who: who }];
    this.widgets.forEach(w => { const t = this.wordsOf(w); if (t && !text.includes(t.replace(/\.$/, ""))) parts.push({ text: t + (/[.!?]$/.test(t) ? "" : "."), who: who }); });
    this.tell(parts); this.listing = parts.length > 1;
  }
  wordsOf(w) {
    const i = w.querySelector && w.querySelector("input");
    if (i) { const t = w.querySelector("label").textContent; return i.type === "radio" ? t + (i.checked ? ", chosen" : "") : i.type === "checkbox" ? t + (i.checked ? ", on" : ", off") : i.type === "range" ? t + " " + i.value : t; }
    return w.tagName === "NAV" || w.tagName === "TEXTAREA" || w.classList.contains("row") ? "" : w.textContent;
  }
  // Says the name of a button. A page that is being read waits, and then goes on.
  murmur(text) {
    if (!this.settings.voice || window.SILENT) return;
    if (this.aside) this.aside.stop();
    if (this.listing && this.main) { this.main.stop(); this.main = null; this.listing = false; }
    if (this.main && !this.main.paused) { this.main.pause(); this.held = true; }
    const t = new Track(this.voices, [{ text: text, who: this.who("menu") }], null, () => { if (this.aside === t || !this.aside) this.aside = null; if (this.held && this.main) this.main.resume(); this.held = false; }, this.voices.namer);
    this.aside = t.over ? null : t;
  }
  // ---- building blocks
  el(tag, text, cls) { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
  button(label, fn, desc) { const b = this.el("button", label); b.type = "button"; b.addEventListener("click", () => { this.voices.effect("click"); fn(); }); if (desc) { b.title = desc; b.setAttribute("aria-description", desc); } return b; }
  label(text, cls) { const h = cls === "big"; const e = this.el(h ? "h2" : "p", text, cls === "para" ? "para" : ""); return e; }
  row(...w) { const d = this.el("div", "", "row"); w.forEach(x => d.append(x)); return d; }
  field(label, type) { const d = this.el("div"), l = this.el("label", label), i = this.el("input"); i.type = type; i.id = "f" + (this.count = (this.count || 0) + 1); i.autocomplete = "off"; l.htmlFor = i.id; d.append(l, i); return [d, i]; }
  page(id, title, widgets, focus, back, tab) {
    this.hush(); this.paras = []; this.pauseButton = null; this.widgets = widgets.filter(w => w); this.told = "";
    const h = this.el("h1", title); h.tabIndex = -1; const all = [];
    if (this.signedIn && tab !== null) { const n = this.el("nav"); n.setAttribute("aria-label", "Tabs"); TABS.forEach(([t, label], i) => { const b = this.button(label, () => this.openTab(t), "Control " + (i + 1)); if (t === tab) b.setAttribute("aria-current", "page"); n.append(b); }); all.push(n); }
    this.quiet = true; this.box.replaceChildren(...all, h, ...this.widgets); window.scrollTo(0, 0);
    this.pageId = id; this.backFn = back || null; this.heading = h; document.title = title + " - " + APP_NAME;
    // A screen reader starts at the title, or at the pause button of a page that is read aloud.
    const at = this.settings.speakMenus || (focus && focus.dataset.first) ? focus || h : h; at.focus({ preventScroll: true }); this.quiet = false;
  }
  onFocus(w) {
    if (this.quiet) return;
    const para = (this.paras || []).indexOf(w), seen = w.matches(":focus-visible");
    if (para >= 0) { if (!seen) return; if (this.settings.speakMenus) this.readFrom(para); else if (this.main && !this.main.paused) { this.main.pause(); this.pauseLabel(); } return; }
    if (!this.settings.speakMenus || !seen) return;
    const label = w.labels && w.labels[0]; let text = label ? label.textContent : w.textContent;
    if (w.type === "radio") text += w.checked ? ", chosen" : ""; else if (w.type === "checkbox") text += w.checked ? ", on" : ", off"; else if (w.type === "range") text += ", " + w.value;
    if (w.getAttribute("aria-current")) text += " tab, open";
    if (text) this.murmur(text);
  }
  applyStyle() { document.documentElement.classList.toggle("large", this.settings.large); document.documentElement.classList.toggle("contrast", this.settings.contrast); }
  persist() { return this.user ? saveStore(this.store) : true; }
  prog() { const u = this.store.users[this.user]; return u ? u.progress : this.guest; }
  celebrate() { const got = newBadges(this.prog()); this.persist(); if (!got.length) return ""; setTimeout(() => this.voices.effect("badge"), 900); return " New badge: " + got.map(b => b.name).join(", ") + "!"; }
  openTab(id) { if (this.signedIn) ({ courses: () => this.coursesPage(), books: () => this.booksPage(), study: () => this.studyTab(), progress: () => this.progressPage(), account: () => this.accountPage(), settings: () => this.settingsPage() })[id](); }

  // ---- pages with a text that is read aloud
  readingPage(id, title, blocks, opts, more, back, tab) {
    const pause = this.button("Pause", () => this.pauseOrGo(), "F6"); pause.dataset.first = "1";
    const controls = this.row(pause, this.button("Back a paragraph", () => this.skip(-1), "F7"), this.button("Forward a paragraph", () => this.skip(1), "F8"), this.button("Start again", () => this.readFrom(0)));
    const paras = blocks.map((b, i) => { const e = this.label(b.text, b.head ? "big" : "para"); if (!b.head) { e.tabIndex = 0; e.addEventListener("click", () => { if (!String(getSelection())) this.readFrom(i); }); } return e; });
    this.page(id, title, [controls, ...paras, ...more], pause, back, tab);
    this.paras = paras; this.blocks = blocks; this.reading = opts; this.pauseButton = pause; this.title = title;
    const p = this.prog(), from = opts.place && p.place[opts.place] < blocks.length ? p.place[opts.place] : 0;
    this.show(title + ". " + (from ? "Going on where you stopped." : "")); this.nowAt = from; this.pauseLabel();
    const intro = title + "." + (opts.intro ? " " + opts.intro : "") + (from ? " Going on where you stopped." : "");
    if (this.settings.autoRead && this.settings.voice) this.readFrom(from, intro); else this.say(intro + " Press Read aloud to listen.");
  }
  readFrom(i, intro) {
    if (!this.settings.voice) { this.announce("The voices are off. Turn them on in Settings, or press F2."); return; }
    const o = this.reading, who = this.who(o.kind), parts = intro ? [{ text: intro, who: who }] : [];
    for (let k = i; k < this.blocks.length; k++) parts.push({ text: (this.blocks[k].say || this.blocks[k].text) + (this.blocks[k].head && !/[.!?]$/.test(this.blocks[k].text) ? "." : ""), who: who, mark: k });
    if (o.after) parts.push({ text: o.after, who: who });
    this.nowAt = i; this.awake(true);
    this.tell(parts, k => { this.nowAt = k; if (o.place && k > 0) { this.prog().place[o.place] = k; this.persist(); } this.markPara(k); }, () => { this.nowAt = 0; this.awake(false); if (o.place) delete this.prog().place[o.place]; if (o.done) o.done(); this.persist(); });
  }
  awake(on) { if (NATIVE.keepAwake) NATIVE.keepAwake(on); }
  markPara(k) { (this.paras || []).forEach((w, i) => w.classList.toggle("now", i === k)); const w = (this.paras || [])[k]; if (!w) return; const r = w.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight - 110) w.scrollIntoView({ block: r.height > innerHeight / 2 ? "start" : "center" }); }
  pauseLabel() { if (this.pauseButton) this.pauseButton.textContent = !this.main ? "Read aloud" : this.main.paused && !this.held ? "Go on reading" : "Pause"; }
  pauseOrGo() {
    if (this.aside) { this.aside.stop(); this.aside = null; }
    if (!this.main) { if (this.pauseButton) this.readFrom(this.nowAt || 0); return; }
    if (this.main.paused && !this.held) this.main.resume(); else this.main.pause();
    this.held = false; this.awake(!this.main.paused); this.pauseLabel(); this.show(this.main.paused ? "Paused." : "Reading.");
  }
  skip(d) { if (!this.pauseButton) return; let i = Math.max(0, Math.min(this.blocks.length - 1, (this.nowAt || 0) + d)); if (d < 0 && i > 0 && this.blocks[i].head) i--; this.readFrom(i); }

  // ---- sign in
  signInPage(first, carry) {
    this.carry = carry || null; this.signedIn = false;      // carry: a guest's progress, to add to the name they choose
    const names = Object.keys(this.store.users).sort((a, b) => (b === this.store.last) - (a === this.store.last) || a.localeCompare(b));
    const people = names.map(n => this.button("Learn as " + n, () => this.signIn(n), this.store.users[n].salt ? "Has a password" : "")), fresh = this.button("New learner", () => this.newLearnerPage(), "Your progress will be saved");
    const text = carry ? "Choose your name. What you did as a guest will be added to it." : names.length ? "Who is learning today? Choose your name." : "Make a new learner to save your progress, or learn as a guest.";
    this.page("signin", "Welcome to " + APP_NAME, [this.label(text), ...people, fresh, this.button("Learn as a guest", () => this.useLearner(""), "Nothing is saved"), this.button("Help", () => this.helpPage(() => this.signInPage())), NATIVE.quit ? this.button("Quit", () => this.quit()) : null], people[0] || fresh, null, null);
    if (first) setTimeout(() => this.voices.effect("hello"), 600);
    if (first && this.settings.voice) { this.show(text); this.tell([{ text: "Welcome to " + APP_NAME + "! I am Cristy.", who: "cristy" }, { text: "And I am Marshall. We will read everything to you.", who: "marshall" }, { text: text + " For help, choose Help.", who: this.who("menu") }]); } else this.sayPage(text);
  }
  async signIn(name) {
    const u = this.store.users[name]; if (!u.salt) { this.useLearner(name); return; }
    const [box, e] = this.field("Password", "password");
    const ok = this.button("Sign in", async () => { if (await hashPin(e.value, u.salt) === u.hash) this.useLearner(name); else { this.voices.effect("wrong"); this.say("That password is not right. Try again."); e.value = ""; this.quiet = true; e.focus(); this.quiet = false; } });
    e.addEventListener("keydown", x => { if (x.key === "Enter") ok.click(); }); e.dataset.first = "1";
    this.page("password", "Password for " + name, [box, ok, this.button("Back", () => this.signInPage())], e, () => this.signInPage(), null);
    this.say("Type the password for " + name + ", then choose Sign in.");
  }
  newLearnerPage(keep) {
    const [nb, name] = this.field("Name", "text"), [pb, pin] = this.field("Password, if you want one", "password"), [pb2, pin2] = this.field("Type the password again", "password");
    const back = () => (this.signedIn ? this.accountPage() : this.signInPage()); name.maxLength = 30;
    const make = this.button("Make my learner", async () => {
      const n = name.value.trim();
      const err = !n ? "Type your name first." : Object.keys(this.store.users).some(k => k.toLowerCase() === n.toLowerCase()) || n in {} ? "There is already a learner called " + n + "." : pin.value !== pin2.value ? "The two passwords are not the same." : "";
      if (err) { this.voices.effect("wrong"); this.say(err); return; }
      const salt = pin.value ? crypto.randomUUID() : "", hash = salt ? await hashPin(pin.value, salt) : "";
      this.store.users[n] = { salt: salt, hash: hash, settings: Object.assign({}, this.settings), progress: keep ? this.guest : newProgress() };
      this.useLearner(n, keep ? "kept" : true);
    });
    name.dataset.first = "1";
    this.page("newlearner", "New learner", [nb, pb, pb2, make, this.button("Back", back)], name, back, null);
    this.sayPage("Type your name. A password is only needed if you want one. Then choose Make my learner.");
  }
  useLearner(name, fresh) {
    const carry = this.carry; this.carry = null; this.user = name; this.signedIn = true; let saved = true;
    if (name) { const u = this.store.users[name]; u.settings = fillSettings(u.settings); u.progress = fixProgress(u.progress); if (carry && !fresh) mergeProgress(u.progress, carry); this.settings = u.settings; this.store.last = name; saved = saveStore(this.store); }
    else { this.settings = fillSettings(this.settings); this.guest = newProgress(); }
    this.voices.settings = this.settings; this.applyStyle(); this.every = false;
    const greet = !saved ? "Your progress could not be saved on this device. The storage may be full." : name ? (fresh ? "Welcome, " : "Welcome back, ") + name + "!" + (carry || fresh === "kept" ? " Your guest progress is saved under your name." : "") : "Hello, guest! Your progress will not be saved.";
    if (this.prog().level) this.coursesPage(greet); else this.levelPage(greet);
  }

  // ---- levels
  levelPage(greet) {
    const p = this.prog(), back = p.level ? () => this.coursesPage() : null;
    const items = LEVELS.map((name, i) => { const n = i + 1, s = levelStats(p, n); return this.button(name + (n === p.level ? ", your level now" : "") + (s.finished ? ", " + s.finished + " of " + s.courses + " courses finished" : ""), () => { p.level = n; this.every = false; const ok = this.persist(); this.coursesPage(name + "." + (ok ? "" : " It could not be saved.")); }); });
    const text = "Choose your level, from first grade through college. You can change it at any time, and your scores are kept.";
    this.page("level", "Choose your level", [this.label(text), ...items, back ? this.button("Back", back) : null], items[(p.level || 1) - 1], back, "courses");
    this.sayPage((greet ? greet + " " : "") + text);
  }
  listed(make) {
    const p = this.prog(), buttons = [], out = [], add = c => { const b = make(c); buttons.push(b); out.push(b); };
    (this.every || !p.level ? LEVELS.map((x, i) => i + 1) : [p.level]).forEach(n => { if (this.every) out.push(this.label(levelName(n), "big")); levelCourses(n).forEach(add); });
    out.push(this.label("For every level", "big")); sharedCourses().forEach(add); return [out, buttons];
  }
  levelButtons(again) {
    const p = this.prog();
    return [this.label("Levels", "big"), this.button("Change my level", () => this.levelPage(), "Your level is " + (levelName(p.level) || "not chosen yet")), this.button(this.every && p.level ? "Show only my level, " + levelName(p.level) : "Show every level", () => { this.every = !this.every; again(); })];
  }
  here() { const p = this.prog(); return this.every || !p.level ? "every level" : levelName(p.level); }

  // ---- courses
  coursesPage(greet) {
    const p = this.prog(), o = this.every || !p.level ? overall(p) : levelStats(p, p.level), last = COURSES.find(c => c.id === p.last), items = [], more = this.every || !p.level ? "" : " There are also " + sharedCourses().length + " courses for every level, at the end of the list.";
    if (last && nextStep(p, last)) items.push(this.button("Go on with " + last.title, () => this.coursePage(last)));
    const [list, buttons] = this.listed(c => { const s = courseStats(p, c); return this.button(c.number + ". " + c.title + (s.percent ? ", " + s.percent + " percent done" : ""), () => this.coursePage(c), c.about); });
    this.page("courses", "Courses", [this.label("Level: " + this.here() + ". You have finished " + o.finished + " of " + o.courses + " courses." + more + " Choose a course."), ...items, ...list, ...this.levelButtons(() => this.coursesPage())], items[0] || buttons[0], null, "courses");
    this.sayPage((greet ? greet + " " : "") + "There are " + o.courses + " courses in " + this.here() + ". You have finished " + o.finished + "." + more + " Choose a course.");
  }
  coursePage(c) {
    const p = this.prog(), next = nextStep(p, c), items = [this.label(levelOf(c) + ". " + c.about), this.label(courseSummary(p, c) + ".")]; p.last = c.id; this.persist();
    const word = { book: "Read chapter ", lesson: "Take lesson ", quiz: "Take the quiz for lesson " }, nextText = !next ? "" : next.kind === "exam" ? "Take the final exam" : word[next.kind] + next.lesson.number + ": " + next.lesson.title;
    const go = next ? this.button("Next: " + nextText, () => (next.kind === "exam" ? this.examIntro(c) : next.kind === "book" ? this.bookPage(next.lesson) : next.kind === "lesson" ? this.lessonPage(next.lesson) : this.startQuiz("quiz", next.lesson))) : null, book = this.button("Open the textbook", () => this.bookContents(c));
    items.push(go, book, this.label("Lessons", "big"));
    c.lessons.forEach(l => items.push(this.button("Lesson " + l.number + ": " + l.title + (quizPassed(p, l) ? ", quiz passed with " + p.quiz[l.id] + " percent" : p.quiz[l.id] !== undefined ? ", quiz best " + p.quiz[l.id] + " percent" : ""), () => this.lessonPage(l))));
    items.push(this.label("Before you finish", "big"), this.button("Study guide for this course", () => this.studyCourse(c)), this.button("Final exam" + (p.exam[c.id] !== undefined ? ", best " + p.exam[c.id] + " percent" : ""), () => this.examIntro(c)), this.button("Back to all courses", () => this.coursesPage()));
    this.page("course", c.title, items, go || book, () => this.coursesPage(), "courses");
    this.sayPage(c.title + ". " + c.about + " " + courseSummary(p, c) + "." + (next ? " Next: " + nextText + "." : " You have finished this course!"));
  }

  // ---- textbooks
  booksPage() {
    const p = this.prog(), [list, buttons] = this.listed(c => this.button(c.title + (courseStats(p, c).read ? ", " + courseStats(p, c).read + " of " + c.lessons.length + " chapters read" : ""), () => this.bookContents(c, true), c.about));
    this.page("books", "Textbooks", [this.label("There is a textbook for every course. These are for " + this.here() + "."), ...list, ...this.levelButtons(() => this.booksPage())], buttons[0], () => this.coursesPage(), "books");
    this.sayPage("Textbooks for " + this.here() + ". There is one for every course. Choose a book.");
  }
  bookContents(c, fromTab) {
    const p = this.prog(), back = () => (fromTab ? this.booksPage() : this.coursePage(c)), items = c.lessons.map(l => this.button("Chapter " + l.number + ": " + l.title + (p.place[l.id] ? ", begun" : p.read[l.id] ? ", read" : ""), () => this.bookPage(l, fromTab)));
    this.page("contents", "Textbook: " + c.title, [...items, this.button("Go to the course", () => this.coursePage(c)), this.button("Back", back)], items[0], back, "books");
    this.sayPage("The " + c.title + " textbook. " + c.lessons.length + " chapters. Choose a chapter.");
  }
  bookPage(l, fromTab) {
    const nx = nextLesson(l), back = () => this.bookContents(l.course, fromTab), done = () => { this.prog().read[l.id] = true; };
    const lesson = this.button("I have read it. Go to the lesson", () => { done(); delete this.prog().place[l.id]; this.persist(); this.lessonPage(l); });
    this.readingPage("book", "Chapter " + l.number + ": " + l.title, bookPage(l), { kind: "book", place: l.id, intro: "From the " + l.course.title + " textbook.", after: "That is the end of the chapter. Next comes the lesson.", done: () => { done(); this.celebrate(); } },
      [lesson, nx ? this.button("Next chapter: " + nx.title, () => { done(); this.persist(); this.bookPage(nx, fromTab); }) : null, this.button("Back to the chapters", back)], back, "books");
  }

  // ---- lessons, quizzes and exams
  lessonPage(l) {
    const back = () => this.coursePage(l.course); this.prog().seen[l.id] = true; this.prog().last = l.course.id; this.persist(); this.voices.effect("page");
    this.readingPage("lesson", "Lesson " + l.number + ": " + l.title, lessonPage(l), { kind: "lesson", after: "That is the lesson. When you are ready, take the quiz." },
      [this.button("Take the quiz", () => this.startQuiz("quiz", l)), this.button("Read the textbook chapter", () => this.bookPage(l)), this.button("Study notes for this lesson", () => this.studyLesson(l, () => this.lessonPage(l))), this.button("Back to the course", back)], back, "courses");
  }
  examIntro(c) {
    const p = this.prog(), left = c.lessons.filter(l => !quizPassed(p, l)).length, back = () => this.coursePage(c);
    const text = "The final exam has " + examSize(c) + " questions from every lesson of this course. You need " + PASS_EXAM + " percent to pass. You will hear your score, and the answers you missed, at the end. " + (left ? "You have not passed " + left + " of the lesson quizzes yet, so you may want to study first." : "You have passed every lesson quiz. You are ready!");
    const study = this.button("Study first", () => this.studyCourse(c)), start = this.button("Start the final exam", () => this.startQuiz("exam", c));
    this.page("examintro", "Final exam: " + c.title, [this.label(text), start, study, this.button("Back to the course", back)], left ? study : start, back, "courses");
    this.sayPage("Final exam for " + c.title + ". " + text, "question");
  }
  startQuiz(kind, obj) {
    const qs = kind === "quiz" ? lessonQuiz(obj, this.rng) : kind === "exam" ? finalExam(obj, this.rng) : practice(obj, this.rng), title = (kind === "quiz" ? "Quiz: " : kind === "exam" ? "Final exam: " : "Practice: ") + obj.title;
    this.quiz = { kind: kind, obj: obj, title: title, qs: qs, i: 0, right: 0, missed: [], back: kind === "quiz" ? () => this.lessonPage(obj) : kind === "exam" ? () => this.coursePage(obj) : () => this.studyCourse(obj) };
    this.questionPage(title + ". " + qs.length + " questions.");
  }
  questionPage(intro) {
    const z = this.quiz, q = z.qs[z.i], tab = z.kind === "practice" ? "study" : "courses"; this.answered = false;
    const choices = q.choices.map((c, i) => this.button((i + 1) + ". " + c, () => this.answer(c))), h = this.label("Question " + (z.i + 1) + " of " + z.qs.length, "big"); h.tabIndex = -1;
    if (!this.settings.speakMenus) h.dataset.first = "1";
    this.page("question", z.title, [h, this.label(q.q), ...choices, this.button("Stop this " + (z.kind === "exam" ? "exam" : "quiz"), () => z.back(), "Your answers will not be saved")], this.settings.speakMenus ? choices[0] : h, () => z.back(), tab);
    this.show("Question " + (z.i + 1) + ". " + q.q);
    this.tell([...(intro ? [{ text: intro, who: this.who("question") }] : []), { text: "Question " + (z.i + 1) + ". " + q.q, who: this.who("question") }, ...q.choices.map((c, i) => ({ text: "Number " + (i + 1) + ": " + c + ".", who: this.who("answer") }))]);
  }
  answer(choice) {
    const z = this.quiz; if (this.answered) return; this.answered = true;
    const q = z.qs[z.i], right = choice === q.answer, last = z.i + 1 >= z.qs.length; if (right) z.right++; else z.missed.push({ q: q, said: choice });
    const go = () => { if (last) this.quizDone(); else { z.i++; this.questionPage(); } };
    if (z.kind === "exam") { this.voices.effect("page"); go(); return; }
    this.voices.effect(right ? "right" : "wrong");
    const text = (right ? "Right! " : "Not quite. The answer is " + q.answer + ". ") + q.why, next = this.button(last ? "See my score" : "Next question", go); next.dataset.first = "1";
    this.page("answer", z.title, [this.label("Question " + (z.i + 1) + " of " + z.qs.length + ": " + q.q), this.label(text, "big"), next], next, () => z.back(), z.kind === "practice" ? "study" : "courses");
    this.say(text, "answer");
  }
  quizDone() {
    const z = this.quiz, r = record(this.prog(), z.kind, z.obj.id, z.right, z.qs.length), badge = this.celebrate(), need = z.kind === "exam" ? PASS_EXAM : PASS_QUIZ; this.voices.effect(r.passed ? "fanfare" : "page");
    const text = "You got " + z.right + " of " + z.qs.length + " right. That is " + r.pct + " percent. " + (z.kind === "practice" ? (r.pct >= PASS_EXAM ? "You are ready for the final exam!" : "Keep studying. You are getting there.") : r.passed ? (z.kind === "exam" ? "You passed the final exam. Congratulations! You finished " + z.obj.title + "." : "You passed!") : "You need " + need + " percent to pass. Study a little, and try again.") + (r.better ? " It is your new best score." : "") + badge;
    const items = [this.label(text, "big")]; let focus;
    if (z.kind === "quiz") {
      const nx = nextLesson(z.obj), c = z.obj.course;
      focus = !r.passed ? this.button("Study notes for this lesson", () => this.studyLesson(z.obj, () => this.lessonPage(z.obj))) : nx ? this.button("Next: read chapter " + nx.number + ", " + nx.title, () => this.bookPage(nx)) : this.button("Next: study for the final exam", () => this.studyCourse(c));
      items.push(focus, this.button("Try this quiz again", () => this.startQuiz("quiz", z.obj)), this.button("Back to the course", () => this.coursePage(c)));
    } else {
      focus = z.kind === "exam" ? this.button("Back to the course", () => this.coursePage(z.obj)) : this.button("Back to the study guide", () => this.studyCourse(z.obj));
      items.push(focus, this.button("Try again with new questions", () => this.startQuiz(z.kind, z.obj))); if (z.kind === "practice") items.push(this.button("Take the final exam", () => this.examIntro(z.obj)));
    }
    const parts = [{ text: text, who: this.who("question") }];
    if (z.kind === "exam" && z.missed.length) {
      items.push(this.label("Questions you missed", "big")); parts.push({ text: "Questions you missed.", who: this.who("question") });
      z.missed.forEach(m => { const rest = "You said: " + m.said + ". The answer is: " + m.q.answer + ". " + m.q.why + " See lesson " + m.q.lesson.number + ", " + m.q.lesson.title + "."; items.push(this.label(m.q.q + " " + rest, "para")); parts.push({ text: m.q.q, who: this.who("question") }, { text: rest, who: this.who("answer") }); });
    }
    this.page("result", "Your score", items, focus, () => (z.kind === "quiz" ? this.coursePage(z.obj.course) : z.back()), z.kind === "practice" ? "study" : "courses");
    this.show(text); this.tell(parts);
  }

  // ---- study guide
  studyTab() {
    const p = this.prog(), [list, buttons] = this.listed(c => this.button(c.title + (examPassed(p, c) ? ", exam passed" : ""), () => this.studyCourse(c)));
    this.page("study", "Study Guide", [this.label("Use the study guide before your final exam. These are for " + this.here() + ". Choose a course."), ...list, ...this.levelButtons(() => this.studyTab())], buttons[0], () => this.coursesPage(), "study");
    this.sayPage("Study Guide for " + this.here() + ". Use it before your final exam. It has the words, dates and facts to remember, and practice questions. Choose a course.");
  }
  studyCourse(c) {
    const p = this.prog(), all = this.button("Read the whole study guide", () => this.studyAll(c));
    this.page("studycourse", "Study Guide: " + c.title, [all, this.button("Practice quiz, 10 questions", () => this.startQuiz("practice", c), "It does not count toward your score"), this.label("One lesson at a time", "big"),
      ...c.lessons.map(l => this.button("Lesson " + l.number + ": " + l.title + (p.notes[l.id] ? ", with my notes" : ""), () => this.studyLesson(l, () => this.studyCourse(c)))), this.button("Take the final exam", () => this.examIntro(c)), this.button("Go to the course", () => this.coursePage(c)), this.button("Back to every study guide", () => this.studyTab())], all, () => this.studyTab(), "study");
    this.sayPage("Study guide for " + c.title + ". Read the whole guide, take a practice quiz, or choose one lesson.");
  }
  studyAll(c) {
    const back = () => this.studyCourse(c);
    this.readingPage("studyall", "Whole study guide: " + c.title, studyCourse(c, this.prog()), { kind: "study", place: "study-" + c.id, after: "That is the whole study guide. Good luck on your exam!" }, [this.button("Practice quiz", () => this.startQuiz("practice", c)), this.button("Take the final exam", () => this.examIntro(c)), this.button("Back", back)], back, "study");
  }
  studyLesson(l, back) {
    const p = this.prog(), notes = this.el("textarea"), head = this.label("My notes", "big"); notes.value = p.notes[l.id] || ""; notes.setAttribute("aria-label", "My notes for this lesson");
    const save = this.button("Save my notes", () => { const t = notes.value.trim(); if (t) p.notes[l.id] = t; else delete p.notes[l.id]; const badge = this.celebrate(), ok = this.persist(); this.say(!ok ? "Your notes could not be saved on this device." : t ? "Your notes are saved." + (this.user ? "" : " You are a guest, so they last until you close the app.") + badge : "Your notes are empty now."); });
    this.readingPage("studylesson", "Study notes: " + l.title, studyPage(l, p), { kind: "study" }, [head, notes, save, this.button("Open the lesson", () => this.lessonPage(l)), this.button("Read the textbook chapter", () => this.bookPage(l)), this.button("Back", back)], back, "study");
  }

  // ---- progress, account, settings, help
  progressPage() {
    const p = this.prog(), o = overall(p), badges = badgeList(), mine = badges.filter(b => p.badges.includes(b.id)), begun = COURSES.filter(c => courseStats(p, c).percent > 0), lv = p.level ? levelStats(p, p.level) : null;
    const text = (lv ? "Your level is " + levelName(p.level) + ". You have finished " + lv.finished + " of its " + lv.courses + " courses. In all levels, you" : "You") + " have passed " + o.done + " of " + o.lessons + " lesson quizzes and " + o.finished + " of " + o.courses + " final exams. You have " + o.points + " points and " + mine.length + " badges.";
    const items = begun.map(c => this.button(c.title + ": " + courseStats(p, c).percent + " percent. " + courseSummary(p, c), () => this.coursePage(c)));
    const more = [this.label("My badges", "big"), this.label(mine.length ? mine.map(b => b.name).join(", ") + "." : "None yet. Pass your first lesson quiz to earn one."), this.label("Badges to earn", "big"), this.label(badges.filter(b => !mine.includes(b) && !/^(course|level)-/.test(b.id)).map(b => b.name + ": " + b.about).join("\n") + "\nAlso a badge for each final exam you pass, and for each level you finish.")], back = this.button("Back to all courses", () => this.coursesPage());
    this.page("progress", "My Progress", [this.label(text), this.label("Courses you have begun", "big"), ...(items.length ? items : [this.label("None yet.")]), ...more, back], items[0] || back, () => this.coursesPage(), "progress");
    this.sayPage("My Progress. " + text);
  }
  accountPage() {
    const items = [], saved = this.persist(); let text; if (this.user) this.voices.effect(saved ? "star" : "wrong");
    if (this.user) {
      text = (saved ? "Your progress is saved. " : "Your progress could not be saved. The storage may be full. ") + "You are signed in as " + this.user + ". It also saves by itself as you learn.";
      items.push(this.button("Save now", () => { const ok = this.persist(); this.voices.effect(ok ? "star" : "wrong"); this.say(ok ? "Saved. Your progress is safe." : "It could not be saved. The storage may be full."); }), this.button("Change my password", () => this.passwordPage()), this.button("Switch learner", () => this.signInPage()), this.button("Make a new learner", () => this.newLearnerPage()));
    } else { text = "You are a guest, so your progress is not saved yet."; items.push(this.button("Make a learner and keep my progress", () => this.newLearnerPage(true)), this.button("Sign in to my name and keep my progress", () => this.signInPage(false, this.guest)), this.button("Sign in as someone else", () => this.signInPage())); }
    this.page("account", "Sign In and Save Progress", [this.label(text), ...items, this.label("Your progress stays on this device.")], items[0], () => this.coursesPage(), "account");
    this.sayPage("Sign In and Save Progress. " + text);
  }
  saveNow() {
    if (!this.signedIn) { this.say("Choose your name first, or make a new learner. Then your progress can be saved."); return; }
    if (!this.user) { this.accountPage(); return; }
    const ok = this.persist(), text = ok ? "Your progress is saved." : "Your progress could not be saved. The storage may be full."; this.voices.effect(ok ? "star" : "wrong"); this.show(text);
    if (!this.settings.speakMenus) this.announce(text); else if (this.main && this.pauseButton) this.murmur(text); else this.say(text);
  }
  passwordPage() {
    const u = this.store.users[this.user], [ob, old] = this.field("Old password", "password"), [pb, pin] = this.field("New password, or empty for none", "password"), [pb2, pin2] = this.field("Type the new password again", "password"), back = () => this.accountPage();
    const ok = this.button("Change password", async () => {
      const err = u.salt && await hashPin(old.value, u.salt) !== u.hash ? "The old password is not right." : pin.value !== pin2.value ? "The two new passwords are not the same." : ""; if (err) { this.voices.effect("wrong"); this.say(err); return; }
      u.salt = pin.value ? crypto.randomUUID() : ""; u.hash = u.salt ? await hashPin(pin.value, u.salt) : ""; const saved = this.persist(); this.accountPage(); this.say(!saved ? "It could not be saved." : u.salt ? "Your new password is saved." : "Your password is removed.");
    });
    const first = u.salt ? old : pin; first.dataset.first = "1";
    this.page("password2", "Change my password", [u.salt ? ob : null, pb, pb2, ok, this.button("Back", back)], first, back, "account");
    this.sayPage(u.salt ? "Type your old password first, and then the new one twice." : "Type a new password twice.");
  }
  settingsPage() {
    const st = this.settings;
    const pick = (label, type, on, change) => { const [d, i] = this.field(label, type); d.className = "pick"; d.prepend(i); i.checked = on; i.addEventListener("change", () => change(i)); return d; };
    const check = (label, key, after) => pick(label, "checkbox", st[key], i => { st[key] = i.checked; this.persist(); if (after) after(); this.voices.effect("click"); if (st.speakMenus) this.murmur(st[key] ? "On" : "Off"); });
    const scale = (label, key, lo, hi, sample) => { const [d, i] = this.field(label, "range"); i.min = lo; i.max = hi; i.step = 5; i.value = st[key]; i.addEventListener("input", () => { st[key] = +i.value; this.persist(); clearTimeout(this.scaleTimer); this.scaleTimer = setTimeout(() => { if (sample) this.tell([{ text: "This is how I sound now, at " + st[key] + " percent.", who: this.who("menu") }]); else this.voices.effect("right"); }, 350); }); return d; };
    const radios = [["both", "Cristy and Marshall take turns"], ["cristy", "Cristy reads everything"], ["marshall", "Marshall reads everything"]].map(([id, label]) => { const d = pick(label, "radio", st.reader === id, () => { st.reader = id; this.persist(); this.tell(id === "both" ? [{ text: "I read the textbooks and the study guide.", who: "cristy" }, { text: "And I read the lessons and ask the questions.", who: "marshall" }] : [{ text: "I will read everything to you.", who: id }]); }); d.firstChild.name = "reader"; return d; });
    const first = check("The voices are on", "voice", () => { if (!st.voice) this.hush(); });
    this.page("settings", "Settings", [first, check("Read pages aloud when they open", "autoRead"), check("Say the buttons as I move, and read every list", "speakMenus"), this.label("Who reads", "big"), ...radios, scale("Voice speed", "speed", 60, 180, true), scale("Voice volume", "voiceVolume", 20, 100, true),
      this.label("Sounds", "big"), check("Sound effects", "sounds"), scale("Sound effects volume", "soundVolume", 5, 100), this.label("Screen", "big"), check("Large text", "large", () => this.applyStyle()), check("High contrast colors", "contrast", () => this.applyStyle()), this.label("Level", "big"), this.button("Change my level", () => this.levelPage(), "Your level is " + (levelName(this.prog().level) || "not chosen yet")), this.button("Help", () => this.helpPage(() => this.settingsPage()))], first.firstChild, () => this.coursesPage(), "settings");
    this.sayPage("Settings. The voices, the sounds, the text size and the colors.");
  }
  helpPage(back) { this.readingPage("help", "Help", HELP_TEXT, { kind: "menu" }, [this.button("Back", back)], back, this.signedIn ? "" : null); }

  // ---- keys
  quit() { this.persist(); this.hush(); if (NATIVE.quit) NATIVE.quit(); }
  onKey(e) {
    const st = this.settings, typing = /^(text|password)$/.test(e.target.type) || e.target.tagName === "TEXTAREA", key = /^[1-9]$/.test(e.key) ? +e.key : 0;
    if (e.ctrlKey && !e.altKey) {
      if (e.key.toLowerCase() === "s") { this.saveNow(); return true; }
      if (e.key.toLowerCase() === "q") { this.quit(); return true; }
      if (key && key <= TABS.length && this.signedIn) { this.openTab(TABS[key - 1][0]); return true; }
      return false;
    }
    if (e.altKey) return false;
    if (!typing && this.pageId === "question" && key && key <= this.quiz.qs[this.quiz.i].choices.length) { this.answer(this.quiz.qs[this.quiz.i].choices[key - 1]); return true; }
    if ((e.key === "Enter" || e.key === " ") && (this.paras || []).includes(e.target)) { this.readFrom(this.paras.indexOf(e.target)); return true; }
    const keys = {
      F1: () => { if (this.pageId !== "help") this.helpPage(this.signedIn ? () => this.coursesPage() : () => this.signInPage()); },
      F2: () => { st.voice = !st.voice; this.persist(); if (st.voice) this.tell([{ text: "The voices are on.", who: this.who("menu") }]); else { this.hush(); this.announce("The voices are off."); } },
      F3: () => { st.sounds = !st.sounds; this.persist(); this.say(st.sounds ? "Sound effects are on." : "Sound effects are off."); },
      F5: () => { if (this.pauseButton) this.readFrom(this.nowAt || 0); else if (this.lastTold.length) this.tell(this.lastTold); },
      F6: () => this.pauseOrGo(), F7: () => this.skip(-1), F8: () => this.skip(1),
      Escape: () => { if (this.main || this.aside) { this.hush(); this.show("Stopped. Press Escape again to go back."); } else if (this.backFn) this.backFn(); }
    };
    if (!keys[e.key]) return false;
    keys[e.key](); return true;
  }
}
const theApp = window.theApp = new App();
// Android: the Back button, and leaving the app.
window.appBack = () => { if (!theApp.backFn) return false; theApp.backFn(); return true; };
window.appPause = () => { theApp.persist(); if (theApp.aside) { theApp.aside.stop(); theApp.aside = null; } if (theApp.main && theApp.pauseButton) { theApp.held = false; theApp.main.pause(); theApp.pauseLabel(); } else theApp.hush(); };
