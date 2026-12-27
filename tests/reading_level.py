#!/usr/bin/env python3
# Shows how hard each textbook is to read (Flesch-Kincaid school grade, an estimate).
import glob, os, re
def syl(w):
    w = re.sub(r'[^a-z]', '', w.lower()); n = len(re.findall(r'[aeiouy]+', w))
    if w.endswith('e') and not w.endswith('le') and n > 1: n -= 1
    return max(1, n)
def grade(t):
    s = [x for x in re.split(r'[.!?]+\s', t + ' ') if x.strip()]; w = re.findall(r"[A-Za-z']+", t)
    return .39 * len(w) / len(s) + 11.8 * sum(map(syl, w)) / len(w) - 15.59
rows = []
for f in sorted(glob.glob(os.path.join(os.path.dirname(__file__), '../content/*.txt'))):
    c = None
    for line in open(f, encoding='utf-8'):
        if line.startswith('= '): p = [x.strip() for x in line[2:].split('|')]; c = [p[0], p[3] if len(p) > 3 else '?', '']; rows.append(c)
        elif line.strip() and not re.match(r'(==|[=>+*@?])\s', line): c[2] += line.strip() + ' '
for i, l, t in sorted(rows, key=lambda r: (int(r[1]) if r[1].isdigit() else 0, grade(r[2]))): print('%-3s %-16s reads like grade %.1f' % (l, i, grade(t)))
