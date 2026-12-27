#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# History With Sona: the voices of Cristy and Marshall on Linux.
# Copyright (C) 2026 Carol and Josh (jhdrummer3).
#
# The same voices as in Words with Cristy & Marshall: Piper, on this computer,
# no internet. The app writes one JSON line for each piece it wants to say:
#   {"id": 7, "who": "cristy", "speed": 100, "text": "..."}   make this
#   {"drop": 7}                                               forget all up to 7
# and gets back {"id": 7, "path": "/.../7.wav"}, with an empty path if it failed.
# First it answers {"voices": "natural"} or {"voices": "espeak"}.
# Without Piper, eSpeak NG talks instead.
#
# Usage: voice_helper.py FOLDER [CRISTY_MODEL MARSHALL_MODEL]
#        voice_helper.py --check CRISTY_MODEL MARSHALL_MODEL
import collections
import io
import json
import os
import re
import subprocess
import sys
import threading
import wave

LENGTH = {"cristy": 0.95, "marshall": 1.02}
KEEP = 40       # sound files kept in the folder

# Cristy's voice can babble when a very short piece ends with a period or with
# nothing. An exclamation point cures it and sounds just as calm (tested for
# Training For Writers).
NOT_AN_END = {"mr.", "mrs.", "ms.", "dr.", "st.", "a.m.", "p.m.", "u.s.", "no."}


def tidy(text):
    pieces = re.split(r"(?<=[.!?])\s+", text.strip())
    for i, p in enumerate(pieces):
        last = i == len(pieces) - 1
        if last and p[-1:].isalnum():
            p += "."
        if p.endswith(".") and not p.endswith("..") and len(p.split()) <= 3 and p.split()[-1].lower() not in NOT_AN_END:
            initial = len(p.split()[-1]) == 2 and p[-2].isupper() and not last
            if not initial:
                p = p[:-1] + "!"
        pieces[i] = p
    return " ".join(pieces)


def quiet_start(wav, seconds=0.12):
    """A very short silence first, so that the first sound is never clipped."""
    with wave.open(io.BytesIO(wav)) as r:
        params, frames = r.getparams(), r.readframes(r.getnframes())
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setparams(params)
        w.writeframes(bytes(int(params.framerate * seconds) * params.nchannels * params.sampwidth) + frames)
    return out.getvalue()


class Piper:
    def __init__(self, cristy, marshall):
        import onnxruntime
        real = onnxruntime.SessionOptions

        def gentle():       # two quiet threads: leave the rest to the screen reader
            o = real()
            o.intra_op_num_threads = 2
            o.inter_op_num_threads = 1
            o.add_session_config_entry("session.intra_op.allow_spinning", "0")
            return o
        onnxruntime.SessionOptions = gentle
        from piper import PiperVoice, SynthesisConfig
        self.config = SynthesisConfig
        self.voices = {"cristy": PiperVoice.load(cristy), "marshall": PiperVoice.load(marshall)}

    def make(self, who, speed, text):
        text, best, length = tidy(text), None, LENGTH[who] * 100.0 / speed
        for _ in range(4):
            out = io.BytesIO()
            with wave.open(out, "wb") as w:
                self.voices[who].synthesize_wav(text, w, syn_config=self.config(
                    length_scale=length, noise_scale=0.6, noise_w_scale=0.8))
            wav = out.getvalue()
            if best is None or len(wav) < len(best):
                best = wav
            # Short lines that come out much too long are made again.
            if len(text) > 25 or len(best) / 44100 / length < 0.75 + 0.085 * len(text):
                break
        return quiet_start(best)


class Espeak:
    def make(self, who, speed, text):
        voice = "en-us+f3" if who == "cristy" else "en-us+m3"
        return subprocess.run(["espeak-ng", "-v", voice, "-s", str(int(165 * speed / 100)), "--stdout", "--", text],
                              stdout=subprocess.PIPE, check=True).stdout


def main():
    if sys.argv[1] == "--check":
        engine = Piper(sys.argv[2], sys.argv[3])
        for who in LENGTH:
            assert len(engine.make(who, 100, "Hello! I am ready to read history.")) > 30000, who
        print("voices ok")
        return
    folder = sys.argv[1]
    os.nice(5)      # making voices must never take time from the screen reader
    todo, wake, dropped = collections.deque(), threading.Condition(), [0]
    ended = [False]

    def listen():
        for line in sys.stdin:
            try:
                item = json.loads(line)
            except ValueError:
                continue
            with wake:
                if "drop" in item:
                    dropped[0] = max(dropped[0], item["drop"])
                else:
                    todo.append(item)
                wake.notify()
        with wake:
            ended[0] = True
            wake.notify()

    threading.Thread(target=listen, daemon=True).start()

    def answer(item):
        print(json.dumps(item), flush=True)

    engine = Espeak()
    if len(sys.argv) == 4:
        try:
            engine = Piper(sys.argv[2], sys.argv[3])
        except Exception as e:  # noqa: BLE001 - eSpeak talks instead
            print("Piper did not start:", e, file=sys.stderr)
    answer({"voices": "natural" if isinstance(engine, Piper) else "espeak"})
    files = collections.deque()
    while True:
        with wake:
            while not todo and not ended[0]:
                wake.wait()
            if ended[0]:
                break
            item = todo.popleft()
        if item["id"] <= dropped[0]:
            continue
        path = ""
        try:
            who = item["who"] if item["who"] in LENGTH else "cristy"
            wav = engine.make(who, min(200, max(50, int(item["speed"]))), item["text"])
            path = os.path.join(folder, "%d.wav" % item["id"])
            with open(path, "wb") as f:
                f.write(wav)
            files.append(path)
            while len(files) > KEEP:
                old = files.popleft()
                if os.path.exists(old):
                    os.unlink(old)
        except Exception as e:  # noqa: BLE001 - the app goes on with the next piece
            print("voice:", e, file=sys.stderr)
            path = ""
        answer({"id": item["id"], "path": path})
    for path in files:
        try:
            os.unlink(path)
        except OSError:
            pass


if __name__ == "__main__":
    main()
