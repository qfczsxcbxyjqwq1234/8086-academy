import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image
from rapidocr_onnxruntime import RapidOCR


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("workdir", type=Path)
    args = parser.parse_args()
    path = args.workdir / "ocr.jsonl"
    done = {}
    by_hash = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            item = json.loads(line)
            done[item["image"]] = item
            if "error" not in item:
                by_hash[item["hash"]] = item["lines"]
    recognizer = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1, print_verbose=False)
    paths = sorted((args.workdir / "pictures").glob("*.png"))
    with path.open("a", encoding="utf-8", buffering=1) as output:
        for index, image in enumerate(paths):
            if image.name in done and "error" not in done[image.name]:
                continue
            key = hashlib.sha256(image.read_bytes()).hexdigest()
            item = {"image": image.name, "hash": key}
            try:
                if key not in by_hash:
                    bitmap = Image.open(image).convert("RGB")
                    bitmap.thumbnail((1600, 1600))
                    rows, _ = recognizer(bitmap)
                    by_hash[key] = [
                        {"text": text, "confidence": round(float(confidence), 3)}
                        for _, text, confidence in (rows or [])
                    ]
                item["lines"] = by_hash[key]
            except Exception as error:
                item["error"] = str(error)
            print(json.dumps(item, ensure_ascii=False), file=output)
            if index % 20 == 0:
                print(f"{index+1}/{len(paths)} images", flush=True)


if __name__ == "__main__":
    main()
