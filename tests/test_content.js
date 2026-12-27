// Checks every course: node tests/test_content.js
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
const N = (0, eval)(fs.readFileSync(root + "/www/history.js", "utf8") + "\n;({ COURSES, LEVELS, levelCourses, sharedCourses, examSize, loadContent, allLessons, lessonQuiz, finalExam, practice, makeRng, mergeProgress, newProgress, record, nextStep, courseStats, newBadges, studyCourse, bookPage, lessonPage, spoken, sentences, year, decade, HELP_TEXT })");
const files = fs.readdirSync(root + "/content").sort();
N.loadContent(files.map(f => fs.readFileSync(root + "/content/" + f, "utf8")));
let bad = 0; const check = (c, m) => { if (!c) { bad++; console.log("FAIL " + m); } };
const eq = (a, b) => check(a === b, JSON.stringify(a) + " should be " + JSON.stringify(b));
check(N.COURSES.length === 128, "128 courses, found " + N.COURSES.length); check(N.LEVELS.length === 13, "13 levels");
N.LEVELS.forEach((x, i) => check(N.levelCourses(i + 1).length >= 6 && [/Native/, /American/, /Middle Ages|Medieval/, /Renaissance/, /Scottish|Scotland/, /Irish|Ireland/].every(r => N.levelCourses(i + 1).some(c => r.test(c.title))), x + " has all six subjects"));
eq(N.sharedCourses().map(c => c.id).join(), "braille,keller,raycharles,chiefjoseph,bible");
check(new Set(N.COURSES.map(c => c.id)).size === N.COURSES.length, "course ids differ");
for (const c of N.COURSES) {
  const g = c.level, [min, heads, plus, words3, dates, picks] = g <= 2 ? [60, 2, 3, 3, 1, 3] : g === 3 ? [90, 2, 3, 4, 1, 3] : g <= 5 ? [130, 3, 3, 4, 1, 4] : g === 13 ? [200, 3, 4, 4, 2, 4] : [170, 3, 4, 4, 2, 4];
  check(c.lessons.length >= 3, c.title + " has 3 lessons");
  const words = c.lessons.flatMap(l => l.words.map(w => w.word)); check(new Set(words).size === words.length, c.title + " word twice: " + words.filter((w, i) => words.indexOf(w) !== i));
  for (const l of c.lessons) {
    const w = l.book.map(b => b.text).join(" ").split(/\s+/).length;
    check(w > min, l.id + " chapter is short: " + w); check(l.book.filter(b => b.head).length === heads, l.id + " headings");
    check(l.lesson.length >= plus && /^Goal: /.test(l.lesson[0].text) && /^(Try it|Think about it):/.test(l.lesson[l.lesson.length - 1].text), l.id + " lesson parts");
    check(l.quiz.length === 5, l.id + " quiz"); check(l.words.length === words3, l.id + " words"); check(l.dates.length >= dates, l.id + " dates");
    for (const q of l.quiz) { check(new Set([q.answer, ...q.wrong]).size === picks, l.id + " same choices: " + q.q); check(/\?$/.test(q.q), l.id + " " + q.q); check(/[.!]$/.test(q.why), l.id + " why: " + q.why); }
  }
  for (let s = 1; s < 30; s++) {
    const e = N.finalExam(c, N.makeRng(s)); check(e.length === N.examSize(c), c.id + " exam size"); check(new Set(e.map(q => q.q)).size === e.length, c.id + " exam repeats");
    check(e.every(q => q.choices.length === picks && new Set(q.choices).size === picks && q.choices.includes(q.answer)), c.id + " exam choices");
    check(new Set(e.map(q => q.lesson.id)).size === c.lessons.length, c.id + " exam covers every lesson"); check(N.practice(c, N.makeRng(s)).length === 10, c.id + " practice");
  }
}
eq(N.spoken("In 1776"), "In seventeen seventy-six"); eq(N.spoken("1905 and 2003 and 2015"), "nineteen oh five and two thousand three and twenty fifteen");
eq(N.spoken("the 1800s, the 1960s, the 400s"), "the eighteen hundreds, the nineteen sixties, the four hundreds"); eq(N.spoken("About 3200 BCE"), "About thirty-two hundred B C E");
eq(N.spoken("476 CE"), "476 C E"); eq(N.spoken("73,000 miles and 1,600"), "73,000 miles and 1,600"); eq(N.spoken("1884 to 1885."), "eighteen eighty-four to eighteen eighty-five.");
eq(N.spoken("the 2000s and 2010s"), "the two thousands and twenty tens"); eq(N.spoken("In 1000 and 1066"), "In one thousand and ten sixty-six");
check(!N.sentences("He went to St. Louis with J. K. Rowling and Dr. King one day in the summer.").slice(1).length, "names stay whole");
const p = N.newProgress(), c = N.levelCourses(6)[0];
eq(N.nextStep(p, c).kind, "book"); p.read[c.lessons[0].id] = true; eq(N.nextStep(p, c).kind, "lesson"); p.seen[c.lessons[0].id] = true; eq(N.nextStep(p, c).kind, "quiz");
check(!N.record(p, "quiz", c.lessons[0].id, 2, 5).passed, "2 of 5 fails"); check(N.record(p, "quiz", c.lessons[0].id, 3, 5).passed, "3 of 5 passes"); N.record(p, "quiz", c.lessons[0].id, 1, 5); eq(p.quiz[c.lessons[0].id], 60);
check(!N.record(p, "exam", c.id, 13, 20).passed && N.record(p, "exam", c.id, 14, 20).passed, "exam needs 70"); check(N.newBadges(p).length === 2, "badges");
{ const a = N.newProgress(), b = N.newProgress(); a.quiz.x = 80; b.quiz.x = 60; b.quiz.y = 0; a.notes.x = "one"; b.notes.x = "two"; a.points = 3; b.points = 4; a.level = 0; b.level = 3; N.mergeProgress(a, b);
  check(a.quiz.x === 80 && a.quiz.y === 0 && a.notes.x === "one\ntwo" && a.points === 7 && a.level === 3, "merge keeps the best"); }
const allWords = N.allLessons().reduce((n, l) => n + N.bookPage(l).map(b => b.text).join(" ").split(/\s+/).length, 0);
console.log(bad ? bad + " problems" : "OK: " + N.COURSES.length + " courses in " + N.LEVELS.length + " levels, " + N.allLessons().length + " chapters and lessons, " + N.allLessons().reduce((n, l) => n + l.quiz.length, 0) + " questions, " + allWords + " textbook words");
process.exit(bad ? 1 : 0);
