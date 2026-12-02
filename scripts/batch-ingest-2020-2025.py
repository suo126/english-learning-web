#!/usr/bin/env python3
"""
Deterministic parallel batch ingest for 2020-2025 CET-4 past papers.
Downloads verified open GitHub sources, generates strict Core-only `paper.draft.json`
+ `raw.md` + `audio.mp3` into `raw/cet4-YYYY-MM-S/`, ready for
`pnpm --filter @vibe/cet4-studio batch:convert -- --from-draft`.

Sources:
  - Objective 55Q / 30Q structured text: https://github.com/boshi-xixixi/shuatou-cet4 (MIT)
  - Official MP3 audio (25/25 full sets) + text PDFs: https://github.com/kemakiko9566-design/CET-Master
  - 2023 Writing/Translation Markdown: https://github.com/wamich/english-exem-md (GPL-2.0)

Usage:
  python scripts/batch-ingest-2020-2025.py            # all 2020-2025 (37 valid sets)
  python scripts/batch-ingest-2020-2025.py --full-only # only the 25 full 55Q sets with MP3
"""

import concurrent.futures
import json
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pymupdf

APP_ROOT = Path(__file__).resolve().parent.parent
RAW_ROOT = APP_ROOT / "raw"
CONTENT_ROOT = APP_ROOT / "content" / "papers"

SHUATOU_BASE = "https://raw.githubusercontent.com/boshi-xixixi/shuatou-cet4/main/src/data/exams"
WAMICH_BASE = "https://raw.githubusercontent.com/wamich/english-exem-md/main/CET4"
CET_MASTER_BASE = (
    "https://raw.githubusercontent.com/kemakiko9566-design/CET-Master/master/"
    + urllib.parse.quote("CET-4 真题")
)

DEFAULT_LISTENING_RANGES = [
    (1, 2),
    (3, 4),
    (5, 7),
    (8, 11),
    (12, 15),
    (16, 18),
    (19, 21),
    (22, 25),
]


def fetch_bytes(url: str, timeout: int = 45, retries: int = 2) -> Optional[bytes]:
    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "cet4-studio-batch/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if resp.status != 200:
                    return None
                return resp.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            last_err = e
        except Exception as e:
            last_err = e
    if last_err:
        print(f"  [WARN] fetch failed ({url}): {last_err}")
    return None


ABBREV_END_RE = re.compile(
    r"\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|No|vs|etc|e\.g|i\.e|U\.S|U\.K|a\.m|p\.m)\.$",
    re.IGNORECASE,
)


def split_sentences(text: str) -> List[str]:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return []
    # Fixed-width lookbehinds for Python stdlib re
    raw_parts = re.split(
        r'(?<=[.!?])\s+(?=[A-Z"“\'‘(\[{])|(?<=[.!?]["”\'])\s+(?=[A-Z"“\'‘(\[{])',
        cleaned,
    )
    merged: List[str] = []
    for part in raw_parts:
        p = part.strip()
        if not p:
            continue
        if merged and ABBREV_END_RE.search(merged[-1]):
            merged[-1] = f"{merged[-1]} {p}"
        else:
            merged.append(p)
    return merged if merged else [cleaned]


def normalize_blanks(text: str) -> str:
    # Convert [26], __(26)__, __26__, (26) into {{26}} for questions 26..35
    text = re.sub(r"\[(\d{2})\]", r"{{\1}}", text)
    text = re.sub(r"_*\((\d{2})\)_*", r"{{\1}}", text)
    text = re.sub(r"_{2,}\s*(\d{2})\s*_{2,}", r"{{\1}}", text)
    return text


def extract_writing_translation_from_text(text: str) -> Tuple[Optional[str], Optional[str]]:
    cleaned = re.sub(r"\r\n?", "\n", text)
    cleaned = re.sub(r"[ \t]+", " ", cleaned)
    cleaned = re.sub(r"\n\s*\n+", "\n", cleaned)

    writing = None
    m_w = re.search(
        r"Part\s*I\b.*?Writing.*?\n(.*?)(?=\n\s*(?:##\s*)?Part\s*II\b)",
        cleaned,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if m_w:
        w = m_w.group(1).strip()
        w = re.sub(r"^\(?30\s*minutes?\)?\s*", "", w, flags=re.IGNORECASE).strip()
        w = re.sub(r"\*{1,2}|_|</?u>", "", w).strip()
        w = re.sub(r"^Directions\s*:\s*", "", w, flags=re.IGNORECASE).strip()
        if len(w) >= 40:
            writing = re.sub(r"\s+", " ", w)

    translation = None
    m_t = re.search(
        r"Part\s*IV\b.*?Translation.*?\n(.*?)(?=\n\s*(?:<!--\s*Page|\bKEYS\b|Part\s*II\b|参考答案|Part\s*I\b|$))",
        cleaned,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if m_t:
        t_block = m_t.group(1).strip()
        t_block = re.sub(
            r".*?Answer\s+Sheet\s*2\.?\s*", "", t_block, flags=re.IGNORECASE | re.DOTALL
        ).strip()
        t_block = re.sub(r"\*{1,2}|_|</?u>", "", t_block).strip()
        t_block = re.sub(r"\s*\n\s*", "", t_block).strip()
        t_block = re.sub(r"^[\.\s]+", "", t_block).strip()
        # Require substantial Chinese characters so garbled OCR doesn't sneak in
        zh_chars = len(re.findall(r"[\u4e00-\u9fff]", t_block))
        if zh_chars >= 35:
            translation = t_block

    return writing, translation


def fetch_writing_and_translation(
    year: str, month: str, set_no: str
) -> Tuple[Optional[str], Optional[str], str]:
    # 1. Try wamich/english-exem-md (clean Markdown for 2023.06 / 2023.12)
    if year == "2023" and month in ("06", "12"):
        wamich_url = f"{WAMICH_BASE}/{year}.{month}/cet4-{year}-{month}-{set_no}.md"
        md_bytes = fetch_bytes(wamich_url, timeout=20, retries=1)
        if md_bytes:
            w, t = extract_writing_translation_from_text(
                md_bytes.decode("utf-8", errors="replace")
            )
            if w or t:
                return w, t, "wamich"

    # 2. Try kemakiko9566-design/CET-Master exam PDF (text-selectable PDFs)
    pdf_url = f"{CET_MASTER_BASE}/cet4_{year}/cet4_{year}_{month}_{set_no}.pdf"
    pdf_bytes = fetch_bytes(pdf_url, timeout=35, retries=1)
    if pdf_bytes:
        try:
            with tempfile.TemporaryDirectory() as tmp:
                pdf_path = Path(tmp) / "exam.pdf"
                pdf_path.write_bytes(pdf_bytes)
                doc = pymupdf.open(pdf_path)
                full_text = "\n\n".join(page.get_text("text") for page in doc)
                doc.close()
            if len(full_text.strip()) >= 500:
                w, t = extract_writing_translation_from_text(full_text)
                if w or t:
                    return w, t, "cet-master-pdf"
        except Exception:
            pass

    return None, None, "none"


def parse_passage_q_range(title: str, fallback: Tuple[int, int]) -> Tuple[int, int]:
    m = re.search(r"Questions?\s+(\d+)\s+(?:to|and|-|–)\s+(\d+)", title, re.IGNORECASE)
    if m:
        return int(m.group(1)), int(m.group(2))
    return fallback


def build_listening_part(sec: dict, audio_file: Optional[str]) -> dict:
    passages = sec.get("passages", [])
    questions_by_num: Dict[int, dict] = {}
    for q in sec.get("questions", []):
        num = int(q["qid"])
        opts = [
            {"key": str(o["letter"]).strip().upper(), "text": str(o["en"]).strip()}
            for o in q.get("options", [])
            if str(o.get("en", "")).strip()
        ]
        questions_by_num[num] = {
            "id": f"q{num}",
            "number": num,
            "prompt": str(q.get("stemEn") or f"Question {num}").strip(),
            "options": opts,
            "answer": str(q["answer"]).strip().upper(),
        }

    units = []
    used_q_nums = set()

    for idx, p in enumerate(passages):
        if idx < 3:
            section = "section_a"
            unit_id = f"l-sec-a-{idx + 1}"
            sec_label = f"Section A · 短篇新闻 {idx + 1}"
            unit_title = f"News Report {idx + 1}"
        elif idx < 5:
            section = "section_b"
            unit_id = f"l-sec-b-{idx - 2}"
            sec_label = f"Section B · 长对话 {idx - 2}"
            unit_title = f"Conversation {idx - 2}"
        else:
            section = "section_c"
            unit_id = f"l-sec-c-{idx - 4}"
            sec_label = f"Section C · 听力篇章 {idx - 4}"
            unit_title = f"Passage {idx - 4}"

        fallback = (
            DEFAULT_LISTENING_RANGES[idx]
            if idx < len(DEFAULT_LISTENING_RANGES)
            else (1, 25)
        )
        start_q, end_q = parse_passage_q_range(str(p.get("title", "")), fallback)
        unit_qs = [
            questions_by_num[n]
            for n in range(start_q, end_q + 1)
            if n in questions_by_num and n not in used_q_nums
        ]
        for q in unit_qs:
            used_q_nums.add(q["number"])

        if not unit_qs:
            continue

        sentences = []
        s_counter = 1
        for item in p.get("items", []):
            raw_en = str(item.get("en") or "").strip()
            if not raw_en:
                continue
            # Detect speaker prefix like "M:" or "W:" for conversations
            speaker = None
            sp_match = re.match(r"^(M|W)\s*[:：]\s*(.+)$", raw_en)
            if sp_match and section == "section_b":
                speaker = sp_match.group(1)
                raw_en = sp_match.group(2).strip()
            for sent in split_sentences(raw_en):
                entry = {"id": f"{unit_id}-s{s_counter}", "en": sent}
                if speaker:
                    entry["speaker"] = speaker
                sentences.append(entry)
                s_counter += 1

        if not sentences:
            sentences = [{"id": f"{unit_id}-s1", "en": "(Transcript unavailable)"}]

        units.append(
            {
                "id": unit_id,
                "section": section,
                "sectionLabel": sec_label,
                "title": unit_title,
                "directions": str(p.get("title", "")).strip() or None,
                "transcript": [{"id": f"{unit_id}-p1", "sentences": sentences}],
                "questions": unit_qs,
            }
        )

    # Remove None directions cleanly
    for u in units:
        if u["directions"] is None:
            del u["directions"]

    # Sanity check: attach any leftover questions if numbering deviated
    leftovers = [
        questions_by_num[n]
        for n in sorted(questions_by_num.keys())
        if n not in used_q_nums
    ]
    if leftovers and units:
        units[-1]["questions"].extend(leftovers)

    part: dict = {
        "title": "Part II Listening Comprehension",
        "timeLimitMinutes": 25,
        "units": units,
    }
    if audio_file:
        part["audioFile"] = audio_file
    return part


def build_banked_cloze_unit(sec: dict) -> dict:
    word_bank = [
        {"key": str(w["letter"]).strip().upper(), "text": str(w["word"]).strip()}
        for w in sec.get("wordBank", [])
    ]

    paragraphs = []
    p_idx = 1
    for p in sec.get("passages", []):
        for item in p.get("items", []):
            raw_en = normalize_blanks(str(item.get("en") or "").strip())
            if not raw_en:
                continue
            sents = [
                {"id": f"r-a-p{p_idx}-s{s_idx}", "en": s}
                for s_idx, s in enumerate(split_sentences(raw_en), start=1)
            ]
            paragraphs.append({"id": f"r-a-p{p_idx}", "sentences": sents})
            p_idx += 1

    questions = [
        {
            "id": f"q{int(q['qid'])}",
            "number": int(q["qid"]),
            "answer": str(q["answer"]).strip().upper(),
        }
        for q in sec.get("questions", [])
    ]

    return {
        "id": "r-sec-a",
        "type": "banked_cloze",
        "sectionLabel": "Section A · 选词填空",
        "title": "Banked Cloze",
        "directions": "Fill in each blank (26–35) with one word from the word bank below.",
        "wordBank": word_bank,
        "paragraphs": paragraphs,
        "questions": questions,
    }


def build_long_reading_unit(sec: dict) -> dict:
    paragraphs = []
    for p in sec.get("paragraphs", []):
        label = str(p["letter"]).strip().upper()
        raw_en = str(p.get("en") or "").strip()
        sents = [
            {"id": f"r-b-p{label}-s{s_idx}", "en": s}
            for s_idx, s in enumerate(split_sentences(raw_en), start=1)
        ]
        if sents:
            paragraphs.append(
                {"id": f"r-b-p{label}", "label": label, "sentences": sents}
            )

    questions = []
    for q in sec.get("questions", []):
        ans = str(q.get("answer") or "").strip().upper()
        if not ans:
            m_ans = re.search(r"【答案】\s*([A-Z])", str(q.get("analysis") or ""))
            if m_ans:
                ans = m_ans.group(1)
        questions.append(
            {
                "id": f"q{int(q['qid'])}",
                "number": int(q["qid"]),
                "prompt": str(q.get("stemEn") or "").strip(),
                "answer": ans,
            }
        )

    title = str(sec.get("passageTitle") or "Long Reading Matching").strip()
    return {
        "id": "r-sec-b",
        "type": "long_reading",
        "sectionLabel": "Section B · 长篇阅读（段落匹配）",
        "title": title,
        "directions": "Match each statement (36–45) to the paragraph that contains the corresponding information.",
        "paragraphs": paragraphs,
        "questions": questions,
    }


def build_careful_reading_unit(sec: dict, idx: int) -> dict:
    unit_id = f"r-sec-c-{idx}"
    label_word = "Passage One" if idx == 1 else "Passage Two"
    q_range = "46 to 50" if idx == 1 else "51 to 55"

    paragraphs = []
    p_idx = 1
    for p in sec.get("passages", []):
        for item in p.get("items", []):
            raw_en = str(item.get("en") or "").strip()
            if not raw_en:
                continue
            sents = [
                {"id": f"r-c{idx}-p{p_idx}-s{s_idx}", "en": s}
                for s_idx, s in enumerate(split_sentences(raw_en), start=1)
            ]
            paragraphs.append({"id": f"r-c{idx}-p{p_idx}", "sentences": sents})
            p_idx += 1

    questions = []
    for q in sec.get("questions", []):
        num = int(q["qid"])
        opts = [
            {"key": str(o["letter"]).strip().upper(), "text": str(o["en"]).strip()}
            for o in q.get("options", [])
            if str(o.get("en", "")).strip()
        ]
        questions.append(
            {
                "id": f"q{num}",
                "number": num,
                "prompt": str(q.get("stemEn") or f"Question {num}").strip(),
                "options": opts,
                "answer": str(q["answer"]).strip().upper(),
            }
        )

    return {
        "id": unit_id,
        "type": "careful_reading",
        "sectionLabel": f"Section C · 仔细阅读 · {label_word}",
        "title": f"Careful Reading · {label_word}",
        "directions": f"Read {label_word} carefully and choose the best answer (A, B, C, or D) for Questions {q_range}.",
        "paragraphs": paragraphs,
        "questions": questions,
    }


def process_one(spec: str, total_expected: int, force: bool = False) -> Tuple[str, str]:
    year, month, set_no = spec.split("-")
    paper_id = f"cet4-{year}-{month}-{set_no}"

    if not force and (CONTENT_ROOT / paper_id / "paper.json").exists():
        return paper_id, "SKIP (already archived)"

    exam_bytes = fetch_bytes(f"{SHUATOU_BASE}/{spec}.json", timeout=30)
    if not exam_bytes:
        return paper_id, "FAIL (missing shuatou JSON)"
    exam_data = json.loads(exam_bytes.decode("utf-8"))
    sections = exam_data.get("sections", [])

    sec_listening = next((s for s in sections if s.get("slug") == "listening"), None)
    sec_banked = next((s for s in sections if s.get("slug") == "part3-section-a"), None)
    sec_long = next((s for s in sections if s.get("slug") == "part3-section-b"), None)
    sec_careful = sorted(
        [s for s in sections if str(s.get("slug", "")).startswith("part3-section-c")],
        key=lambda s: str(s.get("slug", "")),
    )

    out_dir = RAW_ROOT / paper_id
    out_dir.mkdir(parents=True, exist_ok=True)

    # Download official MP3 if this paper has a listening section
    audio_file: Optional[str] = None
    if sec_listening and sec_listening.get("questions"):
        audio_dest = out_dir / "audio.mp3"
        if audio_dest.exists() and audio_dest.stat().st_size > 100_000:
            audio_file = "audio.mp3"
        else:
            mp3_url = f"{CET_MASTER_BASE}/cet4_{year}/cet4_{year}_{month}_{set_no}.mp3"
            mp3_bytes = fetch_bytes(mp3_url, timeout=60, retries=2)
            if mp3_bytes and len(mp3_bytes) > 100_000:
                audio_dest.write_bytes(mp3_bytes)
                audio_file = "audio.mp3"

    # Fetch Writing & Translation prompts when text-selectable
    writing_dir, translation_zh, wt_src = fetch_writing_and_translation(
        year, month, set_no
    )

    parts: dict = {}
    if writing_dir:
        parts["writing"] = {
            "id": "part1-writing",
            "title": "Part I Writing",
            "directions": writing_dir,
            "timeLimitMinutes": 30,
            "minWords": 120,
            "maxWords": 180,
        }

    if sec_listening and sec_listening.get("questions"):
        parts["listening"] = build_listening_part(sec_listening, audio_file)

    reading_units = []
    if sec_banked and sec_banked.get("questions"):
        reading_units.append(build_banked_cloze_unit(sec_banked))
    if sec_long and sec_long.get("questions"):
        reading_units.append(build_long_reading_unit(sec_long))
    for c_idx, sec_c in enumerate(sec_careful, start=1):
        if sec_c.get("questions"):
            reading_units.append(build_careful_reading_unit(sec_c, c_idx))

    if reading_units:
        parts["reading"] = {
            "title": "Part III Reading Comprehension",
            "timeLimitMinutes": 40,
            "units": reading_units,
        }

    if translation_zh:
        parts["translation"] = {
            "id": "part4-translation",
            "title": "Part IV Translation",
            "directions": "For this part, you are allowed 30 minutes to translate a passage from Chinese into English.",
            "timeLimitMinutes": 30,
            "sourceZh": translation_zh,
        }

    is_full = total_expected == 55
    tags = ["真题", f"{year}年{int(month)}月", f"第{set_no}套"]
    if not is_full:
        tags.append("阅读专练")

    draft = {
        "schemaVersion": "1.0",
        "id": paper_id,
        "examType": "cet4",
        "title": f"{year}年{int(month)}月英语四级真题 · 第 {set_no} 套",
        "year": int(year),
        "month": int(month),
        "setNumber": int(set_no),
        "difficulty": "medium",
        "tags": tags,
        "parts": parts,
    }

    (out_dir / "paper.draft.json").write_text(
        json.dumps(draft, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (out_dir / "raw.md").write_text(
        f"# {draft['title']}\n\n- paperId: `{paper_id}`\n- objectiveQs: {total_expected}\n- audioFile: `{audio_file or 'NONE'}`\n- writing/translation: `{wt_src}`\n",
        encoding="utf-8",
    )

    return (
        paper_id,
        f"OK ({total_expected}Q, audio={'yes' if audio_file else ('n/a' if not is_full else 'MISSING')}, wt={wt_src})",
    )


def main() -> None:
    full_only = "--full-only" in sys.argv
    force = "--force" in sys.argv

    idx_bytes = fetch_bytes(f"{SHUATOU_BASE}/index.json", timeout=30)
    if not idx_bytes:
        raise RuntimeError("Failed to fetch shuatou-cet4 index.json")
    index = json.loads(idx_bytes.decode("utf-8"))

    targets = [
        (item["paper"], int(item["total"]))
        for item in index
        if re.match(r"^202[0-5]-", str(item.get("paper", "")))
        and (int(item.get("total", 0)) == 55 or (not full_only and int(item.get("total", 0)) == 30))
    ]
    targets.sort(key=lambda x: x[0])

    print(
        f"Planned ingest: {len(targets)} papers (2020-2025, full_only={full_only})"
    )

    failed = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futures = {
            pool.submit(process_one, spec, total, force): spec
            for spec, total in targets
        }
        for fut in concurrent.futures.as_completed(futures):
            spec = futures[fut]
            try:
                pid, status = fut.result()
                print(f"  [{pid}] {status}")
                if status.startswith("FAIL"):
                    failed += 1
            except Exception as e:
                print(f"  [cet4-{spec}] ERROR: {e}")
                failed += 1

    print(f"\nIngest finished: {len(targets) - failed} ready/skipped, {failed} failed.")
    if failed > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
