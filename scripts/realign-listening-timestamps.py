#!/usr/bin/env python3
"""Re-align CET-4 listening sentence timestamps against the real audio.

Why this exists
---------------
The first timestamp pass was produced by a sliding-window fuzzy matcher that
occasionally anchored a sentence to a repeated short word (or drifted a few
hundred milliseconds). This script re-derives every sentence boundary from
word-level ASR plus speech activity detection:

  1. Decode the audio to 16 kHz mono with ffmpeg (one shared MP3/M4A per paper).
  2. Transcribe it with faster-whisper (`base.en`, int8, word timestamps).
  3. Monotonic Needleman-Wunsch alignment of the known transcript word stream
     to the ASR word stream (extra words - directions, question prompts,
     ASR hallucinations - are gaps on the ASR side).
  4. Per sentence, keep the largest run of mapped words whose gaps stay
     speech-like; drop a stray leading/trailing word that a repeated phrase
     pulled far away.
  5. Snap starts to the onset of the speech run the first word belongs to
     (-120 ms lead-in) and ends to that run's offset (+120 ms tail), falling
     back to word end + 350 ms when two sentences run together without a pause.
  6. Enforce monotonic, non-overlapping boundaries and widen unit audio
     windows when a sentence falls outside them.

Requirements: ffmpeg on PATH, `pip install faster-whisper` (it downloads the
model on first run). Not part of CI - run locally when audio or transcripts change.

Usage:
  python scripts/realign-listening-timestamps.py --audio-dir /path/to/m4a --dry-run
  python scripts/realign-listening-timestamps.py --audio-dir /path/to/m4a --write
  python scripts/realign-listening-timestamps.py --paper cet4-2020-07-1 --audio-dir /path/to/m4a -v --write

Audio lookup: <audio-dir>/<YYYY-MM-S>.m4a for cet4-YYYY-MM-S; sample-cet4 uses
content/papers/sample-cet4/audio.wav. Existing results are cached under
--cache-dir so tuning the alignment does not re-transcribe the whole corpus.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

TOKEN_RE = re.compile(r"[a-z]+|[0-9]+")

_ONES = dict(zip(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen "
    "fourteen fifteen sixteen seventeen eighteen nineteen".split(),
    range(20),
))
_TENS = dict(zip("twenty thirty forty fifty sixty seventy eighty ninety".split(),
                 range(20, 100, 10)))
_NUMWORDS = set(_ONES) | set(_TENS) | {"hundred", "thousand", "and"}


# ---------------------------------------------------------------- text tokens

def tokenize(text: str) -> list[str]:
    text = text.lower().replace("’", "'").replace("‘", "'")
    text = text.replace("–", "-").replace("—", "-").replace("'", "")
    return TOKEN_RE.findall(text)


def _num_from_words(tokens: list[str], i: int):
    total = current = 0
    j = i
    consumed = False
    while j < len(tokens):
        t = tokens[j]
        if t in _ONES:
            current += _ONES[t]
            consumed = True
        elif t in _TENS:
            current += _TENS[t]
            consumed = True
        elif t == "hundred" and consumed:
            current = max(1, current) * 100
        elif t == "thousand" and consumed:
            total += max(1, current) * 1000
            current = 0
        elif t == "and" and consumed:
            pass
        else:
            break
        j += 1
    if not consumed:
        return None, i
    return total + current, j


def normalize_tokens(tokens: list[str]) -> list[str]:
    """Lowercase tokens; number words become digits so 'twelve' == '12'."""
    out: list[str] = []
    i = 0
    while i < len(tokens):
        t = tokens[i]
        if t in _NUMWORDS and t != "and":
            val, j = _num_from_words(tokens, i)
            if val is not None and j > i:
                out.append(str(val))
                i = j
                continue
        out.append(t)
        i += 1
    return out


def sentence_tokens(text: str) -> list[str]:
    return normalize_tokens(tokenize(text))


# ---------------------------------------------------------------------- audio

def read_wav(path: Path):
    with wave.open(str(path)) as w:
        sr = w.getframerate()
        channels = w.getnchannels()
        data = w.readframes(w.getnframes())
    audio = np.frombuffer(data, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)
    return audio, sr


def to_wav(src: Path, dst: Path) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1",
         "-ar", "16000", "-c:a", "pcm_s16le", str(dst)],
        check=True,
    )
    return dst


# ------------------------------------------------------------------- alignment

def align_words(asr: list[str], ref: list[str], band: int = 500) -> list[int | None]:
    """Banded Needleman-Wunsch; returns the ASR index mapped to each ref token."""
    n, m = len(asr), len(ref)
    NEG = -10**9
    gp = -1
    prev = np.full(m + 1, NEG, dtype=np.int32)
    prev[0] = 0
    for j in range(1, min(m, band) + 1):
        prev[j] = gp * j
    ptr = np.zeros((n + 1, m + 1), dtype=np.int8)
    ptr[0, 1:] = 2
    for i in range(1, n + 1):
        cur = np.full(m + 1, NEG, dtype=np.int32)
        cur[0] = gp * i
        centre = int(i * m / max(1, n))
        j0 = 1 if i <= band else max(1, centre - band)
        j1 = min(m, centre + band)
        ai = asr[i - 1]
        for j in range(j0, j1 + 1):
            score = 2 if ai == ref[j - 1] else -1
            diag = prev[j - 1] + score
            up = prev[j] + gp
            left = cur[j - 1] + gp
            best, p = diag, 0
            if up > best:
                best, p = up, 1
            if left > best:
                best, p = left, 2
            cur[j] = best
            ptr[i, j] = p
        prev = cur
    mapping: list[int | None] = [None] * m
    i, j = n, m
    while i > 0 and j > 0:
        p = ptr[i, j]
        if p == 0:
            mapping[j - 1] = i - 1
            i -= 1
            j -= 1
        elif p == 1:
            i -= 1
        else:
            j -= 1
    return mapping


def in_segment(t: float, segments: list[dict]) -> int | None:
    for idx, seg in enumerate(segments):
        if seg["start"] <= t <= seg["end"]:
            return idx
    return None


def snap_start(t: float, segments: list[dict]):
    for seg in segments:
        if seg["start"] - 0.6 <= t <= seg["end"] + 0.05:
            return max(0.0, seg["start"] - 0.12), "onset"
    nxt = next((s for s in segments if s["start"] > t), None)
    if nxt and (nxt["start"] - t) <= 0.8:
        return max(0.0, nxt["start"] - 0.12), "next-onset"
    return t, "silence"


def snap_end(t: float, segments: list[dict]):
    seg = None
    for s in segments:
        if s["start"] - 0.05 <= t <= s["end"] + 0.05:
            seg = s
            break
    if seg is None:
        seg = next((s for s in segments if s["end"] >= t), None)
    if seg is not None and seg["end"] - t <= 1.0:
        return seg["end"] + 0.12, "offset"
    return t + 0.35, "tail"


# ---------------------------------------------------------------- transcription

def load_asr(paper_id: str, audio: Path, cache_dir: Path, model_name: str) -> dict:
    cache = cache_dir / f"{paper_id}.json"
    if cache.exists():
        return json.loads(cache.read_text())

    from faster_whisper import WhisperModel
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    wav = to_wav(audio, cache_dir / "wav" / f"{paper_id}.wav")
    samples, sr = read_wav(wav)
    model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=4)
    segments, _ = model.transcribe(
        samples, language="en", beam_size=1, vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 300},
        word_timestamps=True, condition_on_previous_text=False,
    )
    words = []
    for seg in segments:
        for w in (seg.words or []):
            for token in sentence_tokens(w.word):
                words.append({"w": token, "start": round(w.start, 3), "end": round(w.end, 3)})
    vad = get_speech_timestamps(
        samples, VadOptions(min_silence_duration_ms=250, speech_pad_ms=30),
        sampling_rate=sr,
    )
    data = {
        "paperId": paper_id,
        "durationSec": round(len(samples) / sr, 3),
        "model": model_name,
        "words": words,
        "vad": [{"start": round(s["start"] / sr, 3), "end": round(s["end"] / sr, 3)} for s in vad],
    }
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(data))
    return data


# ------------------------------------------------------------------ per paper

def realign_paper(paper_path: Path, asr: dict, verbose: bool = False):
    paper = json.loads(paper_path.read_text(encoding="utf-8-sig"))
    listening = paper.get("parts", {}).get("listening")
    if not listening:
        return None
    words, segments = asr["words"], asr["vad"]
    duration_ms = asr["durationSec"] * 1000
    # Whisper sometimes stretches one word across a hallucinated gap.
    for w in words:
        w["end"] = min(w["end"], w["start"] + max(0.5, 0.09 * len(w["w"]) + 0.35))

    sentences = []
    ref: list[str] = []
    for unit in listening["units"]:
        for para in unit["transcript"]:
            for sent in para["sentences"]:
                toks = sentence_tokens(sent["en"])
                sentences.append({"unit": unit["id"], "obj": sent, "toks": toks,
                                  "a": len(ref), "b": len(ref) + len(toks)})
                ref.extend(toks)

    mapping = align_words([w["w"] for w in words], ref)
    mapped = sum(1 for m in mapping if m is not None)

    spans: list[list[float] | None] = []
    for sent in sentences:
        pairs = []
        last = -1
        for i in range(sent["a"], sent["b"]):
            j = mapping[i]
            if j is None or j <= last:
                continue
            pairs.append(j)
            last = j
        if not pairs:
            spans.append(None)
            continue
        runs, cur = [], [pairs[0]]
        for j in pairs[1:]:
            if words[j]["start"] - words[cur[-1]]["end"] <= 1.5:
                cur.append(j)
            else:
                runs.append(cur)
                cur = [j]
        runs.append(cur)
        best = max(runs, key=len)
        while len(best) > 1 and words[best[1]]["start"] - words[best[0]]["end"] > 1.0:
            best = best[1:]
        while len(best) > 1 and words[best[-1]]["start"] - words[best[-2]]["end"] > 1.0:
            best = best[:-1]
        spans.append([words[best[0]]["start"], words[best[-1]]["end"]])

    # Fill sentences with no mapped word by interpolating between neighbours.
    for k, sent in enumerate(sentences):
        if spans[k] is not None:
            continue
        prev = next((spans[i] for i in range(k - 1, -1, -1) if spans[i]), None)
        nxt = next((spans[i] for i in range(k + 1, len(spans)) if spans[i]), None)
        if prev and nxt:
            span = nxt[0] - prev[1]
            spans[k] = [prev[1] + span * 0.33, prev[1] + span * 0.66]
        elif prev:
            spans[k] = [prev[1] + 0.3, prev[1] + 0.3 + len(sent["toks"]) / 2.5]
        elif nxt:
            spans[k] = [max(0.0, nxt[0] - 1.0), max(0.0, nxt[0] - 0.2)]
        else:
            spans[k] = [0.0, 1.0]

    out = []
    for k, sent in enumerate(sentences):
        st, en = spans[k]
        st = max(0.0, st * 1000)
        en = max(st + 200, en * 1000)
        ns, how_s = snap_start(st / 1000, segments)
        ne, how_e = snap_end(en / 1000, segments)
        ns, ne = ns * 1000, ne * 1000
        ns = max(0, min(ns, duration_ms - 300))
        ne = max(ns + 250, min(ne, duration_ms))
        out.append({"unit": sent["unit"], "obj": sent["obj"], "s": ns, "e": ne,
                    "how_s": how_s, "how_e": how_e, "tokens": len(sent["toks"]),
                    "old_s": sent["obj"].get("startMs"), "old_e": sent["obj"].get("endMs")})

    # Same-unit boundaries: trim an end that falls inside running speech, or
    # recover a start that ASR skipped (pull it to the next speech onset).
    def resolve_overlaps():
        for k in range(1, len(out)):
            a, b = out[k - 1], out[k]
            if a["unit"] != b["unit"] or b["s"] >= a["e"]:
                continue
            overlap = a["e"] - b["s"]
            if overlap <= 400 and b["s"] - 30 >= a["s"] + 200:
                # normal no-pause transition: keep the next onset, trim prev end
                a["e"] = b["s"] - 30
            else:
                # restored/old spans can overlap by seconds: split proportionally
                ta, tb = max(1, a["tokens"]), max(1, b["tokens"])
                boundary = a["s"] + (b["e"] - a["s"]) * ta / (ta + tb)
                boundary = min(max(boundary, a["s"] + 200), b["e"] - 200)
                a["e"] = boundary - 15
                b["s"] = boundary + 15

    for k in range(1, len(out)):
        a, b = out[k - 1], out[k]
        if a["unit"] != b["unit"] or b["s"] >= a["e"]:
            continue
        if b["s"] - a["e"] > 350:
            seg = next((s for s in segments
                        if a["e"] / 1000 - 0.05 <= s["start"] < b["s"] / 1000), None)
            if seg is not None:
                b["s"] = max(a["e"] + 30, int(seg["start"] * 1000 - 120))
                b["how_s"] = "recovered-onset"
    resolve_overlaps()

    # Plausibility guard: a sentence takes roughly len(tokens)/2.5 s. When ASR
    # missed most of it (or matched a stray repeated phrase) the span is absurd
    # (0.3 s for 30 words, or 50 s); fall back to the previous timestamps - they
    # came from the older pass and are only ~200 ms off - when they look sane.
    def plausible(dur_s, n):
        expected = max(0.8, n / 2.6)
        return 0.45 <= dur_s / expected <= 2.2

    for k, s in enumerate(out):
        n = max(1, s["tokens"])
        if plausible((s["e"] - s["s"]) / 1000, n):
            continue
        prev_e = out[k - 1]["e"] if k > 0 and out[k - 1]["unit"] == s["unit"] else None
        next_s = out[k + 1]["s"] if k + 1 < len(out) and out[k + 1]["unit"] == s["unit"] else None
        old_s, old_e = s["old_s"], s["old_e"]
        if old_s is not None and old_e is not None and plausible((old_e - old_s) / 1000, n):
            ns, ne = float(old_s), float(old_e)
            if prev_e is not None and ns < prev_e + 30:
                prev = out[k - 1]
                prev["e"] = max(prev["s"] + 200, ns - 30)
            if next_s is not None and ne > next_s - 30:
                ne = next_s - 30
        else:
            ns = float(prev_e + 200) if prev_e is not None else float(s["s"])
            ne = ns + max(800.0, n / 2.5 * 1000)
        if ne < ns + 200:
            ne = ns + 200
        s["s"], s["e"], s["how_s"] = ns, ne, "fallback"
    resolve_overlaps()

    units = {u["id"]: u for u in listening["units"]}
    for s in out:
        unit = units[s["unit"]]
        start, end = unit.get("audioStartMs"), unit.get("audioEndMs")
        if start is not None and s["s"] - 300 < start:
            unit["audioStartMs"] = max(0, int(s["s"] - 300))
        if end is not None and s["e"] + 300 > end:
            unit["audioEndMs"] = min(int(duration_ms), int(s["e"] + 300))

    if verbose:
        for s in out:
            print(f"{s['obj']['id']:22s} {s['old_s']} -> {int(s['s'])} ({s['how_s']})"
                  f"  |  end -> {int(s['e'])} ({s['how_e']})  {s['obj']['en'][:48]}")

    return paper, out, mapped, len(ref)


# ----------------------------------------------------------------------- main

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--papers-dir", default="content/papers")
    parser.add_argument("--audio-dir", required=True,
                        help="directory holding <YYYY-MM-S>.m4a for cet4-YYYY-MM-S")
    parser.add_argument("--cache-dir", default=".cache/listening-align")
    parser.add_argument("--model", default="base.en")
    parser.add_argument("--paper", action="append", default=[],
                        help="limit to one or more paper ids")
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()

    papers_dir = Path(args.papers_dir).resolve()
    audio_dir = Path(args.audio_dir).resolve()
    cache_dir = Path(args.cache_dir).resolve()
    if not args.write and not args.dry_run:
        parser.error("pass --write or --dry-run")

    ids = args.paper or sorted(
        p.parent.name for p in papers_dir.glob("*/paper.json")
    )
    total_mid = total_sent = 0
    for pid in ids:
        paper_path = papers_dir / pid / "paper.json"
        if not paper_path.exists():
            print(f"skip {pid}: no paper.json")
            continue
        if pid == "sample-cet4":
            audio = paper_path.parent / "audio.wav"
        else:
            audio = audio_dir / f"{pid.replace('cet4-', '')}.m4a"
        if not audio.exists():
            print(f"skip {pid}: audio not found at {audio}")
            continue
        asr = load_asr(pid, audio, cache_dir, args.model)
        result = realign_paper(paper_path, asr, verbose=args.verbose)
        if result is None:
            continue
        paper, out, mapped, ref_len = result
        total_sent += len(out)
        mid = sum(1 for s in out if in_segment(s["s"] / 1000, asr["vad"])
                  and s["s"] / 1000 - asr["vad"][in_segment(s["s"] / 1000, asr["vad"])]["start"] > 0.15)
        total_mid += mid
        print(f"{pid}: {len(out)} sentences, {mapped}/{ref_len} tokens aligned, "
              f"{mid} starts inside running speech")
        if args.write:
            for s in out:
                s["obj"]["startMs"] = int(round(s["s"]))
                s["obj"]["endMs"] = int(round(s["e"]))
            paper_path.write_text(json.dumps(paper, ensure_ascii=False, indent=2) + "\n",
                                  encoding="utf-8")
    if total_sent:
        print(f"total: {total_sent} sentences, {total_mid} starts inside running speech "
              f"({total_mid / total_sent:.1%})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
