#!/usr/bin/env python3
"""
Offline Listening Audio Aligner for CET-4 Studio.

Uses local faster-whisper (tiny.en, int8 CPU) to transcribe a paper's shared
listening MP3 once, then performs monotonic fuzzy word-sequence alignment
against the known official transcript in paper.json to populate:
  - unit.audioStartMs / unit.audioEndMs
  - sentence.startMs / sentence.endMs (when high-confidence match is found)

Usage:
  python apps/cet4-studio/scripts/align-listening-audio.py --paper cet4-2025-12-1
  python apps/cet4-studio/scripts/align-listening-audio.py --all --limit 5
  python apps/cet4-studio/scripts/align-listening-audio.py --all
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

import av
from faster_whisper import WhisperModel

PAPERS_DIR = Path(__file__).resolve().parent.parent / "content" / "papers"
WORD_RE = re.compile(r"[a-z0-9]+")


def norm_words(text: str) -> list[str]:
    return WORD_RE.findall(text.lower())


def get_audio_duration_ms(mp3_path: Path) -> int:
    with av.open(str(mp3_path)) as container:
        if container.duration is not None:
            return int(round(float(container.duration) / 1000.0))
        stream = container.streams.audio[0]
        if stream.duration is not None and stream.time_base is not None:
            return int(round(float(stream.duration * stream.time_base) * 1000.0))
    return 0


def transcribe_words(model: WhisperModel, mp3_path: Path) -> list[dict[str, Any]]:
    """Transcribe MP3 and return flat list of {w, start_ms, end_ms}."""
    segments, _info = model.transcribe(
        str(mp3_path),
        language="en",
        beam_size=1,
        best_of=1,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 400},
        word_timestamps=True,
        condition_on_previous_text=False,
    )
    words: list[dict[str, Any]] = []
    for seg in segments:
        if seg.words:
            for w in seg.words:
                tokens = norm_words(w.word)
                if not tokens:
                    continue
                s_ms = max(0, int(round(w.start * 1000)))
                e_ms = max(s_ms + 40, int(round(w.end * 1000)))
                for tok in tokens:
                    words.append({"w": tok, "start_ms": s_ms, "end_ms": e_ms})
        else:
            tokens = norm_words(seg.text)
            if not tokens:
                continue
            s_ms = max(0, int(round(seg.start * 1000)))
            e_ms = max(s_ms + 100, int(round(seg.end * 1000)))
            step = (e_ms - s_ms) / max(1, len(tokens))
            for i, tok in enumerate(tokens):
                ws = int(round(s_ms + i * step))
                we = max(ws + 40, int(round(s_ms + (i + 1) * step)))
                words.append({"w": tok, "start_ms": ws, "end_ms": we})
    return words


def find_anchor(
    asr_words: list[str],
    query_words: list[str],
    search_start: int,
    search_end: int,
    min_score: float = 0.55,
) -> tuple[int, int, float] | None:
    """
    Sliding-window fuzzy bag/order match for a short anchor phrase (4..14 words)
    inside asr_words[search_start:search_end].
    Returns (start_idx, end_idx_exclusive, score) or None.
    """
    q = query_words[:12]
    q_len = len(q)
    if q_len < 3:
        return None

    hi = min(len(asr_words), search_end)
    lo = max(0, search_start)
    if hi - lo < q_len:
        return None

    # Build quick inverted check using rare/longer words in query
    q_set = set(q)
    key_words = [w for w in q if len(w) >= 4] or q
    key_set = set(key_words)

    best_score = 0.0
    best_span: tuple[int, int] | None = None

    win_len = int(round(q_len * 1.25)) + 1
    for i in range(lo, hi - q_len + 1):
        # Fast prefilter: first 3 words of window should share at least 1 key word
        if asr_words[i] not in q_set and (i + 1 >= hi or asr_words[i + 1] not in key_set) and (i + 2 >= hi or asr_words[i + 2] not in key_set):
            continue
        w_end = min(hi, i + win_len)
        window = asr_words[i:w_end]

        # Monotonic greedy subsequence match count
        qi = 0
        matched = 0
        last_pos = i
        for offset, tok in enumerate(window):
            # Look ahead up to 3 positions in query
            for look in range(qi, min(q_len, qi + 3)):
                if tok == q[look]:
                    matched += 1
                    qi = look + 1
                    last_pos = i + offset + 1
                    break
            if qi >= q_len:
                break

        score = matched / q_len
        if score > best_score:
            best_score = score
            best_span = (i, max(i + 1, last_pos))
            if best_score >= 0.92:
                break

    if best_span and best_score >= min_score:
        return (best_span[0], best_span[1], best_score)
    return None


def align_paper(model: WhisperModel, paper_dir: Path, dry_run: bool = False) -> dict[str, Any]:
    paper_path = paper_dir / "paper.json"
    raw_text = paper_path.read_text(encoding="utf-8-sig")
    paper = json.loads(raw_text)

    listening = paper.get("parts", {}).get("listening")
    if not listening:
        return {"id": paper["id"], "status": "skip_no_listening"}

    audio_file = listening.get("audioFile")
    if not audio_file:
        return {"id": paper["id"], "status": "skip_no_shared_audio"}

    mp3_path = paper_dir / audio_file
    if not mp3_path.exists():
        return {"id": paper["id"], "status": "skip_missing_mp3"}

    t0 = time.time()
    duration_ms = get_audio_duration_ms(mp3_path)
    asr = transcribe_words(model, mp3_path)
    asr_tokens = [x["w"] for x in asr]
    n_asr = len(asr_tokens)

    units = listening.get("units", [])
    unit_spans: list[dict[str, Any]] = []
    cursor = 0

    for u_idx, unit in enumerate(units):
        # Collect all sentences in unit transcript
        flat_sents: list[dict[str, Any]] = []
        for para in unit.get("transcript", []):
            for sent in para.get("sentences", []):
                flat_sents.append(sent)

        # Build word stream for unit opening & closing
        all_unit_words: list[str] = []
        for s in flat_sents:
            all_unit_words.extend(norm_words(s.get("en", "")))

        # Search forward from cursor (with generous window)
        remaining_units = len(units) - u_idx
        est_search_end = min(n_asr, cursor + max(800, int((n_asr - cursor) * 0.65)))
        if remaining_units == 1:
            est_search_end = n_asr

        start_hit = None
        for offset in (0, 6, 12):
            if offset + 4 <= len(all_unit_words):
                start_hit = find_anchor(
                    asr_tokens,
                    all_unit_words[offset : offset + 12],
                    cursor,
                    est_search_end,
                    min_score=0.55,
                )
                if start_hit:
                    # Adjust back by offset words roughly
                    adj_start = max(cursor, start_hit[0] - offset)
                    start_hit = (adj_start, start_hit[1], start_hit[2])
                    break

        if not start_hit:
            # Fallback: wider search to end of file
            start_hit = find_anchor(
                asr_tokens,
                all_unit_words[:12],
                cursor,
                n_asr,
                min_score=0.45,
            )

        if start_hit:
            u_start_idx = start_hit[0]
            # Find closing anchor of unit
            tail_words = all_unit_words[-12:] if len(all_unit_words) >= 6 else all_unit_words
            tail_min = min(n_asr, u_start_idx + max(10, int(len(all_unit_words) * 0.45)))
            tail_max = min(n_asr, u_start_idx + max(120, int(len(all_unit_words) * 2.2)) + 150)
            end_hit = find_anchor(
                asr_tokens,
                tail_words,
                tail_min,
                tail_max,
                min_score=0.50,
            )
            u_end_idx = (
                end_hit[1]
                if end_hit
                else min(n_asr, u_start_idx + max(30, len(all_unit_words)))
            )
            cursor = max(cursor, u_end_idx)
            unit_spans.append(
                {
                    "unit": unit,
                    "flat_sents": flat_sents,
                    "start_idx": u_start_idx,
                    "end_idx": u_end_idx,
                    "matched": True,
                    "score": round(start_hit[2], 2),
                }
            )
        else:
            unit_spans.append(
                {
                    "unit": unit,
                    "flat_sents": flat_sents,
                    "start_idx": None,
                    "end_idx": None,
                    "matched": False,
                    "score": 0.0,
                }
            )

    # Convert matched word indices to clean millisecond unit slices + sentence timestamps
    matched_units = 0
    matched_sentences = 0
    total_sentences = sum(len(us["flat_sents"]) for us in unit_spans)

    for idx, us in enumerate(unit_spans):
        unit = us["unit"]
        if not us["matched"] or us["start_idx"] is None or us["end_idx"] is None:
            continue

        s_idx = us["start_idx"]
        e_idx = min(n_asr - 1, max(s_idx, us["end_idx"] - 1))

        # Pad 1.5s before opening sentence so student hears natural lead-in
        unit_start_ms = max(0, asr[s_idx]["start_ms"] - 1500)
        # Extend end up to next unit's opening (minus 1.5s) or +25s for questions audio
        next_start_ms = None
        for nxt in unit_spans[idx + 1 :]:
            if nxt["matched"] and nxt["start_idx"] is not None:
                next_start_ms = max(0, asr[nxt["start_idx"]]["start_ms"] - 2000)
                break

        raw_end_ms = asr[e_idx]["end_ms"]
        if next_start_ms is not None and next_start_ms > raw_end_ms:
            unit_end_ms = next_start_ms
        else:
            unit_end_ms = min(duration_ms, raw_end_ms + 35000) if duration_ms > 0 else raw_end_ms + 35000

        if unit_end_ms <= unit_start_ms:
            unit_end_ms = unit_start_ms + 10000

        unit["audioStartMs"] = int(unit_start_ms)
        unit["audioEndMs"] = int(unit_end_ms)
        matched_units += 1

        # Now align individual sentences monotonically within [s_idx, e_idx + 20]
        sent_cursor = max(0, s_idx - 2)
        sent_limit = min(n_asr, e_idx + 25)
        prev_start_ms = -1
        for sent in us["flat_sents"]:
            sw = norm_words(sent.get("en", ""))
            if len(sw) < 3:
                sent.pop("startMs", None)
                sent.pop("endMs", None)
                continue
            hit = find_anchor(
                asr_tokens,
                sw[:10],
                sent_cursor,
                min(sent_limit, sent_cursor + max(80, len(sw) * 4)),
                min_score=0.55,
            )
            if not hit:
                sent.pop("startMs", None)
                sent.pop("endMs", None)
                continue

            st_idx = hit[0]
            # Estimate sentence end by matching last words if long sentence
            if len(sw) > 10:
                end_hit = find_anchor(
                    asr_tokens,
                    sw[-8:],
                    st_idx + 4,
                    min(sent_limit, st_idx + int(len(sw) * 1.8) + 15),
                    min_score=0.50,
                )
                en_idx = (
                    min(n_asr - 1, end_hit[1] - 1)
                    if end_hit
                    else min(n_asr - 1, st_idx + len(sw) - 1)
                )
            else:
                en_idx = min(n_asr - 1, max(st_idx, hit[1] - 1))

            st_ms = asr[st_idx]["start_ms"]
            en_ms = max(st_ms + 300, asr[en_idx]["end_ms"])
            if st_ms < prev_start_ms:
                st_ms = prev_start_ms
                en_ms = max(st_ms + 300, en_ms)
            # Clamp inside unit slice
            if st_ms < unit_start_ms:
                st_ms = unit_start_ms
                en_ms = max(st_ms + 300, en_ms)
            if en_ms > unit_end_ms:
                en_ms = unit_end_ms
            if en_ms > st_ms:
                sent["startMs"] = int(st_ms)
                sent["endMs"] = int(en_ms)
                prev_start_ms = int(st_ms)
                sent_cursor = max(sent_cursor, en_idx + 1)
                matched_sentences += 1
            else:
                sent.pop("startMs", None)
                sent.pop("endMs", None)

    if not dry_run and matched_units > 0:
        paper_path.write_text(
            json.dumps(paper, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    return {
        "id": paper["id"],
        "status": "aligned",
        "elapsed_sec": round(time.time() - t0, 1),
        "duration_sec": round(duration_ms / 1000.0, 1),
        "asr_words": n_asr,
        "units_matched": f"{matched_units}/{len(units)}",
        "sentences_matched": f"{matched_sentences}/{total_sentences}",
        "unit_ranges_sec": [
            (
                u.get("id"),
                round(u["audioStartMs"] / 1000.0, 1) if "audioStartMs" in u else None,
                round(u["audioEndMs"] / 1000.0, 1) if "audioEndMs" in u else None,
            )
            for u in units
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--paper", type=str, help="Single paperId to align")
    parser.add_argument("--all", action="store_true", help="Align all CET-4 papers with shared audio.mp3")
    parser.add_argument("--skip-existing", action="store_true", help="Skip papers where all units already have audioStartMs")
    parser.add_argument("--year-min", type=int, default=0, help="Minimum year inclusive (with --all)")
    parser.add_argument("--year-max", type=int, default=9999, help="Maximum year inclusive (with --all)")
    parser.add_argument("--threads", type=int, default=0, help="CPU threads for CTranslate2")
    parser.add_argument("--limit", type=int, default=0, help="Max papers to process when using --all")
    parser.add_argument("--model", type=str, default="tiny.en", help="Whisper model size (default: tiny.en)")
    parser.add_argument("--dry-run", action="store_true", help="Do not overwrite paper.json")
    args = parser.parse_args()

    targets: list[Path] = []
    if args.paper:
        p = PAPERS_DIR / args.paper
        if not (p / "paper.json").exists():
            print(f"[ERROR] Paper not found: {p}", file=sys.stderr)
            return 1
        targets.append(p)
    elif args.all:
        for d in sorted(PAPERS_DIR.iterdir(), reverse=True):
            if not d.is_dir() or d.name == "sample-cet4":
                continue
            if not (d / "paper.json").exists() or not (d / "audio.mp3").exists():
                continue
            m_year = re.match(r"cet4-(\d{4})-", d.name)
            if m_year:
                yr = int(m_year.group(1))
                if yr < args.year_min or yr > args.year_max:
                    continue
            if args.skip_existing:
                data = json.loads((d / "paper.json").read_text(encoding="utf-8-sig"))
                units = data.get("parts", {}).get("listening", {}).get("units", [])
                if units and all("audioStartMs" in u and "audioEndMs" in u for u in units):
                    continue
            targets.append(d)
        if args.limit > 0:
            targets = targets[: args.limit]
    else:
        parser.print_help()
        return 1

    cache_dir = Path(__file__).resolve().parent.parent / "raw" / ".whisper-cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    print(f"Loading faster-whisper model '{args.model}' (int8 CPU, cache={cache_dir})...", flush=True)
    cpu_threads = args.threads if args.threads > 0 else max(2, min(8, (os.cpu_count() or 4)))
    model = WhisperModel(
        args.model,
        device="cpu",
        compute_type="int8",
        cpu_threads=cpu_threads,
        download_root=str(cache_dir),
    )

    for idx, pdir in enumerate(targets, 1):
        print(f"\n[{idx}/{len(targets)}] Aligning {pdir.name}...", flush=True)
        res = align_paper(model, pdir, dry_run=args.dry_run)
        print(json.dumps(res, ensure_ascii=False), flush=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
