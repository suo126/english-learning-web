#!/usr/bin/env python3
"""
Independent QC Auditor for Listening `evidenceSentenceIds`.

Reads every published paper under `content/papers/<pid>/paper.json` and its
corresponding review under `content/reviews/<pid>.json`, extracts English
fragments cited in the review (`summary`, `steps`, `optionNotes`), and aligns
them against transcript sentences within the same listening unit.

Algorithm (Python 3 stdlib only):
1. Extract ASCII English fragments from review `summary`, `steps` (excluding
   question-stem echoes starting with "审题"), and `optionNotes`.
2. Normalize tokens and compute stop-word-filtered content tokens.
3. Match each fragment against every single sentence and every adjacent
   sentence pair within the same unit:
   - Content-word coverage: >= 3 content words matched AND coverage >= 0.70.
   - Verbatim quote fallback (for short quotes like "The trick is to be active."
     or "Conflict is natural."): normalized substring match with >= 3 raw words
     (or >= 2 content words) when coming from a location step / quoted text.
   - Explicit sentence-id reference (e.g. `l-sec-b-1-s9`) if present in review.
4. Score matched sentences (higher weight for location steps and longer matches)
   and cross-check overlap with the correct option text.
5. Classify each question as:
   - MATCH: current `evidenceSentenceIds` overlaps the review-cited sentences.
   - MISMATCH: review cites sentence(s) that do not overlap current evidence.
   - NO_TEXT: no English transcript sentence could be matched from review.

Usage:
  python3 scripts/qc-listening-evidence.py --check
  python3 scripts/qc-listening-evidence.py --check --out docs/qc/listening-evidence-audit.json
  python3 scripts/qc-listening-evidence.py --write --adjudications <path.json>
  python3 scripts/qc-listening-evidence.py --write   # writes only high-confidence fixes
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
PAPERS_DIR = ROOT / "content" / "papers"
REVIEWS_DIR = ROOT / "content" / "reviews"
DEFAULT_OUT = ROOT / "docs" / "qc" / "listening-evidence-audit.json"

ASCII_SPAN_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9'’\-.,:;!?$£€%/\"() ]+[A-Za-z0-9.!?\"'%]")
WORD_RE = re.compile(r"[a-z0-9]+")
SENT_ID_RE = re.compile(r"\bl-sec-[a-c]-\d+-s\d+\b")

STOP_WORDS = {
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "from", "as", "is", "are", "was", "were", "be", "been",
    "being", "am", "have", "has", "had", "do", "does", "did", "that", "this",
    "these", "those", "it", "its", "they", "their", "them", "we", "our", "us",
    "you", "your", "he", "him", "his", "she", "her", "i", "me", "my", "can",
    "could", "will", "would", "shall", "should", "may", "might", "must", "not",
    "no", "nor", "so", "if", "then", "than", "when", "where", "what", "which",
    "who", "whom", "whose", "why", "how", "about", "into", "over", "after",
    "before", "between", "through", "during", "under", "above", "up", "down",
    "out", "off", "just", "more", "most", "some", "any", "all", "each", "both",
    "few", "many", "much", "such", "only", "very", "also", "even", "there",
    "here", "one", "two", "s", "t", "re", "ve", "ll", "d", "m",
}

LOC_STEP_MARKERS = ("定位", "原话", "原文", "原句", "听音")
STEM_STEP_MARKERS = ("审题", "题干")


def norm_words(text: str) -> list[str]:
    clean = text.replace("’", "'").replace("‘", "'")
    return WORD_RE.findall(clean.lower())


def content_words(text: str) -> list[str]:
    return [w for w in norm_words(text) if w not in STOP_WORDS and len(w) >= 2]


def norm_phrase(text: str) -> str:
    return " ".join(norm_words(text))


def flatten_unit_sentences(unit: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for para in unit.get("transcript", []):
        for s in para.get("sentences", []):
            out.append(s)
    return out


def extract_review_spans(review_q: dict[str, Any]) -> tuple[list[dict[str, Any]], set[str]]:
    """Return extracted English spans with source weights and any explicit sentence IDs."""
    spans: list[dict[str, Any]] = []
    explicit_ids: set[str] = set()

    def harvest(text: str, source: str, weight: float, allow_short: bool) -> None:
        if not text:
            return
        for sid in SENT_ID_RE.findall(text):
            explicit_ids.add(sid)
        for m in ASCII_SPAN_RE.finditer(text):
            frag = m.group(0).strip()
            # Split fragments that contain ellipsis separators like "..."
            subfrags = [p.strip() for p in re.split(r"\.{2,}|…+", frag) if p.strip()]
            for sub in subfrags:
                raw_w = norm_words(sub)
                if len(raw_w) < 2:
                    continue
                spans.append({
                    "text": sub,
                    "source": source,
                    "weight": weight,
                    "allow_short": allow_short,
                    "raw_words": raw_w,
                    "content_words": content_words(sub),
                    "phrase": norm_phrase(sub),
                })

    summary = review_q.get("summary") or ""
    harvest(summary, "summary", 1.0, False)

    for idx, step in enumerate(review_q.get("steps") or []):
        if not isinstance(step, str):
            continue
        is_loc = any(k in step[:16] for k in LOC_STEP_MARKERS)
        is_stem = any(k in step[:12] for k in STEM_STEP_MARKERS) and not is_loc
        if is_stem:
            # Skip pure question-stem echoes so prompt keywords don't pollute citation matching
            continue
        weight = 2.0 if is_loc else 1.2
        harvest(step, f"step[{idx}]", weight, allow_short=is_loc)

    opt_notes = review_q.get("optionNotes") or {}
    if isinstance(opt_notes, dict):
        for k, v in opt_notes.items():
            if isinstance(v, str):
                harvest(v, f"option[{k}]", 0.8, False)

    return spans, explicit_ids


def match_spans_to_unit(
    spans: list[dict[str, Any]],
    explicit_ids: set[str],
    sentences: list[dict[str, Any]],
    prompt_text: str,
    answer_text: str,
) -> dict[str, Any]:
    """Match review spans against sentences in the same unit."""
    sent_raw = [norm_words(s.get("en", "")) for s in sentences]
    sent_content = [set(content_words(s.get("en", ""))) for s in sentences]
    sent_phrases = [norm_phrase(s.get("en", "")) for s in sentences]
    id_to_idx = {s["id"]: i for i, s in enumerate(sentences)}

    scores: dict[int, float] = defaultdict(float)
    pair_scores: dict[tuple[int, int], float] = defaultdict(float)
    match_details: dict[int, list[str]] = defaultdict(list)

    # Explicit sentence ID citations
    for sid in explicit_ids:
        if sid in id_to_idx:
            idx = id_to_idx[sid]
            scores[idx] += 10.0
            match_details[idx].append(f"explicit_id:{sid}")

    prompt_phrase = norm_phrase(prompt_text)

    for sp in spans:
        # Ignore spans that are literally just echoing the question prompt
        if sp["phrase"] and len(sp["raw_words"]) >= 4 and sp["phrase"] in prompt_phrase and sp["source"] != "step[1]":
            continue

        sp_content = set(sp["content_words"])
        w = sp["weight"]
        matched_single = False

        # 1. Single-sentence matching
        if len(sp_content) >= 3:
            for i, sc in enumerate(sent_content):
                hits = len(sp_content & sc)
                cov = hits / len(sp_content)
                if hits >= 3 and cov >= 0.70:
                    gain = w * hits * cov * (1.25 if sp["phrase"] in sent_phrases[i] else 1.0)
                    scores[i] += gain
                    match_details[i].append(f"cov({hits}/{len(sp_content)}={cov:.2f}):{sp['text'][:40]}")
                    matched_single = True

        # 2. Verbatim fallback for short quotes in location steps
        if not matched_single and sp["allow_short"] and (len(sp["raw_words"]) >= 3 or len(sp_content) >= 2):
            for i, sph in enumerate(sent_phrases):
                if sp["phrase"] and sp["phrase"] in sph:
                    gain = w * max(3.0, len(sp["raw_words"]) * 0.9)
                    scores[i] += gain
                    match_details[i].append(f"verbatim:{sp['text'][:40]}")
                    matched_single = True

        # 3. Adjacent-pair matching (for cross-sentence review quotes)
        if not matched_single and len(sp_content) >= 4:
            for i in range(len(sentences) - 1):
                union_c = sent_content[i] | sent_content[i + 1]
                hits = len(sp_content & union_c)
                cov = hits / len(sp_content)
                h1 = len(sp_content & sent_content[i])
                h2 = len(sp_content & sent_content[i + 1])
                if hits >= 4 and cov >= 0.70 and h1 >= 1 and h2 >= 1:
                    gain = w * hits * cov
                    pair_scores[(i, i + 1)] += gain
                    scores[i] += gain * (h1 / (h1 + h2))
                    scores[i + 1] += gain * (h2 / (h1 + h2))
                    match_details[i].append(f"pair({i}+{i+1}):{sp['text'][:40]}")
                    match_details[i + 1].append(f"pair({i}+{i+1}):{sp['text'][:40]}")

    # Cross-check with correct option text
    ans_content = set(content_words(answer_text))
    ranked_indices = sorted(scores.keys(), key=lambda i: (-scores[i], i))

    candidates = []
    for idx in ranked_indices[:5]:
        s = sentences[idx]
        ans_ov = len(ans_content & sent_content[idx]) / max(1, len(ans_content)) if ans_content else 0.0
        candidates.append({
            "id": s["id"],
            "en": s.get("en", ""),
            "score": round(scores[idx], 2),
            "answerOverlap": round(ans_ov, 2),
            "startMs": s.get("startMs"),
            "endMs": s.get("endMs"),
            "reasons": match_details[idx][:3],
        })

    best_pair = None
    if pair_scores:
        best_pair_key = max(pair_scores.keys(), key=lambda k: pair_scores[k])
        best_pair = {
            "ids": [sentences[best_pair_key[0]]["id"], sentences[best_pair_key[1]]["id"]],
            "score": round(pair_scores[best_pair_key], 2),
        }

    return {
        "matchedIds": [sentences[i]["id"] for i in ranked_indices],
        "candidates": candidates,
        "bestPair": best_pair,
    }


def suggest_evidence(
    current_ids: list[str],
    match_result: dict[str, Any],
) -> tuple[str, list[str], str]:
    """Return (status, suggested_ids, confidence)."""
    matched_ids = match_result["matchedIds"]
    candidates = match_result["candidates"]
    best_pair = match_result["bestPair"]

    if not matched_ids:
        return "NO_TEXT", current_ids, "low"

    current_set = set(current_ids)
    matched_set = set(matched_ids)

    if current_set & matched_set:
        # Even if overlapping, check if current is much weaker than top candidate
        return "MATCH", current_ids, "high"

    # MISMATCH: propose suggested IDs
    top = candidates[0]
    suggested = [top["id"]]

    # If a cross-sentence pair strongly dominates, suggest both in chronological order
    if best_pair and len(candidates) >= 2:
        pair_ids = best_pair["ids"]
        if top["id"] in pair_ids and best_pair["score"] >= top["score"] * 0.9:
            suggested = pair_ids

    # Confidence heuristic
    if top["score"] >= 10.0 and (len(candidates) == 1 or top["score"] >= candidates[1]["score"] * 1.5):
        confidence = "high"
    elif top["score"] >= 5.0:
        confidence = "medium"
    else:
        confidence = "low"

    return "MISMATCH", suggested, confidence


def audit_all(include_sample: bool = False) -> dict[str, Any]:
    paper_dirs = sorted(
        p for p in PAPERS_DIR.iterdir()
        if p.is_dir() and (p / "paper.json").exists()
    )

    records: list[dict[str, Any]] = []
    counts = defaultdict(int)
    papers_scanned = 0

    for pdir in paper_dirs:
        pid = pdir.name
        if pid == "sample-cet4" and not include_sample:
            continue

        paper = json.loads((pdir / "paper.json").read_text(encoding="utf-8-sig"))
        listening = paper.get("parts", {}).get("listening")
        if not listening or not listening.get("units"):
            continue

        review_path = REVIEWS_DIR / f"{pid}.json"
        review_data = (
            json.loads(review_path.read_text(encoding="utf-8-sig"))
            if review_path.exists()
            else {"questions": {}}
        )
        review_qs = review_data.get("questions", {})
        papers_scanned += 1

        for unit in listening["units"]:
            sentences = flatten_unit_sentences(unit)
            sent_by_id = {s["id"]: s for s in sentences}

            for q in unit.get("questions", []):
                qid = q["id"]
                ans_key = (q.get("answer") or "").strip().upper()
                options_map = {o["key"]: o["text"] for o in (q.get("options") or [])}
                answer_text = options_map.get(ans_key, "")
                current_ids = list(q.get("evidenceSentenceIds") or [])

                review_q = review_qs.get(qid)
                if not review_q:
                    status = "NO_REVIEW"
                    match_res = {"matchedIds": [], "candidates": [], "bestPair": None}
                    suggested_ids = current_ids
                    confidence = "low"
                else:
                    spans, explicit_ids = extract_review_spans(review_q)
                    match_res = match_spans_to_unit(
                        spans,
                        explicit_ids,
                        sentences,
                        q.get("prompt") or "",
                        answer_text,
                    )
                    status, suggested_ids, confidence = suggest_evidence(current_ids, match_res)

                counts[status] += 1
                counts["TOTAL"] += 1

                current_missing_ts = any(
                    sent_by_id.get(sid, {}).get("startMs") is None
                    or sent_by_id.get(sid, {}).get("endMs") is None
                    for sid in current_ids
                )
                if current_missing_ts:
                    counts["MISSING_TIMESTAMP"] += 1

                records.append({
                    "pid": pid,
                    "unit": unit["id"],
                    "qid": qid,
                    "number": q.get("number"),
                    "status": status,
                    "confidence": confidence,
                    "currentIds": current_ids,
                    "currentSentences": [
                        {
                            "id": sid,
                            "en": sent_by_id.get(sid, {}).get("en", ""),
                            "startMs": sent_by_id.get(sid, {}).get("startMs"),
                            "endMs": sent_by_id.get(sid, {}).get("endMs"),
                        }
                        for sid in current_ids
                    ],
                    "matchedIds": match_res["matchedIds"][:5],
                    "suggestedIds": suggested_ids,
                    "candidates": match_res["candidates"],
                    "bestPair": match_res["bestPair"],
                    "prompt": q.get("prompt", ""),
                    "answer": ans_key,
                    "answerText": answer_text,
                    "currentMissingTimestamp": current_missing_ts,
                })

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "papersScanned": papers_scanned,
        "summary": {
            "total": counts["TOTAL"],
            "match": counts["MATCH"],
            "mismatch": counts["MISMATCH"],
            "noText": counts["NO_TEXT"],
            "noReview": counts["NO_REVIEW"],
            "missingTimestamp": counts["MISSING_TIMESTAMP"],
        },
        "items": records,
    }


def apply_writes(
    report: dict[str, Any],
    adjudications_path: Path | None,
) -> tuple[int, list[str]]:
    """Write confirmed evidenceSentenceIds back to content/papers/<pid>/paper.json."""
    updates_by_paper: dict[str, dict[str, list[str]]] = defaultdict(dict)

    if adjudications_path is not None:
        adj_list = json.loads(adjudications_path.read_text(encoding="utf-8-sig"))
        for entry in adj_list:
            pid = entry["pid"]
            qid = entry["qid"]
            new_ids = entry["newIds"]
            old_ids = entry.get("oldIds")
            if new_ids and new_ids != old_ids:
                updates_by_paper[pid][qid] = new_ids
    else:
        for item in report["items"]:
            if item["status"] == "MISMATCH" and item["confidence"] == "high":
                if item["suggestedIds"] and item["suggestedIds"] != item["currentIds"]:
                    updates_by_paper[item["pid"]][item["qid"]] = item["suggestedIds"]

    changed_questions = 0
    changed_papers: list[str] = []

    for pid, qmap in sorted(updates_by_paper.items()):
        paper_path = PAPERS_DIR / pid / "paper.json"
        paper = json.loads(paper_path.read_text(encoding="utf-8-sig"))
        paper_modified = False

        for unit in paper.get("parts", {}).get("listening", {}).get("units", []):
            valid_ids = {s["id"] for s in flatten_unit_sentences(unit)}
            for q in unit.get("questions", []):
                qid = q["id"]
                if qid not in qmap:
                    continue
                new_ids = qmap[qid]
                for sid in new_ids:
                    if sid not in valid_ids:
                        raise ValueError(f"{pid} {qid}: sentence id {sid} not found in unit {unit['id']}")
                if q.get("evidenceSentenceIds") != new_ids:
                    q["evidenceSentenceIds"] = new_ids
                    changed_questions += 1
                    paper_modified = True

        if paper_modified:
            paper_path.write_text(
                json.dumps(paper, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            changed_papers.append(pid)

    return changed_questions, changed_papers


def main() -> int:
    parser = argparse.ArgumentParser(description="QC audit for listening evidenceSentenceIds")
    parser.add_argument("--check", action="store_true", help="Run audit and print summary")
    parser.add_argument("--write", action="store_true", help="Write confirmed updates to paper.json")
    parser.add_argument("--adjudications", type=Path, default=None, help="Path to adjudicated decisions JSON")
    parser.add_argument("--out", type=Path, default=None, help="Write audit JSON report to this path")
    parser.add_argument("--include-sample", action="store_true", help="Include sample-cet4 in audit")
    args = parser.parse_args()

    if not args.check and not args.write:
        args.check = True

    report = audit_all(include_sample=args.include_sample)
    s = report["summary"]
    print(
        f"[qc-listening-evidence] Scanned {report['papersScanned']} papers, {s['total']} questions: "
        f"MATCH={s['match']}, MISMATCH={s['mismatch']}, NO_TEXT={s['noText']}, "
        f"NO_REVIEW={s['noReview']}, MISSING_TS={s['missingTimestamp']}"
    )

    if args.write:
        changed_q, changed_p = apply_writes(report, args.adjudications)
        print(
            f"[qc-listening-evidence] Updated {changed_q} questions across {len(changed_p)} papers."
        )
        # Re-run audit after write so saved report reflects post-write state if --out is given
        report = audit_all(include_sample=args.include_sample)
        s2 = report["summary"]
        print(
            f"[qc-listening-evidence] Post-write: "
            f"MATCH={s2['match']}, MISMATCH={s2['mismatch']}, NO_TEXT={s2['noText']}, "
            f"MISSING_TS={s2['missingTimestamp']}"
        )

    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"[qc-listening-evidence] Wrote report to {args.out}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
