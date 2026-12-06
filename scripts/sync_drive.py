#!/usr/bin/env python3
"""
Scan PDFs in the Google Drive `Papers_PDF_Backup` folder via `gdrive`,
extract first-page metadata/abstracts with `pypdf`, and merge new entries
into `data/library.json` (preserving all existing notes and tags).

Usage:
  python3 scripts/sync_drive.py [--push]
"""

import argparse
import datetime as dt
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
LIBRARY_PATH = REPO_ROOT / "data" / "library.json"
DEFAULT_FOLDER_ID = "1EAt8w211P4skhsE5Sj-troFlKrUEdR-w"


def parse_filename_fallback(filename: str) -> dict:
    stem = re.sub(r"\.pdf$", "", filename, flags=re.I).strip()
    m_arxiv = re.match(r"^(\d{4}\.\d{4,5})(?:v\d+)?$", stem)
    if m_arxiv:
        aid = m_arxiv.group(1)
        return {"arxivId": aid, "year": f"20{aid[:2]}", "venue": "arXiv", "title": f"arXiv:{aid}"}

    m_yv = re.match(r"^(20\d{2})_([A-Za-z]+)_(.+)$", stem)
    if m_yv:
        return {
            "arxivId": "",
            "year": m_yv.group(1),
            "venue": m_yv.group(2),
            "title": m_yv.group(3).replace("_", " ").strip(),
        }

    m_vy = re.match(r"^([A-Za-z]+)-(20\d{2})-(.+?)(?:-Paper(?:-Conference)?)?$", stem, flags=re.I)
    if m_vy:
        return {
            "arxivId": "",
            "year": m_vy.group(2),
            "venue": m_vy.group(1),
            "title": m_vy.group(3).replace("-", " ").title(),
        }

    return {"arxivId": "", "year": "", "venue": "", "title": re.sub(r"[_-]+", " ", stem).strip()}


def extract_pdf_snippet(pdf_path: Path) -> tuple[str, str]:
    try:
        from pypdf import PdfReader

        reader = PdfReader(str(pdf_path))
        meta_title = str((reader.metadata or {}).get("/Title", "") or "").strip()
        page1 = (reader.pages[0].extract_text() or "").strip()
        abstract = ""
        m_abs = re.search(r"(?:Abstract|ABSTRACT)\s*(.+?)(?:1\s+Introduction|I\.\s+INTRODUCTION|$)", page1, flags=re.S)
        if m_abs:
            abstract = re.sub(r"\s+", " ", m_abs.group(1)).strip()[:1000]
        return meta_title, abstract
    except Exception:
        return "", ""


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync new PDFs from Google Drive to data/library.json")
    parser.add_argument("--folder-id", default=DEFAULT_FOLDER_ID)
    parser.add_argument("--push", action="store_true", help="Commit and push changes to GitHub origin/main")
    args = parser.parse_args()

    library = json.loads(LIBRARY_PATH.read_text(encoding="utf-8"))
    folder_id = args.folder_id or library.get("settings", {}).get("driveFolderId") or DEFAULT_FOLDER_ID

    raw_ls = subprocess.check_output(["gdrive", "readonly", "ls", folder_id, "--json"], text=True)
    drive_files = [f for f in json.loads(raw_ls) if f.get("mimeType") == "application/pdf"]

    existing_by_drive_id = {p.get("driveFileId"): p for p in library.get("papers", []) if p.get("driveFileId")}
    now_iso = dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
    added = 0

    with tempfile.TemporaryDirectory() as tmpdir:
        for f in drive_files:
            fid = f["id"]
            fname = f["name"]
            if fid in existing_by_drive_id:
                continue

            info = parse_filename_fallback(fname)
            pdf_tmp = Path(tmpdir) / f"{fid}.pdf"
            subprocess.run(["gdrive", "readonly", "download", fid, "--out", str(pdf_tmp)], check=True, stdout=subprocess.DEVNULL)
            meta_title, abstract = extract_pdf_snippet(pdf_tmp)
            if meta_title and len(meta_title) > 6:
                info["title"] = meta_title

            notes_parts = []
            if abstract:
                notes_parts.append(f"> **Abstract**: {abstract}")
            notes_parts.append("## 核心要点与个人笔记\n- **核心方法**：\n- **实验结论 / 局限**：")

            entry = {
                "id": f"paper-{fid[:10].lower()}",
                "title": info["title"],
                "authors": "",
                "venue": info["venue"],
                "year": info["year"],
                "arxivId": info["arxivId"],
                "externalPdfUrl": f"https://arxiv.org/pdf/{info['arxivId']}.pdf" if info["arxivId"] else "",
                "driveFileId": fid,
                "driveFileUrl": f"https://drive.google.com/file/d/{fid}/view",
                "driveFileName": fname,
                "tags": {
                    "topic": ["Knowledge Editing"],
                    "type": [],
                    "role": [],
                    "status": ["已读"],
                },
                "notes": "\n\n".join(notes_parts),
                "createdAt": f.get("modifiedTime") or now_iso,
                "updatedAt": now_iso,
            }
            for t in entry["tags"]["status"]:
                if t not in library["taxonomy"]["status"]["tags"]:
                    library["taxonomy"]["status"]["tags"].append(t)

            library["papers"].append(entry)
            added += 1
            print(f"[+] Imported: {entry['title']} ({fname})")

    if added > 0:
        library["updatedAt"] = now_iso
        LIBRARY_PATH.write_text(json.dumps(library, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Updated data/library.json with {added} new paper(s).")
        if args.push:
            subprocess.run(["git", "add", "data/library.json"], cwd=REPO_ROOT, check=True)
            subprocess.run(["git", "commit", "-m", f"Sync {added} new PDF(s) from Google Drive"], cwd=REPO_ROOT, check=True)
            subprocess.run(["git", "push", "origin", "main"], cwd=REPO_ROOT, check=True)
    else:
        print("No new PDFs found in Google Drive folder.")


if __name__ == "__main__":
    main()
