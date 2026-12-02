#!/usr/bin/env python3
"""
Deterministic hybrid CET-4 past paper fetcher -> apps/cet4-studio/raw/<paperId>/
Combines public GitHub open sources cleanly (no browser scraping, no OCR dependency):
  1. Objective sections (25 Listening + transcripts + 30 Reading + answers):
     https://github.com/boshi-xixixi/shuatou-cet4 (MIT, 2015-2026)
  2. Writing & Translation prompts:
     - https://github.com/wamich/english-exem-md (GPL-2.0, 2023.06 / 2023.12)
     - https://github.com/kemakiko9566-design/CET-Master text-selectable PDFs
  3. Official Listening MP3 audio:
     https://github.com/kemakiko9566-design/CET-Master (25 unique 2020-2025 MP3s)

Outputs per paper inside raw/cet4-YYYY-MM-S/:
  - raw.md                  (full unified raw markdown)
  - audio.mp3               (when available; omitted cleanly for soft-publish)
  - chunks/input-1.md       (Chunk 1 input: Metadata + Writing + Listening)
  - chunks/input-2.md       (Chunk 2 input: Banked Cloze + Long Reading)
  - chunks/input-3.md       (Chunk 3 input: Careful Reading + Translation)

Usage:
  python scripts/fetch-cet4-raw.py 2024-12-1 2023-06-1
"""

import json
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Optional, Tuple

import pymupdf

APP_ROOT = Path(__file__).resolve().parent.parent
RAW_ROOT = APP_ROOT / "raw"

SHUATOU_BASE = "https://raw.githubusercontent.com/boshi-xixixi/shuatou-cet4/main/src/data/exams"
WAMICH_BASE = "https://raw.githubusercontent.com/wamich/english-exem-md/main/CET4"
CET_MASTER_BASE = (
    "https://raw.githubusercontent.com/kemakiko9566-design/CET-Master/master/"
    + urllib.parse.quote("CET-4 真题")
)


def fetch_bytes(url: str, timeout: int = 45) -> Optional[bytes]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "cet4-studio-fetcher/1.1"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            return resp.read()
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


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
        if len(w) >= 40:
            writing = re.sub(r"\s+", " ", w)

    translation = None
    m_t = re.search(
        r"Part\s*IV\b.*?Translation.*?\n(.*?)(?=\n\s*(?:<!--\s*Page|\bKEYS\b|Part\s*II\b|参考答案|$))",
        cleaned,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if m_t:
        t_block = m_t.group(1).strip()
        # Extract the Chinese paragraph after Directions
        t_block = re.sub(
            r".*?Answer\s+Sheet\s*2\.?\s*", "", t_block, flags=re.IGNORECASE | re.DOTALL
        ).strip()
        t_block = re.sub(r"\*{1,2}|_|</?u>", "", t_block).strip()
        # Join wrapped Chinese lines cleanly
        t_block = re.sub(r"\s*\n\s*", "", t_block).strip()
        if len(t_block) >= 40:
            translation = t_block

    return writing, translation


def fetch_writing_and_translation(
    year: str, month: str, set_no: str
) -> Tuple[Optional[str], Optional[str], str]:
    # 1. Try wamich/english-exem-md (clean Markdown)
    wamich_url = f"{WAMICH_BASE}/{year}.{month}/cet4-{year}-{month}-{set_no}.md"
    md_bytes = fetch_bytes(wamich_url, timeout=20)
    if md_bytes:
        w, t = extract_writing_translation_from_text(md_bytes.decode("utf-8", errors="replace"))
        if w or t:
            return w, t, "wamich/english-exem-md"

    # 2. Try kemakiko9566-design/CET-Master exam PDF (text-selectable PDFs)
    pdf_url = f"{CET_MASTER_BASE}/cet4_{year}/cet4_{year}_{month}_{set_no}.pdf"
    pdf_bytes = fetch_bytes(pdf_url, timeout=40)
    if pdf_bytes:
        with tempfile.TemporaryDirectory() as tmp:
            pdf_path = Path(tmp) / "exam.pdf"
            pdf_path.write_bytes(pdf_bytes)
            doc = pymupdf.open(pdf_path)
            full_text = "\n\n".join(page.get_text("text") for page in doc)
            doc.close()
        w, t = extract_writing_translation_from_text(full_text)
        if w or t:
            return w, t, "kemakiko9566-design/CET-Master (PDF)"

    return None, None, "none"


def render_listening_md(section: dict, audio_file: Optional[str]) -> str:
    lines = [
        "## Part II Listening Comprehension",
        f"- audioFile: `{audio_file or 'NONE'}`",
        "",
        "### Listening Transcript Passages",
        "",
    ]
    for idx, p in enumerate(section.get("passages", []), start=1):
        lines.append(f"#### Passage {idx}: {p.get('title', '').strip()}")
        for item in p.get("items", []):
            en = (item.get("en") or "").strip()
            if en:
                lines.append(f"- [{item.get('n', '')}] {en}")
        lines.append("")

    lines.append("### Listening Questions (1-25) & Official Answers")
    lines.append("")
    for q in section.get("questions", []):
        qid = q.get("qid")
        stem = (q.get("stemEn") or "").strip()
        ans = (q.get("answer") or "").strip().upper()
        lines.append(f"**Q{qid}.** {stem}")
        for opt in q.get("options", []):
            lines.append(f"- {opt.get('letter')}) {(opt.get('en') or '').strip()}")
        lines.append(f"- **Answer**: {ans}")
        lines.append("")
    return "\n".join(lines)


def render_banked_cloze_md(section: dict) -> str:
    lines = [
        "## Part III Reading — Section A (Banked Cloze, Q26-35)",
        f"- Title: {section.get('title', '').strip()}",
        "",
        "### Word Bank",
    ]
    for w in section.get("wordBank", []):
        lines.append(f"- {w.get('letter')}) {w.get('word')}")
    lines.append("")
    lines.append("### Passage")
    for p in section.get("passages", []):
        for item in p.get("items", []):
            en = (item.get("en") or "").strip()
            if en:
                lines.append(f"[P{item.get('n', '')}] {en}")
                lines.append("")
    lines.append("### Answers (Q26-35)")
    for q in section.get("questions", []):
        lines.append(
            f"- Q{q.get('qid')}: **{q.get('answer')}** ({q.get('answerWord', '')})"
        )
    lines.append("")
    return "\n".join(lines)


def render_long_reading_md(section: dict) -> str:
    lines = [
        "## Part III Reading — Section B (Long Reading Matching, Q36-45)",
        f"- Passage Title: {(section.get('passageTitle') or section.get('title') or '').strip()}",
        "",
        "### Labeled Paragraphs",
    ]
    for p in section.get("paragraphs", []):
        lines.append(f"[{p.get('letter')}] {(p.get('en') or '').strip()}")
        lines.append("")
    lines.append("### Statements & Answers (Q36-45)")
    for q in section.get("questions", []):
        lines.append(
            f"- **Q{q.get('qid')}.** {(q.get('stemEn') or '').strip()} → **Answer**: {q.get('answer')}"
        )
    lines.append("")
    return "\n".join(lines)


def render_careful_reading_md(sections: list) -> str:
    lines = ["## Part III Reading — Section C (Careful Reading, Q46-55)", ""]
    for idx, sec in enumerate(sections, start=1):
        lines.append(f"### Passage {idx}: {sec.get('title', '').strip()}")
        for p in sec.get("passages", []):
            for item in p.get("items", []):
                en = (item.get("en") or "").strip()
                if en:
                    lines.append(f"[{item.get('n', '')}] {en}")
                    lines.append("")
        lines.append(f"#### Questions (Passage {idx})")
        for q in sec.get("questions", []):
            lines.append(f"**Q{q.get('qid')}.** {(q.get('stemEn') or '').strip()}")
            for opt in q.get("options", []):
                lines.append(f"- {opt.get('letter')}) {(opt.get('en') or '').strip()}")
            lines.append(f"- **Answer**: {q.get('answer')}")
            lines.append("")
    return "\n".join(lines)


def fetch_paper(spec: str) -> None:
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d+)", spec.strip())
    if not m:
        raise ValueError(f"Invalid paper spec '{spec}'. Expected YYYY-MM-S (e.g. 2024-12-1)")
    year, month, set_no = m.group(1), m.group(2), m.group(3)
    paper_id = f"cet4-{year}-{month}-{set_no}"

    out_dir = RAW_ROOT / paper_id
    chunks_dir = out_dir / "chunks"
    chunks_dir.mkdir(parents=True, exist_ok=True)

    # 1. Fetch objective exam data from boshi-xixixi/shuatou-cet4 (MIT)
    exam_url = f"{SHUATOU_BASE}/{year}-{month}-{set_no}.json"
    print(f"[FETCH] {paper_id}: downloading structured objective text from shuatou-cet4...")
    exam_bytes = fetch_bytes(exam_url, timeout=30)
    if not exam_bytes:
        raise RuntimeError(f"Paper JSON not found at {exam_url}")
    exam_data = json.loads(exam_bytes.decode("utf-8"))

    sections = exam_data.get("sections", [])
    sec_listening = next((s for s in sections if s.get("slug") == "listening"), None)
    sec_banked = next((s for s in sections if s.get("slug") == "part3-section-a"), None)
    sec_long = next((s for s in sections if s.get("slug") == "part3-section-b"), None)
    sec_careful = [
        s for s in sections if str(s.get("slug", "")).startswith("part3-section-c")
    ]

    # 2. Fetch Writing & Translation prompts
    print(f"[FETCH] {paper_id}: fetching Part I Writing & Part IV Translation...")
    writing_dir, translation_zh, wt_source = fetch_writing_and_translation(
        year, month, set_no
    )
    print(
        f"[OK]    {paper_id}: writing={'yes' if writing_dir else 'no'}, translation={'yes' if translation_zh else 'no'} (via {wt_source})"
    )

    # 3. Fetch Official MP3 from kemakiko9566-design/CET-Master (skip if already downloaded)
    audio_dest = out_dir / "audio.mp3"
    has_mp3 = audio_dest.exists() and audio_dest.stat().st_size > 100_000
    if not has_mp3:
        mp3_url = f"{CET_MASTER_BASE}/cet4_{year}/cet4_{year}_{month}_{set_no}.mp3"
        print(f"[FETCH] {paper_id}: downloading official MP3 from CET-Master...")
        mp3_bytes = fetch_bytes(mp3_url, timeout=60)
        if mp3_bytes:
            audio_dest.write_bytes(mp3_bytes)
            has_mp3 = True
            print(f"[OK]    {paper_id}: audio.mp3 saved ({len(mp3_bytes) // 1024} KB)")
        else:
            print(f"[WARN]  {paper_id}: MP3 not available (will soft-publish without audio)")
    else:
        print(f"[OK]    {paper_id}: reusing existing audio.mp3 ({audio_dest.stat().st_size // 1024} KB)")

    audio_file = "audio.mp3" if has_mp3 else None

    header = "\n".join(
        [
            f"# {year}年{int(month)}月大学英语四级考试真题（第{set_no}套）",
            "",
            f"- paperId: `{paper_id}`",
            f"- year: {int(year)}",
            f"- month: {int(month)}",
            f"- setNumber: {int(set_no)}",
            f"- audioFile: `{audio_file or 'NONE'}`",
            f"- sources: `boshi-xixixi/shuatou-cet4` (MIT) + `{wt_source}` + `kemakiko9566-design/CET-Master` (MP3)",
            "",
        ]
    )

    writing_md = (
        f"## Part I Writing\n\nDirections: {writing_dir}\n"
        if writing_dir
        else "## Part I Writing\n\n(Not present in source)\n"
    )
    listening_md = (
        render_listening_md(sec_listening, audio_file)
        if sec_listening
        else "## Part II Listening Comprehension\n\n(Not present in source)\n"
    )
    banked_md = render_banked_cloze_md(sec_banked) if sec_banked else ""
    long_md = render_long_reading_md(sec_long) if sec_long else ""
    careful_md = render_careful_reading_md(sec_careful) if sec_careful else ""
    translation_md = (
        f"## Part IV Translation\n\nDirections: For this part, you are allowed 30 minutes to translate a passage from Chinese into English.\n\nSource Chinese:\n{translation_zh}\n"
        if translation_zh
        else "## Part IV Translation\n\n(Not present in source)\n"
    )

    # Write full raw.md
    full_md = "\n\n---\n\n".join(
        part
        for part in [header, writing_md, listening_md, banked_md, long_md, careful_md, translation_md]
        if part.strip()
    )
    (out_dir / "raw.md").write_text(full_md, encoding="utf-8")

    # Write 3 clean chunk inputs for parallel lightweight subagents
    (chunks_dir / "input-1.md").write_text(
        f"{header}\n---\n\n{writing_md}\n---\n\n{listening_md}", encoding="utf-8"
    )
    (chunks_dir / "input-2.md").write_text(
        f"{header}\n---\n\n{banked_md}\n---\n\n{long_md}", encoding="utf-8"
    )
    (chunks_dir / "input-3.md").write_text(
        f"{header}\n---\n\n{careful_md}\n---\n\n{translation_md}", encoding="utf-8"
    )

    q_count = sum(len(s.get("questions", [])) for s in sections)
    print(
        f"[DONE]  {paper_id}: raw.md ({len(full_md)} chars), objectiveQs={q_count}, audio={'yes' if has_mp3 else 'no'}, chunks/input-1..3.md ready."
    )


def main() -> None:
    specs = sys.argv[1:]
    if not specs:
        print("Usage: python scripts/fetch-cet4-raw.py <YYYY-MM-S> [YYYY-MM-S ...]")
        sys.exit(1)
    for spec in specs:
        fetch_paper(spec)


if __name__ == "__main__":
    main()
