// SPDX-License-Identifier: AGPL-3.0-or-later
// Amazing History for Linux: GTK 3, run with GJS.
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
// The courses are text files in ../content; quizzes, exams, the study guide and
// progress are in ../www/history.js. The voices are made by voice_helper.py.
imports.gi.versions.Gtk = "3.0";
imports.gi.versions.Gdk = "3.0";
imports.gi.versions.Atk = "1.0";
const { Gtk, Gdk, GLib, Gio, Atk, Pango } = imports.gi;
const System = imports.system;
let Gst = null;
try { imports.gi.versions.Gst = "1.0"; Gst = imports.gi.Gst; Gst.init(null); } catch (e) { Gst = null; }

const APP_ID = "org.sona.History", SHORT = "history-with-sona";
const HERE = GLib.path_get_dirname(System.programPath || System.programInvocationName);
const ROOT = GLib.build_filenamev([HERE, ".."]);
const SELFTEST = GLib.getenv("HISTORY_SELFTEST"), SILENT = !!GLib.getenv("HISTORY_SILENT"), FAKE = !!GLib.getenv("HISTORY_FAKE_AUDIO"), LOG = GLib.getenv("HISTORY_VOICE_LOG");
const enc = new TextEncoder(), dec = new TextDecoder();
function readText(path) { const [, bytes] = GLib.file_get_contents(path); return dec.decode(bytes); }
function inRoot(...parts) { return GLib.build_filenamev([ROOT, ...parts]); }
const NS = (0, eval)(readText(inRoot("www", "history.js")) + "\n;({ APP_NAME, VERSION, PASS_QUIZ, PASS_EXAM, COURSES, LEVELS, levelName, levelCourses, sharedCourses, levelOf, levelStats, examSize, loadContent, allLessons, nextLesson, makeRng, lessonQuiz, finalExam, practice, newProgress, fixProgress, mergeProgress, quizPassed, examPassed, record, courseStats, courseSummary, nextStep, overall, badgeList, newBadges, bookPage, lessonPage, studyPage, studyCourse, spoken, sentences, H, P, HELP_TEXT })");
{
  const names = [], dir = Gio.File.new_for_path(inRoot("content")).enumerate_children("standard::name", 0, null);
  for (let f; (f = dir.next_file(null));) if (/\.txt$/.test(f.get_name())) names.push(f.get_name());
  NS.loadContent(names.sort().map(n => readText(inRoot("content", n))));
}
const NAME = NS.APP_NAME;
const plain = s => s.replace(/_/g, "");
const later = (ms, fn) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { fn(); return false; });

// ---- Settings and learners -----------------------------------------------------------------
const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), SHORT]);
const PROFILES = GLib.build_filenamev([CONFIG_DIR, "learners.json"]);
const DEFAULTS = { voice: true, autoRead: true, speakMenus: null, reader: "both", speed: 100, voiceVolume: 100, sounds: true, soundVolume: 60, large: false, contrast: false };
// If the file cannot be read, it is set aside and never written over.
function loadStore() {
  if (!GLib.file_test(PROFILES, GLib.FileTest.EXISTS)) return { last: "", users: {} };
  try { const st = JSON.parse(readText(PROFILES)); if (!st.users) throw new Error("no users"); return st; }
  catch (e) { try { Gio.File.new_for_path(PROFILES).move(Gio.File.new_for_path(PROFILES + ".unreadable-" + Date.now()), 0, null, null); } catch (x) {} return { last: "", users: {} }; }
}
function saveStore(st) { try { GLib.mkdir_with_parents(CONFIG_DIR, 0o700); GLib.file_set_contents(PROFILES, enc.encode(JSON.stringify(st, null, 1))); GLib.chmod(PROFILES, 0o600); return true; } catch (e) { return false; } }
function hashPin(pin, salt) { return GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, salt + ":" + pin, -1); }
let readerCache = null;
function screenReaderRunning() {
  if (readerCache === null) { try { const [, out] = GLib.spawn_command_line_sync("pgrep -f -i -c /linda-|orca"); readerCache = parseInt(dec.decode(out), 10) > 0; } catch (e) { readerCache = false; } }
  return readerCache;
}
function fillSettings(s) {
  const out = {}; s = s || {};
  for (const k in DEFAULTS) out[k] = k in s ? s[k] : DEFAULTS[k];
  if (out.speakMenus === null) out.speakMenus = !screenReaderRunning();   // a screen reader says the buttons itself
  return out;
}

// ---- The voices --------------------------------------------------------------------------------
// Plays sound files, one at a time. Each player is made once and used again and again:
// a new one for every sentence ran out of open files after a while, and the voices stopped.
class Player {
  constructor() {
    this.pb = Gst.ElementFactory.make("playbin", null); this.now = null; if (!this.pb) return;
    if (FAKE) { const k = Gst.ElementFactory.make("fakesink", null); k.set_property("sync", GLib.getenv("HISTORY_FAKE_AUDIO") !== "fast"); this.pb.set_property("audio-sink", k); }
    const bus = this.pb.get_bus(); bus.add_signal_watch();
    bus.connect("message", (_b, m) => { if (this.now && (m.type === Gst.MessageType.EOS || m.type === Gst.MessageType.ERROR)) { const n = this.now; this.stop(); n.done(m.type === Gst.MessageType.EOS); } });
  }
  // done(true) when it has been played to the end, done(false) if it could not be played.
  play(path, volume, done) {
    this.stop(); const n = { done: done, pause: () => { if (this.now === n) this.pb.set_state(Gst.State.PAUSED); }, resume: () => { if (this.now === n) this.pb.set_state(Gst.State.PLAYING); }, finish: () => { if (this.now === n) this.stop(); } };
    this.now = n; this.pb.set_property("uri", GLib.filename_to_uri(path, null)); this.pb.set_property("volume", volume); this.pb.set_state(Gst.State.PLAYING); return n;
  }
  stop() { if (this.now) { this.now = null; this.pb.set_state(Gst.State.NULL); } }
}
// Asks voice_helper.py for sound files, and plays them.
class Voices {
  constructor(settings) {
    this.settings = settings; this.waiting = new Map(); this.id = 0; this.kind = ""; this.ok = false; this.effects = {}; this.starts = 0;
    if (SILENT || !Gst) return;
    this.dir = GLib.dir_make_tmp("history-XXXXXX");
    this.soundDir = GLib.build_filenamev([GLib.get_user_cache_dir(), SHORT, "sounds-" + NS.VERSION]);
    try { Gio.Subprocess.new(["gjs", inRoot("linux", "makesounds.js"), this.soundDir, inRoot("www")], Gio.SubprocessFlags.NONE); } catch (e) {}
    let argv = ["python3", inRoot("linux", "voice_helper.py"), this.dir];
    try { const c = {}; readText(inRoot("linux", "natural_voices.cfg")).split("\n").forEach(l => { const i = l.indexOf("="); if (i > 0) c[l.slice(0, i)] = l.slice(i + 1); }); argv = [c.helper, this.dir, c.cristy, c.marshall]; } catch (e) {}
    if (GLib.getenv("HISTORY_ESPEAK")) argv = ["python3", inRoot("linux", "voice_helper.py"), this.dir];   // quick voices, for tests
    this.argv = argv; this.reader = new Player(); this.namer = new Player(); this.begin();
  }
  begin() {
    this.starts++;
    try {
      this.proc = Gio.Subprocess.new(this.argv, Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
      this.pipe = this.proc.get_stdin_pipe(); this.out = new Gio.DataInputStream({ base_stream: this.proc.get_stdout_pipe() }); this.ok = true; this.listen();
    } catch (e) { this.ok = false; }
  }
  listen() {
    this.out.read_line_async(GLib.PRIORITY_DEFAULT, null, (src, res) => {
      let line = null; try { [line] = src.read_line_finish(res); } catch (e) {}
      if (line === null) {
        this.ok = false; if (this.closing) return;
        if (this.starts < 6) { this.begin(); if (this.ok) { this.waiting.forEach(w => this.send(w.ask)); return; } }   // start the helper again, and ask again
        const all = [...this.waiting.values()]; this.waiting.clear(); all.forEach(w => w.fn("")); return;
      }
      try { const m = JSON.parse(dec.decode(line)); if (m.voices) this.kind = m.voices; else { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (w) w.fn(m.path); } } catch (e) { logError(e); }
      this.listen();
    });
  }
  send(o) { try { this.pipe.write_all(enc.encode(JSON.stringify(o) + "\n"), null); return true; } catch (e) { return false; } }
  make(who, text, fn) {
    if (!this.ok) { fn(""); return; }
    const ask = { id: ++this.id, who: who, speed: this.settings.speed, text: NS.spoken(text) };
    this.waiting.set(ask.id, { fn: fn, ask: ask }); this.send(ask);
  }
  forget() { if (this.ok && this.waiting.size) this.send({ drop: this.id }); this.waiting.clear(); }
  effect(name) {
    if (!this.soundDir || !this.settings.sounds) return;
    const path = GLib.build_filenamev([this.soundDir, name + ".wav"]); if (!GLib.file_test(path, GLib.FileTest.EXISTS)) return;
    (this.effects[name] = this.effects[name] || new Player()).play(path, this.settings.soundVolume / 100, () => {});
  }
  close() { this.closing = true; for (const n in this.effects) this.effects[n].stop(); if (this.reader) { this.reader.stop(); this.namer.stop(); } if (this.proc) this.proc.force_exit(); if (this.dir) { try { const d = Gio.File.new_for_path(this.dir), e = d.enumerate_children("standard::name", 0, null); for (let f; (f = e.next_file(null));) d.get_child(f.get_name()).delete(null); d.delete(null); } catch (e) {} } }
}
// A list of things to say, one after the other. parts: [{ text, who, mark }].
// The next pieces are made while one plays, so there is no gap.
class Track {
  constructor(voices, parts, onMark, onEnd, player) {
    this.v = voices; this.player = player; this.failed = 0; this.onMark = onMark; this.onEnd = onEnd; this.bits = []; this.paused = false; this.over = false; this.pb = null;
    parts.forEach(p => NS.sentences(p.text).forEach(s => this.bits.push({ text: s, who: p.who, mark: p.mark, path: null, asked: false, tries: 0 })));
    this.at = -1; this.mark = undefined; this.step();
  }
  fetch(i) { const b = this.bits[i]; if (!b || b.asked) return; b.asked = true; this.v.make(b.who, b.text, path => { b.path = path; if (!this.over && i === this.at && !this.pb) this.start(); }); }
  step() {
    if (this.over) return;
    this.at++;
    if (this.at >= this.bits.length) { this.over = true; if (this.onEnd) this.onEnd(); return; }
    const b = this.bits[this.at];
    if (b.mark !== this.mark) { this.mark = b.mark; if (this.onMark && b.mark !== undefined) this.onMark(b.mark); }
    this.fetch(this.at); if (this.over) return; this.fetch(this.at + 1); this.fetch(this.at + 2);
    if (b.path !== null && !this.pb) this.start();
  }
  start() {
    if (this.paused || this.over || this.pb) return;
    const b = this.bits[this.at];
    if (!b.path || !GLib.file_test(b.path, GLib.FileTest.EXISTS)) { this.again(); return; }
    this.pb = this.player.play(b.path, this.v.settings.voiceVolume / 100, played => {
      this.pb = null; if (!played) { this.again(); return; }
      this.failed = 0; if (LOG) { const f = Gio.File.new_for_path(LOG).append_to(0, null); f.write_all(enc.encode(b.who + ": " + b.text + "\n"), null); f.close(null); }
      this.step();
    });
  }
  // A piece that could not be made or played is made again, so that nothing is left out.
  again() {
    const b = this.bits[this.at];
    if (++b.tries < 4) { b.path = null; b.asked = false; this.fetch(this.at); return; }
    if (++this.failed < 3) { this.step(); return; }
    this.stop(); if (this.onEnd) this.onEnd("no voice");
  }
  pause() { if (this.over) return; this.paused = true; if (this.pb) this.pb.pause(); }
  resume() { if (this.over || !this.paused) return; this.paused = false; if (this.pb) this.pb.resume(); else if (this.bits[this.at] && this.bits[this.at].path !== null) this.start(); }
  stop() { this.over = true; if (this.pb) { this.pb.finish(); this.pb = null; } }
}

// ---- The window -----------------------------------------------------------------------------------
const TABS = [["courses", "_Courses"], ["books", "Text_books"], ["study", "S_tudy Guide"], ["progress", "My _Progress"], ["account", "Sign _In and Save Progress"], ["settings", "Setti_ngs"]];
class Win {
  constructor(app) {
    this.store = loadStore(); this.user = ""; this.signedIn = false; this.guest = NS.newProgress();
    this.settings = fillSettings({}); this.voices = new Voices(this.settings);
    this.main = null; this.aside = null; this.lastTold = []; this.rng = NS.makeRng((Date.now() ^ 0x5eed) >>> 0);
    this.win = new Gtk.ApplicationWindow({ application: app, title: NAME, default_width: 1020, default_height: 780, icon_name: APP_ID });
    this.css = new Gtk.CssProvider();
    Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), this.css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    const outer = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    this.stack = new Gtk.Stack({ vexpand: true });
    this.status = new Gtk.Label({ label: "", wrap: true, xalign: 0, margin: 8 }); this.status.get_style_context().add_class("status");
    outer.pack_start(this.stack, true, true, 0); outer.pack_start(this.status, false, false, 0); this.win.add(outer);
    this.win.connect("key-press-event", (_w, ev) => this.onKey(ev));
    this.win.connect("set-focus", (_w, w) => this.onFocus(w));
    this.win.connect("destroy", () => this.shut());
    this.applyStyle(); this.signInPage(true); this.win.show_all();
  }

  // ---- speaking
  who(kind) { const r = this.settings.reader; return r !== "both" ? r : kind === "lesson" || kind === "question" ? "marshall" : "cristy"; }
  hush() { if (this.aside) { this.aside.stop(); this.aside = null; } if (this.main) { this.main.stop(); this.main = null; } this.voices.forget(); this.held = false; this.markPara(-1); this.pauseLabel(); }
  // Says a list of parts, and stops whatever was being said.
  tell(parts, onMark, onEnd) {
    this.hush(); this.lastTold = parts.filter(p => p.mark === undefined); this.listing = false;
    if (SELFTEST) this.told = parts.map(p => p.text).join(" ");
    if (!this.settings.voice || SILENT) return;
    const t = new Track(this.voices, parts, onMark, why => { if (this.main === t || !this.main) { this.main = null; this.markPara(-1); this.pauseLabel(); if (why) this.show("The voices are not working on this computer. You can still read everything on the page."); else if (onEnd) onEnd(); } }, this.voices.reader);
    if (!t.over) this.main = t;
    this.pauseLabel();
  }
  show(text) { this.status.set_text(text); }
  say(text, kind) { this.show(text); this.tell([{ text: text, who: this.who(kind || "menu") }]); }
  // Says a page: the text, and then everything else on it, such as every course or lesson in a
  // list. Moving to a button stops the list. A screen reader user hears the list from the screen reader.
  sayPage(text, kind) {
    this.show(text); const who = this.who(kind || "menu"), parts = [{ text: text, who: who }];
    if (this.settings.speakMenus) this.widgets.forEach(w => { const t = this.wordsOf(w); if (t && !text.includes(t.replace(/\.$/, ""))) parts.push({ text: t + (/[.!?]$/.test(t) ? "" : "."), who: who }); });
    this.tell(parts); this.listing = parts.length > 1;
  }
  wordsOf(w) {
    if (w instanceof Gtk.Label) return w.get_text();
    if (w instanceof Gtk.Button) { const t = Atk.Object.prototype.get_name.call(w.get_accessible()) || ""; return w instanceof Gtk.RadioButton ? t + (w.get_active() ? ", chosen" : "") : w instanceof Gtk.CheckButton ? t + (w.get_active() ? ", on" : ", off") : t; }
    if (w instanceof Gtk.Box) return w.get_children().map(c => (c instanceof Gtk.Scale ? String(Math.round(c.get_value())) : c instanceof Gtk.Label ? c.get_text() : "")).filter(x => x).join(" ");
    return "";
  }
  // Says the name of a button. A page that is being read waits, and then goes on.
  murmur(text) {
    if (!this.settings.voice || SILENT) return;
    if (this.aside) this.aside.stop();
    if (this.listing && this.main) { this.main.stop(); this.main = null; this.listing = false; }
    if (this.main && !this.main.paused) { this.main.pause(); this.held = true; }
    const t = new Track(this.voices, [{ text: text, who: this.who("menu") }], null, () => { if (this.aside === t || !this.aside) this.aside = null; if (this.held && this.main) this.main.resume(); this.held = false; }, this.voices.namer);
    this.aside = t.over ? null : t;
  }

  // ---- building blocks
  name(widget, name, desc) {
    const acc = widget.get_accessible();
    if (acc) { if (name) Atk.Object.prototype.set_name.call(acc, name); if (desc) Atk.Object.prototype.set_description.call(acc, desc); }
    if (desc) widget.set_tooltip_text(desc);
    return widget;
  }
  button(label, fn, desc, spoken) {
    const b = Gtk.Button.new_with_mnemonic(label);
    b.connect("clicked", () => { this.voices.effect("click"); fn(); });
    this.name(b, spoken || plain(label), desc);
    const l = b.get_child(); if (l instanceof Gtk.Label) { l.set_line_wrap(true); l.set_xalign(0); }
    return b;
  }
  label(text, cls) { const l = new Gtk.Label({ label: text, wrap: true, xalign: 0 }); if (cls) l.get_style_context().add_class(cls); if (cls === "title" || cls === "big") l.get_accessible().set_role(Atk.Role.HEADING); return l; }
  row(...widgets) { const f = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, max_children_per_line: 6, min_children_per_line: 1, homogeneous: false }); widgets.forEach(w => { f.add(w); w.get_parent().set_can_focus(false); }); return f; }
  entry(labelText, secret) {
    const box = new Gtk.Box({ spacing: 8 }), e = new Gtk.Entry({ visibility: !secret }), l = Gtk.Label.new_with_mnemonic(labelText);
    l.set_mnemonic_widget(e); this.name(e, plain(labelText).replace(/:$/, ""));
    box.pack_start(l, false, false, 0); box.pack_start(e, true, true, 0); return [box, e];
  }
  page(id, title, widgets, focus, back, tab) {
    this.hush(); this.paras = []; this.pauseButton = null; this.widgets = widgets.filter(w => w);
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin: 18 });
    if (this.signedIn && tab !== null) box.pack_start(this.row(...TABS.map(([t, label], i) => {
      const b = this.button(label, () => this.openTab(t), "Control " + (i + 1), plain(label) + " tab" + (t === tab ? ", open" : "")); if (t === tab) b.get_style_context().add_class("current"); return b;
    })), false, false, 0);
    box.pack_start(this.label(title, "title"), false, false, 0);
    widgets.forEach(w => { if (w) box.pack_start(w, false, false, 0); });
    const scroll = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER }); scroll.add(box);
    const old = this.stack.get_children(); this.scroll = scroll; this.box = box;
    this.stack.add(scroll); scroll.show_all(); this.stack.set_visible_child(scroll); old.forEach(o => o.destroy());
    this.pageId = id; this.backFn = back || null; this.win.set_title(title + " - " + NAME);
    if (focus) { this.quiet = true; focus.grab_focus(); this.quiet = false; }
  }
  onFocus(w) {
    if (!w || this.quiet) return;
    const para = (this.paras || []).indexOf(w);
    if (para >= 0) { if (this.settings.speakMenus) { if (this.settings.voice) this.readFrom(para); } else if (this.main && !this.main.paused) { this.main.pause(); this.pauseLabel(); } return; }
    if (!this.settings.speakMenus) return;
    const acc = w.get_accessible(); let text = acc ? Atk.Object.prototype.get_name.call(acc) || "" : "";
    if (w instanceof Gtk.RadioButton) text += w.get_active() ? ", chosen" : ""; else if (w instanceof Gtk.CheckButton) text += w.get_active() ? ", on" : ", off";
    if (w instanceof Gtk.Scale) text += ", " + Math.round(w.get_value());
    if (text) this.murmur(text);
  }
  applyStyle() {
    const s = this.settings.large ? 25 : 17;
    const colors = this.settings.contrast
      ? "window, scrolledwindow, viewport, box, label, flowbox, flowboxchild, textview text, entry { background: #000; color: #fff; } button { background: #000; color: #ff0; border: 3px solid #ff0; } button:focus { background: #ff0; color: #000; } button label { background: transparent; color: inherit; } .current { border-width: 7px; } .now { background: #003a8c; color: #fff; } .status { border-top: 3px solid #fff; }"
      : "window, viewport { background: #fbf5e6; color: #2b2118; } label { color: #2b2118; } button { background: #fffdf7; border: 2px solid #7a4a1d; border-radius: 10px; } button label { color: #2b2118; } button:focus { background: #ffe9b8; outline: 4px solid #1a5fb4; } .current { background: #f2d9a6; font-weight: bold; } .status { background: #efe2c4; } .para { background: #fffdf7; } .now { background: #ffe08a; } .title { color: #6b2f10; } .big { color: #6b2f10; } textview text, entry { background: #ffffff; color: #2b2118; }";
    this.css.load_from_data(`* { font-size: ${s}px; } .title { font-size: ${s + 11}px; font-weight: bold; } .big { font-size: ${s + 4}px; font-weight: bold; } .para { padding: 10px; } tooltip label { color: #fff; background: #000; } checkbutton:focus, radiobutton:focus, scale:focus, .para:focus { outline: 4px solid ${this.settings.contrast ? "#ff0" : "#1a5fb4"}; } button { padding: 8px; } ${colors}`);
  }
  persist() { return this.user ? saveStore(this.store) : true; }
  prog() { const u = this.store.users[this.user]; return u ? u.progress : this.guest; }
  celebrate() { const got = NS.newBadges(this.prog()); this.persist(); if (!got.length) return ""; later(900, () => this.voices.effect("badge")); return " New badge: " + got.map(b => b.name).join(", ") + "!"; }
  openTab(id) { if (this.signedIn) ({ courses: () => this.coursesPage(), books: () => this.booksPage(), study: () => this.studyTab(), progress: () => this.progressPage(), account: () => this.accountPage(), settings: () => this.settingsPage() })[id](); }

  // ---- pages with a text that is read aloud
  // blocks: [{ head, text }]. opts: { who, place (a key to remember where you were), done, intro }
  readingPage(id, title, blocks, opts, more, back, tab) {
    const pause = this.button("Pause", () => this.pauseOrGo(), "F6"), paras = [];
    const controls = this.row(pause, this.button("Back a paragraph", () => this.skip(-1), "F7"), this.button("Forward a paragraph", () => this.skip(1), "F8"), this.button("Start again", () => this.readFrom(0)));
    const body = blocks.map(b => {
      if (b.head) { const h = this.label(b.text, "big"); paras.push(h); return h; }
      const l = new Gtk.Label({ label: b.text, wrap: true, xalign: 0, selectable: true, can_focus: true }); l.get_style_context().add_class("para"); paras.push(l); return l;
    });
    this.page(id, title, [controls, ...body, ...more], pause, back, tab);
    this.paras = paras; this.blocks = blocks; this.reading = opts; this.pauseButton = pause; this.title = title;
    const p = this.prog(), from = opts.place && p.place[opts.place] < blocks.length ? p.place[opts.place] : 0;
    this.show(title + ". " + (from ? "Going on where you stopped." : ""));
    this.nowAt = from; this.pauseLabel();
    const intro = title + "." + (opts.intro ? " " + opts.intro : "") + (from ? " Going on where you stopped." : "");
    if (this.settings.autoRead) this.readFrom(from, intro); else this.tell([{ text: intro + " Press Read aloud to listen.", who: this.who(opts.kind) }]);
  }
  readFrom(i, intro) {
    if (!this.settings.voice) { this.say("The voices are off. Press F2 to turn them on."); return; }
    const o = this.reading, who = this.who(o.kind), parts = intro ? [{ text: intro, who: who }] : [];
    for (let k = i; k < this.blocks.length; k++) parts.push({ text: (this.blocks[k].say || this.blocks[k].text) + (this.blocks[k].head && !/[.!?]$/.test(this.blocks[k].text) ? "." : ""), who: who, mark: k });
    if (o.after) parts.push({ text: o.after, who: who });
    this.nowAt = i;
    this.tell(parts, k => { this.nowAt = k; if (o.place && k > 0) { this.prog().place[o.place] = k; this.persist(); } this.markPara(k); }, () => { this.nowAt = 0; if (o.place) delete this.prog().place[o.place]; if (o.done) o.done(); this.persist(); });
  }
  markPara(k) {
    (this.paras || []).forEach((w, i) => { const c = w.get_style_context(); if (i === k) c.add_class("now"); else c.remove_class("now"); });
    const w = (this.paras || [])[k]; if (!w) return;
    const [ok, , y] = w.translate_coordinates(this.box, 0, 0), adj = this.scroll.get_vadjustment();
    if (ok && (y < adj.get_value() || y + w.get_allocated_height() > adj.get_value() + adj.get_page_size())) adj.set_value(Math.max(0, y - 40));
  }
  // Changes the words in the label that is there. Button.set_label makes a new label: GTK then took
  // the old one for the name of the button, and crashed when a screen reader asked about it.
  pauseLabel() { if (!this.pauseButton) return; const t = !this.main ? "Read aloud" : this.main.paused && !this.held ? "Go on reading" : "Pause"; const l = this.pauseButton.get_child(); if (l.get_text() !== t) l.set_text(t); this.name(this.pauseButton, t); }
  pauseOrGo() {
    if (this.aside) { this.aside.stop(); this.aside = null; }
    if (!this.main) { if (this.pauseButton) this.readFrom(this.nowAt || 0); return; }
    if (this.main.paused && !this.held) this.main.resume(); else this.main.pause();
    this.held = false; this.pauseLabel(); this.show(this.main.paused ? "Paused. Press F6 to go on." : "Reading.");
  }
  skip(d) { if (!this.pauseButton) return; let i = Math.max(0, Math.min(this.blocks.length - 1, (this.nowAt || 0) + d)); if (d < 0 && i > 0 && this.blocks[i].head) i--; this.readFrom(i); }

  // ---- sign in
  signInPage(first, carry) {
    this.carry = carry || null;      // a guest's progress, to add to the name they choose
    this.signedIn = false;
    const names = Object.keys(this.store.users).sort((a, b) => (b === this.store.last) - (a === this.store.last) || a.localeCompare(b));
    const people = names.map(n => this.button(n.replace(/_/g, "__"), () => this.signIn(n), this.store.users[n].salt ? "Has a password" : null, "Learn as " + n));
    const fresh = this.button("_New learner", () => this.newLearnerPage(), "Your progress will be saved");
    this.page("signin", "Welcome to " + NAME, [this.label(carry ? "Choose your name. What you did as a guest will be added to it." : names.length ? "Who is learning today? Choose your name." : "Make a new learner to save your progress, or learn as a guest."), ...people, fresh,
      this.button("Learn as a _guest", () => this.useLearner(""), "Nothing is saved"), this.button("_Help", () => this.helpPage(() => this.signInPage())), this.button("_Quit", () => this.win.destroy())], people[0] || fresh, null, null);
    if (first) later(600, () => this.voices.effect("hello"));
    this.show(carry ? "Choose your name. What you did as a guest will be added to it." : "Who is learning today?");
    if (carry) { this.say("Choose your name. What you did as a guest will be added to it."); return; }
    this.tell(first ? [{ text: "Welcome to " + NAME + "! I am Cristy.", who: "cristy" }, { text: "And I am Marshall. We will read everything to you.", who: "marshall" }, { text: "Choose your name, make a new learner, or learn as a guest. Press F1 for help.", who: this.who("menu") }] : [{ text: "Who is learning today? Choose your name, make a new learner, or learn as a guest.", who: this.who("menu") }]);
  }
  signIn(name) {
    const u = this.store.users[name]; if (!u.salt) { this.useLearner(name); return; }
    const [box, e] = this.entry("_Password:", true);
    const ok = this.button("_Sign in", () => { if (hashPin(e.get_text(), u.salt) === u.hash) this.useLearner(name); else { this.voices.effect("wrong"); this.say("That password is not right. Try again."); e.set_text(""); this.quiet = true; e.grab_focus(); this.quiet = false; } });
    e.connect("activate", () => ok.clicked());
    this.page("password", "Password for " + name, [box, ok, this.button("_Back", () => this.signInPage())], e, () => this.signInPage(), null);
    this.say("Type the password for " + name + ", then press Enter.");
  }
  newLearnerPage(keep) {
    const [nb, name] = this.entry("_Name:", false), [pb, pin] = this.entry("_Password, if you want one:", true), [pb2, pin2] = this.entry("_Type the password again:", true);
    const back = () => (this.signedIn ? this.accountPage() : this.signInPage());
    const make = this.button("_Make my learner", () => {
      const n = name.get_text().trim();
      const err = !n ? "Type your name first." : n.length > 30 ? "Use a shorter name, 30 letters or fewer." : Object.keys(this.store.users).some(k => k.toLowerCase() === n.toLowerCase()) ? "There is already a learner called " + n + "." : pin.get_text() !== pin2.get_text() ? "The two passwords are not the same." : "";
      if (err) { this.voices.effect("wrong"); this.say(err); return; }
      const salt = pin.get_text() ? GLib.uuid_string_random() : "";
      this.store.users[n] = { salt: salt, hash: salt ? hashPin(pin.get_text(), salt) : "", settings: Object.assign({}, this.settings), progress: keep ? this.guest : NS.newProgress() };
      this.useLearner(n, keep ? "kept" : true);
    });
    name.connect("activate", () => pin.grab_focus()); pin2.connect("activate", () => make.clicked());
    this.page("newlearner", "New learner", [nb, pb, pb2, make, this.button("_Back", back)], name, back, null);
    this.say("Type your name. A password is only needed if you want one. Then choose Make my learner.");
  }
  useLearner(name, fresh) {
    const carry = this.carry; this.carry = null; this.user = name; this.signedIn = true; let saved = true;
    if (name) { const u = this.store.users[name]; u.settings = fillSettings(u.settings); u.progress = NS.fixProgress(u.progress); if (carry && !fresh) NS.mergeProgress(u.progress, carry); this.settings = u.settings; this.store.last = name; saved = saveStore(this.store); }
    else { this.settings = fillSettings(this.settings); this.guest = NS.newProgress(); }
    this.voices.settings = this.settings; this.applyStyle();
    this.every = false;
    const greet = !saved ? "Your progress could not be saved on this computer. The disk may be full." : name ? (fresh ? "Welcome, " : "Welcome back, ") + name + "!" + (carry || fresh === "kept" ? " Your guest progress is saved under your name." : "") : "Hello, guest! Your progress will not be saved.";
    if (this.prog().level) this.coursesPage(greet); else this.levelPage(greet);
  }

  // ---- levels
  levelPage(greet) {
    const p = this.prog(), back = p.level ? () => this.coursesPage() : null;
    const items = NS.LEVELS.map((name, i) => { const n = i + 1, s = NS.levelStats(p, n); return this.button(name + (n === p.level ? ", your level now" : "") + (s.finished ? ", " + s.finished + " of " + s.courses + " courses finished" : ""), () => { p.level = n; this.every = false; const ok = this.persist(); this.coursesPage(name + "." + (ok ? "" : " It could not be saved.")); }, NS.levelCourses(n).map(c => c.title).join(", ")); });
    const text = "Choose your level, from first grade through college. You can change it at any time, and your scores are kept.";
    this.page("level", "Choose your level", [this.label(text), ...items, back ? this.button("_Back", back) : null], items[(p.level || 1) - 1], back, "courses");
    this.sayPage((greet ? greet + " " : "") + text);
  }
  // The courses to list: those of the learner's level, or all of them under a heading for each level. The courses for every level come last.
  listed(make) {
    const p = this.prog(), buttons = [], out = [], add = c => { const b = make(c); buttons.push(b); out.push(b); };
    (this.every || !p.level ? NS.LEVELS.map((x, i) => i + 1) : [p.level]).forEach(n => { if (this.every) out.push(this.label(NS.levelName(n), "big")); NS.levelCourses(n).forEach(c => { add(c); }); });
    out.push(this.label("For every level", "big")); NS.sharedCourses().forEach(add);
    return [out, buttons];
  }
  levelButtons(again) {
    const p = this.prog();
    return [this.label("Levels", "big"), this.button("Change my _level", () => this.levelPage(), "Your level is " + (NS.levelName(p.level) || "not chosen yet")),
      this.button(this.every && p.level ? "Show only _my level, " + NS.levelName(p.level) : "Show _every level", () => { this.every = !this.every; again(); })];
  }
  here() { const p = this.prog(); return this.every || !p.level ? "every level" : NS.levelName(p.level); }

  // ---- courses
  coursesPage(greet) {
    const p = this.prog(), o = this.every || !p.level ? NS.overall(p) : NS.levelStats(p, p.level), last = NS.COURSES.find(c => c.id === p.last), items = [], more = this.every || !p.level ? "" : " There are also " + NS.sharedCourses().length + " courses for every level, at the end of the list.";
    if (last && NS.nextStep(p, last)) items.push(this.button("_Go on with " + last.title, () => this.coursePage(last)));
    const [list, buttons] = this.listed(c => { const s = NS.courseStats(p, c); return this.button(c.number + ". " + c.title + (s.percent ? ", " + s.percent + " percent done" : ""), () => this.coursePage(c), c.about); }), focus = items[0] || buttons[0];
    this.page("courses", "Courses", [this.label("Level: " + this.here() + ". You have finished " + o.finished + " of " + o.courses + " courses." + more + " Choose a course."), ...items, ...list, ...this.levelButtons(() => this.coursesPage())], focus, null, "courses");
    this.sayPage((greet ? greet + " " : "") + "There are " + o.courses + " courses in " + this.here() + ". You have finished " + o.finished + "." + more + " Choose a course.");
  }
  coursePage(c) {
    const p = this.prog(), next = NS.nextStep(p, c), items = [this.label(NS.levelOf(c) + ". " + c.about), this.label(NS.courseSummary(p, c) + ".")]; p.last = c.id; this.persist();
    const word = { book: "Read chapter ", lesson: "Take lesson ", quiz: "Take the quiz for lesson " };
    const nextText = !next ? "" : next.kind === "exam" ? "Take the final exam" : word[next.kind] + next.lesson.number + ": " + next.lesson.title;
    const go = next ? this.button("_Next: " + nextText, () => (next.kind === "exam" ? this.examIntro(c) : next.kind === "book" ? this.bookPage(next.lesson) : next.kind === "lesson" ? this.lessonPage(next.lesson) : this.startQuiz("quiz", next.lesson))) : null;
    const book = this.button("Open the text_book", () => this.bookContents(c));
    items.push(go, book, this.label("Lessons", "big"));
    c.lessons.forEach(l => items.push(this.button("Lesson " + l.number + ": " + l.title + (NS.quizPassed(p, l) ? ", quiz passed with " + p.quiz[l.id] + " percent" : p.quiz[l.id] !== undefined ? ", quiz best " + p.quiz[l.id] + " percent" : ""), () => this.lessonPage(l))));
    items.push(this.label("Before you finish", "big"), this.button("_Study guide for this course", () => this.studyCourse(c)), this.button("_Final exam" + (p.exam[c.id] !== undefined ? ", best " + p.exam[c.id] + " percent" : ""), () => this.examIntro(c)), this.button("Back to _all courses", () => this.coursesPage()));
    this.page("course", c.title, items, go || book, () => this.coursesPage(), "courses");
    this.sayPage(c.title + ". " + c.about + " " + NS.courseSummary(p, c) + "." + (next ? " Next: " + nextText + "." : " You have finished this course!"));
  }

  // ---- textbooks
  booksPage() {
    const p = this.prog(), [list, buttons] = this.listed(c => this.button(c.title + (NS.courseStats(p, c).read ? ", " + NS.courseStats(p, c).read + " of " + c.lessons.length + " chapters read" : ""), () => this.bookContents(c, true), c.about));
    this.page("books", "Textbooks", [this.label("There is a textbook for every course. These are for " + this.here() + "."), ...list, ...this.levelButtons(() => this.booksPage())], buttons[0], () => this.coursesPage(), "books");
    this.sayPage("Textbooks for " + this.here() + ". There is one for every course. Choose a book.");
  }
  bookContents(c, fromTab) {
    const p = this.prog(), back = () => (fromTab ? this.booksPage() : this.coursePage(c));
    const items = c.lessons.map(l => this.button("Chapter " + l.number + ": " + l.title + (p.place[l.id] ? ", begun" : p.read[l.id] ? ", read" : ""), () => this.bookPage(l, fromTab)));
    this.page("contents", "Textbook: " + c.title, [...items, this.button("Go to the _course", () => this.coursePage(c)), this.button("_Back", back)], items[0], back, "books");
    this.sayPage("The " + c.title + " textbook. " + c.lessons.length + " chapters. Choose a chapter.");
  }
  bookPage(l, fromTab) {
    const nx = NS.nextLesson(l), back = () => this.bookContents(l.course, fromTab), done = () => { this.prog().read[l.id] = true; };
    const lesson = this.button("I have read it. Go to the _lesson", () => { done(); delete this.prog().place[l.id]; this.persist(); this.lessonPage(l); });
    this.readingPage("book", "Chapter " + l.number + ": " + l.title, NS.bookPage(l), { kind: "book", place: l.id, intro: "From the " + l.course.title + " textbook.", after: "That is the end of the chapter. Next comes the lesson.", done: () => { done(); this.celebrate(); } },
      [lesson, nx ? this.button("Next _chapter: " + nx.title, () => { done(); this.persist(); this.bookPage(nx, fromTab); }) : null, this.button("_Back to the chapters", back)], back, "books");
  }

  // ---- lessons, quizzes and exams
  lessonPage(l) {
    const back = () => this.coursePage(l.course); this.prog().seen[l.id] = true; this.prog().last = l.course.id; this.persist();
    this.voices.effect("page");
    this.readingPage("lesson", "Lesson " + l.number + ": " + l.title, NS.lessonPage(l), { kind: "lesson", after: "That is the lesson. When you are ready, take the quiz." },
      [this.button("Take the _quiz", () => this.startQuiz("quiz", l)), this.button("Read the text_book chapter", () => this.bookPage(l)), this.button("Study _notes for this lesson", () => this.studyLesson(l, () => this.lessonPage(l))), this.button("_Back to the course", back)], back, "courses");
  }
  examIntro(c) {
    const p = this.prog(), left = c.lessons.filter(l => !NS.quizPassed(p, l)).length, back = () => this.coursePage(c);
    const text = "The final exam has " + NS.examSize(c) + " questions from every lesson of this course. You need " + NS.PASS_EXAM + " percent to pass. You will hear your score, and the answers you missed, at the end. " + (left ? "You have not passed " + left + " of the lesson quizzes yet, so you may want to study first." : "You have passed every lesson quiz. You are ready!");
    const study = this.button("_Study first", () => this.studyCourse(c)), start = this.button("Start the _final exam", () => this.startQuiz("exam", c));
    this.page("examintro", "Final exam: " + c.title, [this.label(text), start, study, this.button("_Back to the course", back)], left ? study : start, back, "courses");
    this.sayPage("Final exam for " + c.title + ". " + text, "question");
  }
  startQuiz(kind, obj) {
    const qs = kind === "quiz" ? NS.lessonQuiz(obj, this.rng) : kind === "exam" ? NS.finalExam(obj, this.rng) : NS.practice(obj, this.rng);
    const title = (kind === "quiz" ? "Quiz: " : kind === "exam" ? "Final exam: " : "Practice: ") + obj.title;
    this.quiz = { kind: kind, obj: obj, title: title, qs: qs, i: 0, right: 0, missed: [], back: kind === "quiz" ? () => this.lessonPage(obj) : kind === "exam" ? () => this.coursePage(obj) : () => this.studyCourse(obj) };
    this.questionPage(title + ". " + qs.length + " questions.");
  }
  questionPage(intro) {
    const z = this.quiz, q = z.qs[z.i], tab = z.kind === "practice" ? "study" : "courses"; this.answered = false;
    const choices = q.choices.map((c, i) => this.button((i + 1) + ". " + c.replace(/_/g, "__"), () => this.answer(c)));
    this.page("question", z.title, [this.label("Question " + (z.i + 1) + " of " + z.qs.length, "big"), this.label(q.q), ...choices, this.button("_Stop this " + (z.kind === "exam" ? "exam" : "quiz"), () => z.back(), "Your answers will not be saved")], choices[0], () => z.back(), tab);
    this.show("Question " + (z.i + 1) + ". " + q.q);
    this.tell([...(intro ? [{ text: intro, who: this.who("question") }] : []), { text: "Question " + (z.i + 1) + ". " + q.q, who: this.who("question") }, ...q.choices.map((c, i) => ({ text: "Number " + (i + 1) + ": " + c + ".", who: this.who("answer") }))]);
  }
  answer(choice) {
    const z = this.quiz; if (this.answered) return; this.answered = true;
    const q = z.qs[z.i], right = choice === q.answer, last = z.i + 1 >= z.qs.length;
    if (right) z.right++; else z.missed.push({ q: q, said: choice });
    const go = () => { if (last) this.quizDone(); else { z.i++; this.questionPage(); } };
    if (z.kind === "exam") { this.voices.effect("page"); go(); return; }
    this.voices.effect(right ? "right" : "wrong");
    const text = (right ? "Right! " : "Not quite. The answer is " + q.answer + ". ") + q.why, next = this.button(last ? "See my _score" : "_Next question", go);
    this.page("answer", z.title, [this.label("Question " + (z.i + 1) + " of " + z.qs.length + ": " + q.q), this.label(text, "big"), next], next, () => z.back(), z.kind === "practice" ? "study" : "courses");
    this.say(text, "answer");
  }
  quizDone() {
    const z = this.quiz, r = NS.record(this.prog(), z.kind, z.obj.id, z.right, z.qs.length), badge = this.celebrate();
    this.voices.effect(r.passed ? "fanfare" : "page");
    const need = z.kind === "exam" ? NS.PASS_EXAM : NS.PASS_QUIZ;
    const text = "You got " + z.right + " of " + z.qs.length + " right. That is " + r.pct + " percent. " +
      (z.kind === "practice" ? (r.pct >= NS.PASS_EXAM ? "You are ready for the final exam!" : "Keep studying. You are getting there.") : r.passed ? (z.kind === "exam" ? "You passed the final exam. Congratulations! You finished " + z.obj.title + "." : "You passed!") : "You need " + need + " percent to pass. Study a little, and try again.") + (r.better ? " It is your new best score." : "") + badge;
    const items = [this.label(text, "big")]; let focus;
    if (z.kind === "quiz") {
      const nx = NS.nextLesson(z.obj), c = z.obj.course;
      focus = !r.passed ? this.button("Study _notes for this lesson", () => this.studyLesson(z.obj, () => this.lessonPage(z.obj))) : nx ? this.button("_Next: read chapter " + nx.number + ", " + nx.title, () => this.bookPage(nx)) : this.button("_Next: study for the final exam", () => this.studyCourse(c));
      items.push(focus, this.button("_Try this quiz again", () => this.startQuiz("quiz", z.obj)), this.button("_Back to the course", () => this.coursePage(c)));
    } else {
      focus = z.kind === "exam" ? this.button("_Back to the course", () => this.coursePage(z.obj)) : this.button("_Back to the study guide", () => this.studyCourse(z.obj));
      items.push(focus, this.button("_Try again with new questions", () => this.startQuiz(z.kind, z.obj)));
      if (z.kind === "practice") items.push(this.button("Take the _final exam", () => this.examIntro(z.obj)));
    }
    const parts = [{ text: text, who: this.who("question") }];
    if (z.kind === "exam" && z.missed.length) {
      items.push(this.label("Questions you missed", "big")); parts.push({ text: "Questions you missed.", who: this.who("question") });
      z.missed.forEach(m => { const l = this.label(m.q.q + " You said: " + m.said + ". The answer is: " + m.q.answer + ". " + m.q.why + " See lesson " + m.q.lesson.number + ", " + m.q.lesson.title + "."); l.set_selectable(true); l.get_style_context().add_class("para"); items.push(l); parts.push({ text: m.q.q, who: this.who("question") }, { text: "You said: " + m.said + ". The answer is: " + m.q.answer + ". " + m.q.why + " See lesson " + m.q.lesson.number + ", " + m.q.lesson.title + ".", who: this.who("answer") }); });
    }
    this.page("result", "Your score", items, focus, () => (z.kind === "quiz" ? this.coursePage(z.obj.course) : z.back()), z.kind === "practice" ? "study" : "courses");
    this.show(text); this.tell(parts);
  }

  // ---- study guide
  studyTab() {
    const p = this.prog(), [list, buttons] = this.listed(c => this.button(c.title + (NS.examPassed(p, c) ? ", exam passed" : ""), () => this.studyCourse(c)));
    this.page("study", "Study Guide", [this.label("Use the study guide before your final exam. These are for " + this.here() + ". Choose a course."), ...list, ...this.levelButtons(() => this.studyTab())], buttons[0], () => this.coursesPage(), "study");
    this.sayPage("Study Guide for " + this.here() + ". Use it before your final exam. It has the words, dates and facts to remember, and practice questions. Choose a course.");
  }
  studyCourse(c) {
    const p = this.prog(), all = this.button("Read the _whole study guide", () => this.studyAll(c));
    const items = [all, this.button("_Practice quiz, 10 questions", () => this.startQuiz("practice", c), "It does not count toward your score"), this.label("One lesson at a time", "big"),
      ...c.lessons.map(l => this.button("Lesson " + l.number + ": " + l.title + (p.notes[l.id] ? ", with my notes" : ""), () => this.studyLesson(l, () => this.studyCourse(c)))), this.button("Take the _final exam", () => this.examIntro(c)), this.button("Go to the _course", () => this.coursePage(c)), this.button("_Back to every study guide", () => this.studyTab())];
    this.page("studycourse", "Study Guide: " + c.title, items, all, () => this.studyTab(), "study");
    this.sayPage("Study guide for " + c.title + ". Read the whole guide, take a practice quiz, or choose one lesson.");
  }
  studyAll(c) {
    const back = () => this.studyCourse(c);
    this.readingPage("studyall", "Whole study guide: " + c.title, NS.studyCourse(c, this.prog()), { kind: "study", place: "study-" + c.id, after: "That is the whole study guide. Good luck on your exam!" },
      [this.button("_Practice quiz", () => this.startQuiz("practice", c)), this.button("Take the _final exam", () => this.examIntro(c)), this.button("_Back", back)], back, "study");
  }
  studyLesson(l, back) {
    const p = this.prog(), view = new Gtk.TextView({ wrap_mode: Gtk.WrapMode.WORD_CHAR, accepts_tab: false, height_request: 110 }), buf = view.get_buffer();
    buf.set_text(p.notes[l.id] || "", -1); this.name(view, "My notes for this lesson");
    const save = this.button("Sa_ve my notes", () => { const [s, e] = buf.get_bounds(), t = buf.get_text(s, e, false).trim(); if (t) p.notes[l.id] = t; else delete p.notes[l.id]; const badge = this.celebrate(), ok = this.persist(); this.say(!ok ? "Your notes could not be saved on this computer." : t ? "Your notes are saved." + (this.user ? "" : " You are a guest, so they last until you close the app.") + badge : "Your notes are empty now."); });
    this.readingPage("studylesson", "Study notes: " + l.title, NS.studyPage(l, p), { kind: "study" },
      [this.label("My notes", "big"), view, save, this.button("Open the _lesson", () => this.lessonPage(l)), this.button("Read the text_book chapter", () => this.bookPage(l)), this.button("_Back", back)], back, "study");
  }

  // ---- progress, account, settings, help
  progressPage() {
    const p = this.prog(), o = NS.overall(p), badges = NS.badgeList(), mine = badges.filter(b => p.badges.includes(b.id)), begun = NS.COURSES.filter(c => NS.courseStats(p, c).percent > 0);
    const lv = p.level ? NS.levelStats(p, p.level) : null, text = (lv ? "Your level is " + NS.levelName(p.level) + ". You have finished " + lv.finished + " of its " + lv.courses + " courses. In all levels, you" : "You") + " have passed " + o.done + " of " + o.lessons + " lesson quizzes and " + o.finished + " of " + o.courses + " final exams. You have " + o.points + " points and " + mine.length + " badges.";
    const items = begun.map(c => this.button(c.title + ": " + NS.courseStats(p, c).percent + " percent. " + NS.courseSummary(p, c), () => this.coursePage(c)));
    const more = [this.label("My badges", "big"), this.label(mine.length ? mine.map(b => b.name).join(", ") + "." : "None yet. Pass your first lesson quiz to earn one."), this.label("Badges to earn", "big"), this.label(badges.filter(b => !mine.includes(b) && !/^(course|level)-/.test(b.id)).map(b => b.name + ": " + b.about).join("\n") + "\nAlso a badge for each final exam you pass, and for each level you finish.")];
    const back = this.button("_Back to all courses", () => this.coursesPage());
    this.page("progress", "My Progress", [this.label(text), this.label("Courses you have begun", "big"), ...(items.length ? items : [this.label("None yet.")]), ...more, back], items[0] || back, () => this.coursesPage(), "progress");
    this.sayPage("My Progress. " + text + (mine.length ? " Your badges are: " + mine.map(b => b.name).join(", ") + "." : ""));
  }
  accountPage() {
    const items = [], saved = this.persist(); let text;
    if (this.user) this.voices.effect(saved ? "star" : "wrong");
    if (this.user) {
      text = (saved ? "Your progress is saved. " : "Your progress could not be saved. The disk may be full. ") + "You are signed in as " + this.user + ". It also saves by itself as you learn.";
      items.push(this.button("_Save now", () => { const ok = this.persist(); this.voices.effect(ok ? "star" : "wrong"); this.say(ok ? "Saved. Your progress is safe." : "It could not be saved. The disk may be full."); }), this.button("_Change my password", () => this.passwordPage()), this.button("S_witch learner", () => this.signInPage()), this.button("Make a _new learner", () => this.newLearnerPage()));
    } else { text = "You are a guest, so your progress is not saved yet."; items.push(this.button("_Make a learner and keep my progress", () => this.newLearnerPage(true)), this.button("Sign _in to my name and keep my progress", () => this.signInPage(false, this.guest)), this.button("Sign in as someone _else", () => this.signInPage())); }
    this.page("account", "Sign In and Save Progress", [this.label(text), ...items, this.label("Your progress stays on this computer, in " + PROFILES)], items[0], () => this.coursesPage(), "account");
    this.sayPage("Sign In and Save Progress. " + text);
  }
  // Control S: saves without leaving the page. A guest is taken to the page to sign in.
  saveNow() {
    if (!this.signedIn) { this.say("Choose your name first, or make a new learner. Then your progress can be saved."); return; }
    if (!this.user) { this.accountPage(); return; }
    const ok = this.persist(), text = ok ? "Your progress is saved." : "Your progress could not be saved. The disk may be full.";
    this.voices.effect(ok ? "star" : "wrong"); this.show(text);
    if (this.main && this.pauseButton) this.murmur(text); else this.say(text);
  }
  passwordPage() {
    const u = this.store.users[this.user], [ob, old] = this.entry("_Old password:", true), [pb, pin] = this.entry("_New password, or empty for none:", true), [pb2, pin2] = this.entry("_Type the new password again:", true), back = () => this.accountPage();
    const ok = this.button("_Change password", () => {
      const err = u.salt && hashPin(old.get_text(), u.salt) !== u.hash ? "The old password is not right." : pin.get_text() !== pin2.get_text() ? "The two new passwords are not the same." : "";
      if (err) { this.voices.effect("wrong"); this.say(err); return; }
      u.salt = pin.get_text() ? GLib.uuid_string_random() : ""; u.hash = u.salt ? hashPin(pin.get_text(), u.salt) : ""; const saved = this.persist(); this.accountPage(); this.say(!saved ? "It could not be saved." : u.salt ? "Your new password is saved." : "Your password is removed.");
    });
    this.page("password2", "Change my password", [...(u.salt ? [ob] : []), pb, pb2, ok, this.button("_Back", back)], u.salt ? old : pin, back, "account");
    this.say(u.salt ? "Type your old password first, and then the new one twice." : "Type a new password twice.");
  }
  settingsPage() {
    const st = this.settings;
    const check = (label, key, after) => { const c = Gtk.CheckButton.new_with_mnemonic(label); c.set_active(st[key]); this.name(c, plain(label)); c.connect("toggled", () => { st[key] = c.get_active(); this.persist(); if (after) after(); this.voices.effect("click"); if (st.speakMenus) this.murmur(st[key] ? "On" : "Off"); }); return c; };
    const scale = (label, key, lo, hi, sample) => {
      const box = new Gtk.Box({ spacing: 8 }), s = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, lo, hi, 5), l = Gtk.Label.new_with_mnemonic(label); s.set_value(st[key]); s.set_hexpand(true); l.set_mnemonic_widget(s); this.name(s, plain(label));
      s.connect("value-changed", () => { st[key] = Math.round(s.get_value()); this.persist(); if (this.scaleTimer) GLib.source_remove(this.scaleTimer); this.scaleTimer = later(350, () => { this.scaleTimer = 0; if (sample) this.tell([{ text: "This is how I sound now, at " + st[key] + " percent.", who: this.who("menu") }]); else this.voices.effect("right"); }); });
      box.pack_start(l, false, false, 0); box.pack_start(s, true, true, 0); return box;
    };
    const who = [["both", "Cristy and _Marshall take turns"], ["cristy", "C_risty reads everything"], ["marshall", "Mars_hall reads everything"]]; let group = null;
    const radios = who.map(([id, label]) => { const r = Gtk.RadioButton.new_with_mnemonic_from_widget(group, label); group = group || r; r.set_active(st.reader === id); this.name(r, plain(label)); return [id, r]; });
    radios.forEach(([id, r]) => r.connect("toggled", () => { if (!r.get_active()) return; st.reader = id; this.persist(); this.tell(id === "both" ? [{ text: "I read the textbooks and the study guide.", who: "cristy" }, { text: "And I read the lessons and ask the questions.", who: "marshall" }] : [{ text: "I will read everything to you.", who: id }]); }));
    const first = check("The _voices are on", "voice", () => { if (!st.voice) this.hush(); });
    this.page("settings", "Settings", [first, check("_Read pages aloud when they open", "autoRead"), check("Say the _buttons as I move", "speakMenus"), this.label("Who reads", "big"), ...radios.map(r => r[1]), scale("Voice s_peed", "speed", 60, 180, true), scale("Voice vo_lume", "voiceVolume", 20, 100, true),
      this.label("Sounds", "big"), check("Sound _effects", "sounds"), scale("Sound effects vol_ume", "soundVolume", 5, 100), this.label("Screen", "big"), check("Large te_xt", "large", () => this.applyStyle()), check("High _contrast colors", "contrast", () => this.applyStyle()), this.label("Level", "big"), this.button("Change my _level", () => this.levelPage(), "Your level is " + (NS.levelName(this.prog().level) || "not chosen yet")), this.button("_Help", () => this.helpPage(() => this.settingsPage()))], first, () => this.coursesPage(), "settings");
    this.sayPage("Settings. The voices, the sounds, the text size and the colors.");
  }
  helpPage(back) { this.readingPage("help", "Help", NS.HELP_TEXT, { kind: "menu" }, [this.button("_Back", back)], back, this.signedIn ? "" : null); }

  // ---- keys
  onKey(ev) {
    const name = Gdk.keyval_name(ev.get_keyval()[1]) || "", st = this.settings, mods = ev.get_state()[1], ctrl = mods & Gdk.ModifierType.CONTROL_MASK, alt = mods & Gdk.ModifierType.MOD1_MASK;
    const digit = /^(KP_)?([1-9])$/.exec(name), key = digit ? +digit[2] : 0;
    if (ctrl && name.toLowerCase() === "s") { this.saveNow(); return true; }
    if (ctrl && name.toLowerCase() === "q") { this.win.destroy(); return true; }
    if (ctrl && key >= 1 && key <= TABS.length && this.signedIn) { this.openTab(TABS[key - 1][0]); return true; }
    if (!ctrl && !alt && this.pageId === "question" && key >= 1 && key <= this.quiz.qs[this.quiz.i].choices.length) { this.answer(this.quiz.qs[this.quiz.i].choices[key - 1]); return true; }
    const keys = {
      F1: () => { if (this.pageId !== "help") this.helpPage(this.signedIn ? () => this.coursesPage() : () => this.signInPage()); },
      F2: () => { st.voice = !st.voice; this.persist(); if (st.voice) this.say("The voices are on."); else { this.hush(); this.show("The voices are off."); } },
      F3: () => { st.sounds = !st.sounds; this.persist(); this.say(st.sounds ? "Sound effects are on." : "Sound effects are off."); },
      F5: () => { if (this.pauseButton) this.readFrom(this.nowAt || 0); else if (this.lastTold.length) this.tell(this.lastTold); },
      F6: () => this.pauseOrGo(), F7: () => this.skip(-1), F8: () => this.skip(1),
      Escape: () => { if (this.main || this.aside) { this.hush(); this.show("Stopped. Press Escape again to go back."); } else if (this.backFn) this.backFn(); }
    };
    if (!keys[name]) return false;
    keys[name](); return true;
  }
  shut() { if (this.closed) return; this.closed = true; this.pauseButton = null; this.paras = []; if (this.main) this.main.stop(); if (this.aside) this.aside.stop(); this.persist(); this.voices.close(); }
}

// For tests on a hidden screen: goes through every kind of page.
function selfTest(w) {
  const check = (c, m) => { if (!c) throw new Error("self test: " + m); };
  const finish = wrong => { while (w.pageId === "question" || w.pageId === "answer") { if (w.pageId === "question") { const q = w.quiz.qs[w.quiz.i]; w.answer(w.quiz.i < wrong ? q.choices.find(c => c !== q.answer) : q.answer); } else w.win.get_focus().clicked(); } };
  w.store.users.Tester = { salt: "", hash: "", settings: {}, progress: NS.newProgress() }; w.useLearner("Tester", true); check(w.pageId === "level", "a new learner chooses a level");
  NS.LEVELS.forEach((x, i) => { w.levelPage(); w.prog().level = i + 1; for (const t of ["courses", "books", "study"]) { w.every = false; w.openTab(t); check(w.win.get_focus(), x + " " + t); const [, b] = w.listed(c => c.id); check(["braille", "keller", "raycharles", "chiefjoseph", "bible"].every(id => b.filter(y => y === id).length === 1), x + " lists the courses for every level once"); } }); w.every = true; for (const t of ["courses", "books", "study"]) w.openTab(t); w.every = false; w.prog().level = 6;
  for (const t of TABS) { w.openTab(t[0]); check(w.win.get_focus(), t[0] + " has focus"); }
  for (const c of NS.COURSES) { w.coursePage(c); w.bookContents(c); w.studyCourse(c); w.studyAll(c); w.examIntro(c); for (const l of c.lessons) { w.bookPage(l); check(w.paras.length === w.blocks.length, "paragraphs"); w.lessonPage(l); w.studyLesson(l, () => w.studyTab()); } }
  const c = NS.levelCourses(6)[0], l = c.lessons[0], p = w.prog(), young = NS.levelCourses(1)[0];
  w.startQuiz("exam", young); check(w.quiz.qs.length === 10 && w.quiz.qs.every(q => q.choices.length === 3), "a short exam for first grade"); finish(0); check(NS.examPassed(p, young), "first grade exam passed");
  w.startQuiz("quiz", l); finish(0); check(w.pageId === "result" && p.quiz[l.id] === 100 && p.badges.includes("first"), "quiz saved with a badge");
  w.startQuiz("exam", c); finish(7); check(p.exam[c.id] === 65 && !NS.examPassed(p, c) && w.quiz.missed.length === 7, "exam failed at 65");
  w.startQuiz("exam", c); finish(6); check(NS.examPassed(p, c), "exam passed at 70"); w.startQuiz("practice", c); finish(1);
  w.useLearner(""); w.startQuiz("quiz", c.lessons[1]); finish(0); w.openTab("account"); w.signInPage(false, w.guest); w.signIn("Tester");
  check(w.prog().quiz[c.lessons[1].id] === 100 && w.prog().exam[c.id] === 70, "guest progress added to a name");
  w.useLearner(""); check(!Object.keys(w.guest.quiz).length, "a new guest starts empty"); w.startQuiz("quiz", l); finish(0); w.signInPage(); w.signIn("Tester"); w.saveNow();
  w.newLearnerPage(); w.passwordPage(); w.helpPage(() => w.coursesPage()); w.settings.large = w.settings.contrast = true; w.applyStyle(); w.progressPage();
  const kept = JSON.parse(readText(PROFILES)).users.Tester.progress; check(kept.exam[c.id] === 70 && kept.level === 6, "saved on disk");
  delete kept.level; w.store.users.Older = { salt: "", hash: "", settings: {}, progress: kept }; w.useLearner("Older"); check(w.pageId === "level" && w.prog().exam[c.id] === 70, "a learner from an older version keeps the scores and chooses a level");
  // The Pause button keeps its label, so a screen reader can always ask about it.
  w.lessonPage(l); const pb = w.pauseButton, kept1 = pb.get_child(), acc = pb.get_accessible();
  for (let i = 0; i < 60; i++) {
    w.main = i % 3 ? { paused: i % 3 === 1, stop: () => {} } : null; w.pauseLabel(); Atk.Action.prototype.get_keybinding.call(acc, 0); if (i % 10 === 0) System.gc();
    check(pb.get_child() === kept1 && !acc.ref_relation_set().contains(Atk.RelationType.LABELLED_BY), "the Pause button keeps its label"); check(kept1.get_text() === ["Read aloud", "Go on reading", "Pause"][i % 3], "the words on the Pause button");
  }
  w.main = null;
  print("SELFTEST OK " + NS.COURSES.length + " courses in " + NS.LEVELS.length + " levels");
}
// Is everything on every page of every course spoken?
function wordsTest(w) {
  const flat = t => t.replace(/[.!?:]+(?=\s|$)/g, "").replace(/\s+/g, " ").trim(); let pages = 0, missing = 0;
  const heard = (what, texts) => { pages++; const told = flat(w.told || ""); texts.forEach(t => { if (t && !told.includes(flat(t)) && missing++ < 10) print("NOT SPOKEN on " + what + ": " + t); }); };
  const whole = what => heard(what, w.widgets.filter(x => !(x instanceof Gtk.FlowBox || x instanceof Gtk.ScrolledWindow)).map(x => w.wordsOf(x)));
  const text = what => { heard(what, [w.title, ...w.blocks.map(b => b.say || b.text)]); if (w.paras.length !== w.blocks.length) missing++; };
  w.store.users.Tester = { salt: "", hash: "", settings: { speakMenus: true }, progress: NS.newProgress() }; w.useLearner("Tester", true); whole("levels");
  NS.LEVELS.forEach((x, i) => { w.prog().level = i + 1; for (const t of ["courses", "books", "study"]) { w.openTab(t); whole(x + " " + t); } });
  for (const t of ["progress", "account", "settings"]) { w.openTab(t); whole(t); }
  w.helpPage(() => w.coursesPage()); text("help");
  const part = +GLib.getenv("HISTORY_PART") || 0;     // three runs side by side, a third of the courses each
  for (const c of NS.COURSES.filter((x, i) => i % 3 === part)) {
    w.coursePage(c); whole(c.title); w.bookContents(c); whole("textbook of " + c.title); w.studyCourse(c); whole("study guide of " + c.title); w.studyAll(c); text("whole study guide of " + c.title); w.examIntro(c); whole("exam of " + c.title);
    const ask = (kind, obj, name) => {
      w.startQuiz(kind, obj);
      while (w.pageId === "question" || w.pageId === "answer") {
        const q = w.quiz.qs[w.quiz.i];
        if (w.pageId === "question") { heard(name + " question", [q.q, ...q.choices]); w.answer(q.choices.find(x => x !== q.answer)); }
        else { heard(name + " answer", [q.answer, q.why]); w.win.get_focus().clicked(); }
      }
      heard(name + " result", w.widgets.filter(x => x instanceof Gtk.Label).map(x => x.get_text()));
    };
    for (const l of c.lessons) { w.bookPage(l); text(l.id + " chapter"); w.lessonPage(l); text(l.id + " lesson"); w.studyLesson(l, () => {}); text(l.id + " notes"); ask("quiz", l, l.id + " quiz"); }
    ask("exam", c, c.title + " exam"); ask("practice", c, c.title + " practice");
  }
  print(missing ? "WORDS FAILED, " + missing + " texts are not spoken" : "WORDS OK: every text on " + pages + " pages is spoken");
}
// Do the voices go on and on? Reads whole study guides, stops the helper once, and takes away sound files.
function soakTest(w, done) {
  const files = () => { let n = 0; const e = Gio.File.new_for_path("/proc/self/fd").enumerate_children("standard::name", 0, null); while (e.next_file(null)) n++; e.close(null); return n; };
  w.store.users.Tester = { salt: "", hash: "", settings: { speakMenus: true }, progress: NS.newProgress() }; w.useLearner("Tester", true);
  const end = Date.now() + 45000, said = []; let i = 0, wrong = 0, first = 0, most = 0; const real = w.voices.reader.play.bind(w.voices.reader);
  const old = GLib.getenv("HISTORY_VOICE_LOG"); let from = 0;
  const next = () => {
    if (i) { const want = said.length, got = readText(old).split("\n").filter(x => x).length - from; if (want !== got) { wrong++; print("page " + i + ": " + want + " pieces, " + got + " spoken"); } }
    most = Math.max(most, files()); if (i === 2) first = files();
    if (Date.now() > end || i >= NS.COURSES.length) { print((wrong || most > first + 40 ? "SOAK FAILED" : "SOAK OK") + ": " + i + " pages, " + readText(old).split("\n").length + " pieces spoken, open files " + first + " at first, " + most + " at most"); done(); return; }
    if (i === 3) w.voices.proc.force_exit();
    const c = NS.COURSES[i++]; w.voices.effect("page"); w.voices.effect("star");
    try { from = readText(old).split("\n").filter(x => x).length; } catch (e) { from = 0; }
    said.length = 0; NS.studyCourse(c, w.prog()).forEach(b => NS.sentences(b.text).forEach(x => said.push(x)));
    const parts = NS.studyCourse(c, w.prog()).map(b => ({ text: b.text, who: "cristy" })); let n = 0;
    w.voices.reader.play = (path, v, d) => { if (++n % 25 === 0) Gio.File.new_for_path(path).delete(null); return real(path, v, d); };
    w.tell(parts, null, next);
  };
  next();
}
const app = new Gtk.Application({ application_id: APP_ID, flags: Gio.ApplicationFlags.FLAGS_NONE });
let main = null;
app.connect("activate", () => {
  if (main) { main.win.present(); return; }
  main = new Win(app);
  if (SELFTEST === "soak") { later(1500, () => soakTest(main, () => main.win.destroy())); return; }
  if (SELFTEST) later(500, () => { try { (SELFTEST === "words" ? wordsTest : selfTest)(main); } catch (e) { print("SELFTEST FAILED " + e.message + "\n" + e.stack); } main.win.destroy(); });
});
app.run([System.programInvocationName].concat(ARGV));
