// SPDX-License-Identifier: AGPL-3.0-or-later
// History With Sona: the courses, textbooks, quizzes, exams, study guide and progress.
// Plain JavaScript with no screen code, so other versions of the app can share it.
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
var APP_NAME = "History With Sona", VERSION = "1.7.0";
var PASS_QUIZ = 60, PASS_EXAM = 70;
var COURSES = [];
// Level 1 is first grade, 12 is twelfth grade, and 13 is college.
var LEVELS = "First,Second,Third,Fourth,Fifth,Sixth,Seventh,Eighth,Ninth,Tenth,Eleventh,Twelfth".split(",").map(function (n) { return n + " grade"; }).concat("College");
function levelName(n) { return LEVELS[n - 1] || ""; }
function levelCourses(n) { return COURSES.filter(function (c) { return c.level === n && !c.all; }); }
// Courses written in plain words and listed for every learner, whatever the level.
function sharedCourses() { return COURSES.filter(function (c) { return c.all; }); }
function levelOf(c) { return c.all ? "For every level" : levelName(c.level); }

// ---- Reading the course files ------------------------------------------------------------
// = id | title | about | level (1 to 13)   a course ("6 all": sixth grade size, listed at every level)
// * word | meaning            a word to know
// == title                    a chapter + lesson @ date | event         a date to know
// > heading                   textbook heading   ? question | right | wrong | wrong | wrong | why
//                                                (the youngest have only two wrong answers)
// + text                      lesson paragraph   (any other line)       textbook paragraph
function loadContent(texts) {
  COURSES.length = 0;
  texts.forEach(function (text) {
    var c = null, l = null;
    text.split("\n").forEach(function (line, n) {
      line = line.trim(); if (!line) return;
      var m = /^(==|[=>+*@?])\s+(.*)$/.exec(line), kind = m ? m[1] : "", rest = m ? m[2] : line, f = rest.split("|").map(function (x) { return x.trim(); });
      function need(count) { if (f.length !== count || f.some(function (x) { return !x; })) throw new Error("Line " + (n + 1) + " needs " + count + " parts: " + line); }
      if (kind === "=") { need(4); c = { id: f[0], title: f[1], about: f[2], level: parseInt(f[3], 10), all: / all$/.test(f[3]), number: 0, lessons: [] }; if (!levelName(c.level)) throw new Error("No such level: " + line); COURSES.push(c); l = null; return; }
      if (kind === "==") { need(1); l = { course: c, title: rest, number: c.lessons.length + 1, id: c.id + "-" + (c.lessons.length + 1), book: [], lesson: [], words: [], dates: [], quiz: [] }; c.lessons.push(l); return; }
      if (kind === ">") l.book.push({ head: true, text: rest });
      else if (kind === "+") l.lesson.push({ head: false, text: rest });
      else if (kind === "*") { need(2); l.words.push({ word: f[0], means: f[1] }); }
      else if (kind === "@") { need(2); l.dates.push({ when: f[0], what: f[1] }); }
      else if (kind === "?") { need(f.length === 5 ? 5 : 6); l.quiz.push({ q: f[0], answer: f[1], wrong: f.slice(2, -1), why: f[f.length - 1], lesson: l }); }
      else l.book.push({ head: false, text: line });
    });
  });
  COURSES.sort(function (a, b) { return a.all - b.all || a.level - b.level; });
  LEVELS.forEach(function (x, i) { levelCourses(i + 1).forEach(function (c, k) { c.number = k + 1; }); });
  sharedCourses().forEach(function (c, k) { c.number = k + 1; });
  return COURSES;
}
function allLessons() { var out = []; COURSES.forEach(function (c) { out = out.concat(c.lessons); }); return out; }
function nextLesson(l) { return l.course.lessons[l.number] || null; }

// ---- Quizzes and exams ---------------------------------------------------------------------
function makeRng(seed) { var s = seed >>> 0 || 1; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffle(a, rng) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function ask(q, rng) { return { q: q.q, answer: q.answer, choices: shuffle([q.answer].concat(q.wrong), rng), why: q.why, lesson: q.lesson }; }
function wordQuestion(w, l, rng) {
  var others = [];
  l.course.lessons.forEach(function (x) { x.words.forEach(function (y) { if (y.word !== w.word) others.push(y.word); }); });
  return { q: "Which word or name fits this meaning: " + w.means + "?", answer: w.word, choices: shuffle([w.word].concat(shuffle(others, rng).slice(0, l.quiz[0].wrong.length)), rng), why: w.word + ": " + w.means + ".", lesson: l };
}
function lessonQuiz(l, rng) { return shuffle(l.quiz, rng).map(function (q) { return ask(q, rng); }); }
// Takes the same number from every lesson, as nearly as it can.
function deal(piles, count) { var out = []; for (var r = 0; out.length < count && piles.some(function (p) { return p.length > r; }); r++) piles.forEach(function (p) { if (p[r] && out.length < count) out.push(p[r]); }); return out; }
function mixed(c, rng, facts, words) {
  var a = deal(shuffle(c.lessons, rng).map(function (l) { return shuffle(l.quiz, rng).map(function (q) { return ask(q, rng); }); }), facts);
  var b = deal(shuffle(c.lessons, rng).map(function (l) { return shuffle(l.words, rng).map(function (w) { return wordQuestion(w, l, rng); }); }), words);
  return shuffle(a.concat(b), rng);
}
function examSize(c) { return c.level <= 2 ? 10 : c.level <= 5 ? 15 : c.level <= 12 ? 20 : 25; }
function finalExam(c, rng) { var n = examSize(c), facts = n * 3 / 5; return mixed(c, rng, facts, n - facts); }
function practice(c, rng) { return mixed(c, rng, 5, 5); }

// ---- Progress --------------------------------------------------------------------------------
function newProgress() { return { read: {}, seen: {}, quiz: {}, exam: {}, place: {}, notes: {}, points: 0, perfect: 0, practice: 0, badges: [], last: "", level: 0 }; }
function fixProgress(p) {
  var d = newProgress(); p = p && typeof p === "object" ? p : {};
  for (var k in d) if (!(k in p) || typeof p[k] !== typeof d[k] || p[k] === null || Array.isArray(p[k]) !== Array.isArray(d[k])) p[k] = d[k];
  return p;
}
// Adds what a guest did to a learner's own progress. The best scores win, and nothing is lost.
function mergeProgress(to, from) {
  ["quiz", "exam"].forEach(function (k) { for (var id in from[k]) if (!(to[k][id] >= from[k][id])) to[k][id] = from[k][id]; });
  ["read", "seen", "place"].forEach(function (k) { for (var id in from[k]) if (!(id in to[k])) to[k][id] = from[k][id]; });
  for (var id in from.notes) if (!to.notes[id]) to.notes[id] = from.notes[id]; else if (to.notes[id].indexOf(from.notes[id]) < 0) to.notes[id] += "\n" + from.notes[id];
  ["points", "perfect", "practice"].forEach(function (k) { to[k] += from[k]; });
  from.badges.forEach(function (b) { if (to.badges.indexOf(b) < 0) to.badges.push(b); });
  if (from.last) to.last = from.last;
  if (!to.level) to.level = from.level;
  return to;
}
function percent(right, total) { return total ? Math.round(100 * right / total) : 0; }
function quizPassed(p, l) { return (p.quiz[l.id] || 0) >= PASS_QUIZ; }
function examPassed(p, c) { return (p.exam[c.id] || 0) >= PASS_EXAM; }
function record(p, kind, id, right, total) {
  var pct = percent(right, total);
  if (kind === "practice") { p.practice++; p.points += right; return { pct: pct, passed: pct >= PASS_QUIZ, better: false }; }
  var store = kind === "exam" ? p.exam : p.quiz, before = store[id], better = before === undefined || pct > before;
  if (better) store[id] = pct;
  p.points += right * (kind === "exam" ? 2 : 1);
  if (pct === 100) p.perfect++;
  return { pct: pct, passed: pct >= (kind === "exam" ? PASS_EXAM : PASS_QUIZ), better: better && before !== undefined };
}
function courseStats(p, c) {
  var done = c.lessons.filter(function (l) { return quizPassed(p, l); }).length, read = c.lessons.filter(function (l) { return p.read[l.id]; }).length;
  var total = c.lessons.length * 2 + 1, got = done + read + (examPassed(p, c) ? 1 : 0);
  return { lessons: c.lessons.length, done: done, read: read, exam: p.exam[c.id], passed: examPassed(p, c), percent: percent(got, total) };
}
function courseSummary(p, c) {
  var s = courseStats(p, c);
  return s.read + " of " + s.lessons + " textbook chapters read, " + s.done + " of " + s.lessons + " lesson quizzes passed, " + (s.passed ? "final exam passed with " + s.exam + " percent" : s.exam !== undefined ? "final exam best " + s.exam + " percent" : "final exam not taken yet");
}
function nextStep(p, c) {
  for (var i = 0; i < c.lessons.length; i++) { var l = c.lessons[i]; if (!p.read[l.id] && !quizPassed(p, l)) return { kind: "book", lesson: l }; if (!quizPassed(p, l)) return p.seen[l.id] ? { kind: "quiz", lesson: l } : { kind: "lesson", lesson: l }; }
  return examPassed(p, c) ? null : { kind: "exam" };
}
function overall(p) {
  return { courses: COURSES.length, finished: COURSES.filter(function (c) { return examPassed(p, c); }).length, lessons: allLessons().length, done: allLessons().filter(function (l) { return quizPassed(p, l); }).length, points: p.points };
}
function levelStats(p, n) { var all = levelCourses(n), done = all.filter(function (c) { return examPassed(p, c); }).length; return { courses: all.length, finished: done }; }
function badgeList() {
  var list = [
    { id: "first", name: "First Step in Time", about: "Pass your first lesson quiz.", test: function (p, o) { return o.done >= 1; } },
    { id: "reader", name: "Bookworm", about: "Read 10 textbook chapters.", test: function (p) { return Object.keys(p.read).length >= 10; } },
    { id: "ten", name: "Time Traveler", about: "Pass 10 lesson quizzes.", test: function (p, o) { return o.done >= 10; } },
    { id: "fifty", name: "Keeper of Stories", about: "Pass 50 lesson quizzes.", test: function (p, o) { return o.done >= 50; } },
    { id: "perfect", name: "Perfect Score", about: "Get every question right in a quiz or exam.", test: function (p) { return p.perfect >= 1; } },
    { id: "notes", name: "Note Taker", about: "Write a note of your own in the Study Guide.", test: function (p) { return Object.keys(p.notes).length >= 1; } },
    { id: "study", name: "Well Prepared", about: "Finish 5 practice quizzes in the Study Guide.", test: function (p) { return p.practice >= 5; } },
    { id: "all", name: "Master of History", about: "Pass the final exam of every course.", test: function (p, o) { return o.finished >= o.courses; } }
  ];
  LEVELS.forEach(function (name, i) { list.push({ id: "level-" + (i + 1), name: name + " Finished", about: "Pass every final exam in " + name + ".", test: function (p) { var s = levelStats(p, i + 1); return s.finished === s.courses; } }); });
  COURSES.forEach(function (c) { list.push({ id: "course-" + c.id, name: "Graduate of " + c.title, about: "Pass the final exam.", test: function (p) { return examPassed(p, c); } }); });
  return list;
}
function newBadges(p) { var o = overall(p), got = badgeList().filter(function (b) { return p.badges.indexOf(b.id) < 0 && b.test(p, o); }); got.forEach(function (b) { p.badges.push(b.id); }); return got; }

// ---- What is on a page: lists of { head, text } ------------------------------------------------
function H(t) { return { head: true, text: t }; }
function P(t) { return { head: false, text: t }; }
function datePart(l) { return l.dates.length ? [H("Dates to know")].concat(l.dates.map(function (d) { return P(d.when + ": " + d.what + "."); })) : []; }
function wordPart(l) { return l.words.length ? [H("Words and names to know")].concat(l.words.map(function (w) { return P(w.word + ": " + w.means + "."); })) : []; }
// "say" is what the voices read when it differs from the text. A short heading is said
// as "Section 2: Reform", because a lone word can come out unclear.
function bookPage(l) { var n = 0; return l.book.map(function (b) { return b.head ? { head: true, text: b.text, say: "Section " + (++n) + ": " + b.text } : b; }).concat(datePart(l)); }
function lessonPage(l) { return l.lesson.concat(wordPart(l)); }
function studyPage(l, p, short) {
  var out = [H("Lesson " + l.number + ": " + l.title), P(l.lesson[0].text)].concat(wordPart(l), datePart(l), [H("Facts to remember")]);
  l.quiz.forEach(function (q) { out.push(P(q.q + " " + q.answer + ". " + q.why)); });
  if (p.notes[l.id]) out.push(H("My notes"), P(p.notes[l.id]));
  return out;
}
function studyCourse(c, p) { return c.lessons.reduce(function (a, l) { return a.concat(studyPage(l, p)); }, []); }

// ---- Words for the voices --------------------------------------------------------------------------
var ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
var TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function two(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : ""); }
function year(n) {
  var a = Math.floor(n / 100), b = n % 100;
  if (n % 1000 === 0) return ONES[n / 1000] + " thousand";
  if (n > 2000 && n < 2010) return "two thousand " + ONES[b];
  if (b === 0) return two(a) + " hundred";
  return two(a) + " " + (b < 10 ? "oh " + ONES[b] : two(b));
}
function plural(w) { return /y$/.test(w) ? w.replace(/y$/, "ies") : /x$/.test(w) ? w + "es" : w + "s"; }
function decade(n) {
  if (n < 1000) return ONES[n / 100] + " hundreds";
  if (n % 1000 === 0) return ONES[n / 1000] + " thousands";
  return n % 100 === 0 ? two(n / 100) + " hundreds" : two(Math.floor(n / 100)) + " " + plural(two(n % 100));
}
// Years, centuries and short forms, written out the way a person says them.
function spoken(t) {
  return t.replace(/\b(\d{3,4})s\b/g, function (m, d) { return +d % 10 === 0 ? decade(+d) : m; })
    .replace(/(^|[^\d,.])([1-9]\d{3})(?![\d]|,\d)/g, function (m, a, d) { return a + year(+d); })
    .replace(/\bBCE\b/g, "B C E").replace(/\bCE\b/g, "C E").replace(/\bAD\b/g, "A D").replace(/\bBC\b/g, "B C")
    .replace(/\bU\.S\./g, "U S").replace(/\bSection 504\b/g, "Section five oh four").replace(/\s+/g, " ").trim();
}
// Sentences for the voices. Short ones are joined, so that the voice stays calm and clear.
function sentences(t) {
  var bits = t.replace(/\b([A-Z]|St|Dr|Mr|Mrs)\. /g, "$1.\u0001").split(/(?<=[.!?])\s+/), out = [];
  bits.forEach(function (b) { b = b.replace(/\u0001/g, " "); if (out.length && (out[out.length - 1].length < 45 || b.length < 25) && out[out.length - 1].length + b.length < 260) out[out.length - 1] += " " + b; else if (b) out.push(b); });
  return out;
}

var HELP_TEXT = [
  H("Welcome"), P("History With Sona, version " + VERSION + ". Every kind of history, for blind and sighted learners. Cristy and Marshall, the voices from Words with Cristy and Marshall, read everything to you."),
  H("Your level"), P("There are thirteen levels, from first grade through college. Choose yours when you begin. The words, the chapters, the quizzes and the exams grow with the level. To choose another one, use the button Change my level, after the list of courses or in Settings. Your scores are kept. You can also show the courses of every level, and take any course you like. The History of Braille, The History of Helen Keller, The History of Ray Charles, The History of Chief Joseph and the Nez Perce, and The History of the Bible are for every level. You find them at the end of every list."),
  H("How a course works"), P("Choose a course. Each course has a textbook with one chapter for every lesson. Read the chapter, then the lesson, and then take the lesson quiz. Get 60 percent or more to pass. At the end of the course, study with the Study Guide, and take the final exam. It has 10 questions in first and second grade, 15 in third to fifth grade, 20 in sixth to twelfth grade, and 25 in college. The courses for every level have 20. You need 70 percent. You can try again as often as you like."),
  H("The tabs"), P("Courses has the courses of your level. Textbooks has the books by themselves. Study Guide has the words, dates and facts to remember, your own notes, and practice quizzes. My Progress has your scores and badges. Sign In and Save Progress keeps your progress under your name. Settings has the voices, the text size and the colors."),
  H("Saving your progress"), P("Choose Sign In and Save Progress at the top of any page, or press Control S. If you are signed in, it saves at once and tells you. Your progress also saves by itself. If you are a guest, you can make a learner, or sign in to your name, and keep what you have done."),
  H("Listening"), P("Pages are read aloud when they open. On a page with a list, such as the courses or the lessons, the voices say the whole list. Press Tab to stop the list and move to a choice. In a chapter or a lesson, F6 pauses, and F6 again goes on. F7 goes back one paragraph, and F8 goes forward one. If you leave a textbook chapter, it remembers your place. Escape stops the voice. Press Escape again to go back a page."),
  H("Quizzes and exams"), P("Press the number of an answer, 1 to 4, or 1 to 3 in the youngest grades, or move to an answer with Tab and press Enter. F5 says the question again. In a lesson quiz you hear at once if you were right, and why. In a final exam you hear your score at the end, with every question you missed and the right answer."),
  H("All the keys"), P("F1 is help. F2 turns the voices on or off. F3 turns sound effects on or off. F5 repeats. F6 pauses or goes on. F7 is back, and F8 is forward. Control with 1 to 6 opens a tab. Control S saves your progress. Control Q closes the app. Tab and Shift Tab move. Enter or Space chooses. Escape stops the voice, or goes back."),
  H("With a screen reader"), P("Every page is made of real headings, text and buttons. If you would rather hear only your screen reader, press F2 to turn the voices off. On Windows and Android, if a screen reader is on, it says the menus and the buttons, and Cristy and Marshall read the textbooks, the lessons, the study guides, the quizzes and the exams. To hear them say the menus as well, go to Settings and turn on Say the buttons as I move."),
  H("On a phone or tablet"), P("Touch Pause to stop the voice, and touch it again to go on. Touch any paragraph to hear it from there. The Back button of the phone goes back a page. When you leave the app, the reading waits for you."),
  H("About the textbooks"), P("The textbooks were written for this app in plain words, with help from Claude, an AI made by Anthropic. They are short introductions, and they have not been checked by a history teacher. The levels are our own, and do not follow the plan of any one school or state. If something matters for a school paper, check it in a second source, as good historians do."),
  H("License"), P("Copyright 2026 Carol and Josh, jhdrummer3. Free software under the GNU Affero General Public License, version 3 or later. The voices are Kristin, public domain, and Joe, CC0, made with Piper.")
];
