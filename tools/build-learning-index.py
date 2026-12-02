"""Build a compact page index and a separate local-only lecture transcript."""
import argparse
import json
from pathlib import Path
import re


def extract(slide):
    pieces = []
    has_figures = False
    pending_figures = False
    fields = slide["shapes"]
    for shape in fields:
        kind = shape["kind"]
        if kind == "image":
            has_figures = True
            pending_figures |= bool(shape.get("error")) and not any(
                candidate.get("image", "").endswith("-slide.png") for candidate in fields
            )
        if kind in {"text", "table"}:
            text = re.sub(r"[\r\v]+", "\n", shape.get("text", "")).strip()
            if text and text != str(slide["page"]):
                tag = f"[表格 {shape.get('row', '?')},{shape.get('column', '?')}] " if kind == "table" else ""
                pieces.append(tag + text)
    original_title = slide.get("title", "").strip()
    if original_title == str(slide["page"]):
        original_title = ""
    headings = [piece for piece in pieces if not piece.startswith("[") and "\n" not in piece and len(piece) < 64
                and not piece.isnumeric() and piece not in {"返回", "图示", "下一页", "续"}]
    heading = original_title or min(headings, key=len, default="")
    body = "\n\n".join(pieces)
    return {
        "page": slide["page"], "title": heading, "originalTitle": original_title,
        "figures": has_figures, "review": pending_figures or not body,
    }, body


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("index", type=Path)
    parser.add_argument("transcript", type=Path)
    args = parser.parse_args()
    chapters = json.loads((Path(__file__).parents[1] / "src/learning/content/outline.json").read_text(encoding="utf-8"))
    index, transcript = {}, {}
    for chapter in chapters:
        key = chapter["id"]
        data = json.loads((args.input / f"{key}.json").read_text(encoding="utf-8-sig"))
        entries = [extract(slide) for slide in data["slides"]]
        assert [metadata["page"] for metadata, _ in entries] == list(range(1, len(entries) + 1))
        index[key] = {"file": data["file"], "pages": [metadata for metadata, _ in entries]}
        transcript[key] = {"file": data["file"], "pages": [body for _, body in entries]}
    assert sum(len(deck["pages"]) for deck in index.values()) == 1132
    for target, document in [(args.index, index), (args.transcript, {"version": 1, "decks": transcript})]:
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_text(json.dumps(document, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
