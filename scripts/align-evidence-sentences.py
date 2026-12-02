#!/usr/bin/env python3
"""
Offline Evidence Sentence Aligner for CET-4 Studio.

Populates `evidenceSentenceIds` for objective questions across all real
2020-2025 CET-4 papers (skipping `sample-cet4` which has hand-curated labels):
  - Banked Cloze (26-35): 100% exact sentence containing `{{N}}`.
  - Long Reading (36-45): 100% exact answer paragraph (matching `q.answer`),
    selecting the highest lexical/bigram-overlap sentence within that paragraph.
  - Careful Reading (46-55) & Listening (1-25): TF-IDF + stem + bigram overlap
    between `(q.prompt + correct option text)` and unit sentences, with a gentle
    monotonic order prior for Careful Reading.

Usage:
  python apps/cet4-studio/scripts/align-evidence-sentences.py
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter
from pathlib import Path
from typing import Any

PAPERS_DIR = Path(__file__).resolve().parent.parent / "content" / "papers"
WORD_RE = re.compile(r"[a-z]+")

STOP_WORDS = {
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "from", "as", "is", "are", "was", "were", "be", "been",
    "being", "have", "has", "had", "do", "does", "did", "that", "this", "these",
    "those", "it", "its", "they", "their", "them", "we", "our", "you", "your",
    "he", "him", "his", "she", "her", "can", "could", "will", "would", "shall",
    "should", "may", "might", "must", "not", "no", "nor", "so", "if", "then",
    "than", "when", "where", "what", "which", "who", "whom", "whose", "why",
    "how", "about", "into", "over", "after", "before", "between", "through",
    "during", "under", "above", "up", "down", "out", "off", "just", "more",
    "most", "some", "any", "all", "each", "both", "few", "many", "much", "such",
    "only", "very", "also", "even", "there", "here", "one", "two", "according",
    "passage", "author", "paragraph", "following", "says", "said", "man",
    "woman", "speaker", "conversation", "news", "report", "learn", "know",
}


def light_stem(word: str) -> str:
    w = word.lower()
    if len(w) <= 3:
        return w
    for suf in ("ingly", "edly", "ation", "tion", "sion", "ment", "ness", "able", "ible", "ical", "ally", "ing", "ied", "ies", "ful", "ous", "ive", "est", "ers", "ed", "es", "ly", "er", "al", "s"):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            w = w[: -len(suf)]
            break
    return w


def tokenize_stems(text: str) -> list[str]:
    raw = WORD_RE.findall(text.lower())
    return [light_stem(w) for w in raw if len(w) >= 3 and w not in STOP_WORDS]


def bigrams(tokens: list[str]) -> set[tuple[str, str]]:
    if len(tokens) < 2:
        return set()
    return {(tokens[i], tokens[i + 1]) for i in range(len(tokens) - 1)}


def build_idf(sentence_tokens_list: list[list[str]]) -> dict[str, float]:
    n = max(1, len(sentence_tokens_list))
    df: Counter[str] = Counter()
    for toks in sentence_tokens_list:
        for t in set(toks):
            df[t] += 1
    return {t: math.log((n + 1.0) / (c + 1.0)) + 1.0 for t, c in df.items()}


def score_sentence(
    q_tokens: list[str],
    q_bigrams: set[tuple[str, str]],
    s_tokens: list[str],
    s_bigrams: set[tuple[str, str]],
    idf: dict[str, float],
) -> float:
    if not q_tokens or not s_tokens:
        return 0.0
    s_set = set(s_tokens)
    q_set = set(q_tokens)
    overlap = q_set & s_set
    if not overlap:
        return 0.0
    tfidf_sum = sum(idf.get(t, 1.0) for t in overlap)
    norm = math.sqrt(len(q_set) * (len(s_set) + 4.0))
    base = tfidf_sum / max(1.0, norm)
    bi_overlap = len(q_bigrams & s_bigrams)
    return base + bi_overlap * 0.45


def align_unit_questions(
    sentences: list[dict[str, Any]],
    questions: list[dict[str, Any]],
    use_order_prior: bool = False,
) -> int:
    if not sentences or not questions:
        return 0
    sent_tokens = [tokenize_stems(s.get("en", "")) for s in sentences]
    sent_bigrams = [bigrams(t) for t in sent_tokens]
    idf = build_idf(sent_tokens)
    n_sents = len(sentences)
    n_qs = len(questions)
    updated = 0

    for q_idx, q in enumerate(questions):
        prompt = q.get("prompt") or ""
        answer_key = (q.get("answer") or "").strip().upper()
        opt_text = ""
        for opt in q.get("options") or []:
            if (opt.get("key") or "").strip().upper() == answer_key:
                opt_text = opt.get("text") or ""
                break

        # Weight prompt slightly more than answer option if both exist
        q_tokens = tokenize_stems(prompt) + tokenize_stems(opt_text)
        q_bi = bigrams(tokenize_stems(prompt)) | bigrams(tokenize_stems(opt_text))

        best_idx = 0
        best_score = -1.0
        expected_ratio = (q_idx + 0.5) / max(1, n_qs)

        for s_idx in range(n_sents):
            sc = score_sentence(q_tokens, q_bi, sent_tokens[s_idx], sent_bigrams[s_idx], idf)
            if use_order_prior and n_sents > 3:
                s_ratio = (s_idx + 0.5) / n_sents
                dist = abs(s_ratio - expected_ratio)
                # Gentle prior: up to +0.18 bonus when close to expected question position
                sc += max(0.0, 0.18 * (1.0 - dist * 1.4))
            if sc > best_score:
                best_score = sc
                best_idx = s_idx

        q["evidenceSentenceIds"] = [sentences[best_idx]["id"]]
        updated += 1

    return updated


def process_paper(paper_path: Path) -> tuple[int, int]:
    paper = json.loads(paper_path.read_text(encoding="utf-8-sig"))
    total_q = 0
    aligned_q = 0

    # Listening units
    listening = paper.get("parts", {}).get("listening")
    if listening:
        for unit in listening.get("units", []):
            sents = [
                s
                for p in unit.get("transcript", [])
                for s in p.get("sentences", [])
            ]
            qs = unit.get("questions", [])
            total_q += len(qs)
            aligned_q += align_unit_questions(sents, qs, use_order_prior=True)

    # Reading units
    reading = paper.get("parts", {}).get("reading")
    if reading:
        for unit in reading.get("units", []):
            utype = unit.get("type")
            qs = unit.get("questions", [])
            total_q += len(qs)

            if utype == "banked_cloze":
                sents = [
                    s
                    for p in unit.get("paragraphs", [])
                    for s in p.get("sentences", [])
                ]
                for q in qs:
                    marker = f"{{{{{q['number']}}}}}"
                    hit = next((s["id"] for s in sents if marker in s.get("en", "")), None)
                    if hit:
                        q["evidenceSentenceIds"] = [hit]
                        aligned_q += 1

            elif utype == "long_reading":
                para_by_label = {
                    (p.get("label") or "").strip().upper(): p
                    for p in unit.get("paragraphs", [])
                    if p.get("label")
                }
                for q in qs:
                    ans = (q.get("answer") or "").strip().upper()
                    para = para_by_label.get(ans)
                    if not para:
                        continue
                    sents = para.get("sentences", [])
                    if not sents:
                        continue
                    if len(sents) == 1:
                        q["evidenceSentenceIds"] = [sents[0]["id"]]
                        aligned_q += 1
                    else:
                        aligned_q += align_unit_questions(sents, [q], use_order_prior=False)

            elif utype == "careful_reading":
                sents = [
                    s
                    for p in unit.get("paragraphs", [])
                    for s in p.get("sentences", [])
                ]
                aligned_q += align_unit_questions(sents, qs, use_order_prior=True)

    paper_path.write_text(
        json.dumps(paper, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return aligned_q, total_q


def main() -> int:
    papers_done = 0
    total_aligned = 0
    total_questions = 0

    for d in sorted(PAPERS_DIR.iterdir()):
        if not d.is_dir() or d.name == "sample-cet4":
            continue
        pjson = d / "paper.json"
        if not pjson.exists():
            continue
        a, t = process_paper(pjson)
        papers_done += 1
        total_aligned += a
        total_questions += t

    print(
        json.dumps(
            {
                "papers_processed": papers_done,
                "questions_aligned": total_aligned,
                "questions_total": total_questions,
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
