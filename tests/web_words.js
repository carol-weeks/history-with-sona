// SPDX-License-Identifier: AGPL-3.0-or-later
// Run inside the page of the Windows and Android app: is every text on every page spoken?
function learner() { const w = theApp; w.store.users.Tester = { salt: "", hash: "", settings: { speakMenus: true }, progress: newProgress() }; w.useLearner("Tester", true); return w; }
function wordsTest(part) {
  const flat = t => t.replace(/[.!?:]+(?=\s|$)/g, "").replace(/\s+/g, " ").trim(), out = []; let pages = 0, missing = 0;
  const heard = (what, texts) => { pages++; const told = flat(theApp.told || ""); texts.forEach(t => { if (t && !told.includes(flat(t)) && missing++ < 10) out.push("NOT SPOKEN on " + what + ": " + t); }); };
  const w = learner(), whole = what => heard(what, [...w.box.children].filter(x => !["NAV", "H1", "TEXTAREA"].includes(x.tagName) && !x.classList.contains("row")).map(x => (x.querySelector("label") || x).textContent));
  const text = what => heard(what, [w.title, ...w.blocks.map(b => b.say || b.text)]); whole("levels");
  LEVELS.forEach((x, i) => { w.prog().level = i + 1; for (const t of ["courses", "books", "study"]) { w.openTab(t); whole(x + " " + t); } });
  for (const t of ["progress", "account", "settings"]) { w.openTab(t); whole(t); }
  w.helpPage(() => w.coursesPage()); text("help");
  for (const c of COURSES.filter((x, i) => i % 3 === part)) {
    w.coursePage(c); whole(c.title); w.bookContents(c); whole("textbook of " + c.title); w.studyCourse(c); whole("study guide of " + c.title); w.studyAll(c); text("whole study guide of " + c.title); w.examIntro(c); whole("exam of " + c.title);
    const ask = (kind, obj, name) => {
      w.startQuiz(kind, obj);
      while (w.pageId === "question" || w.pageId === "answer") {
        const q = w.quiz.qs[w.quiz.i];
        if (w.pageId === "question") { heard(name + " question", [q.q, ...q.choices]); w.answer(q.choices.find(x => x !== q.answer)); } else { heard(name + " answer", [q.answer, q.why]); document.activeElement.click(); }
      }
      heard(name + " result", [...w.box.querySelectorAll("h2, p")].map(x => x.textContent));
    };
    for (const l of c.lessons) { w.bookPage(l); text(l.id + " chapter"); w.lessonPage(l); text(l.id + " lesson"); w.studyLesson(l, () => {}); text(l.id + " notes"); ask("quiz", l, l.id + " quiz"); }
    ask("exam", c, c.title + " exam"); ask("practice", c, c.title + " practice");
  }
  return out.join("\n") + (missing ? "\nWORDS FAILED, " + missing + " texts are not spoken" : "WORDS OK: every text on " + pages + " pages is spoken");
}
// Do the voices go on and on? Real voices, played fast; every piece must be played, in order.
async function soakTest(ms) {
  const w = learner(), play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { this.defaultPlaybackRate = this.playbackRate = 12; return play.call(this); };
  let open = 0, most = 0; const make = URL.createObjectURL, drop = URL.revokeObjectURL; URL.createObjectURL = b => { most = Math.max(most, ++open); return make.call(URL, b); }; URL.revokeObjectURL = u => { open--; drop.call(URL, u); };
  const end = Date.now() + ms, out = []; let pages = 0, all = 0, wrong = 0; window.saidLog = [];
  while (Date.now() < end) {
    const parts = studyCourse(COURSES[(pages * 7) % COURSES.length], w.prog()).slice(0, 12).map((b, i) => ({ text: b.text, who: i % 2 ? "marshall" : "cristy" })); pages++;
    const want = [].concat(...parts.map(p => sentences(p.text).map(s => p.who + ": " + s))); saidLog.length = 0;
    const why = await new Promise(r => { w.tell(parts, null, r); w.voices.effect("star"); const from = Date.now(), t = setInterval(() => { const slow = Date.now() - from > 45000; if (!w.main || slow) { clearInterval(t); r(slow ? "too slow" : "ended"); } }, 100); });
    all += saidLog.length; if (saidLog.join("\n") !== want.join("\n")) { wrong++; out.push("page " + pages + " (" + why + "): " + want.length + " pieces, " + saidLog.length + " spoken"); }
  }
  return out.join("\n") + (wrong || most > 20 ? "\nSOAK FAILED" : "SOAK OK") + ": " + pages + " pages, " + all + " pieces spoken, sounds held at once " + most + ", left " + open;
}
