"""Cut out the quoted passages from EY's public guide, one small picture each.

Usage: python pipeline/clips.py <path-to-guide.pdf>   (after resolve.py)

Reads the passages pinned in public/data/desk.json and review.json, and those Claude quoted in the saved
replies the page shows. Writes public/clips/<id>.webp plus public/data/clips.json (size in points and
highlight boxes per sentence).
Only quoted passages are cut out. No full page is written.
"""
import json
import sys

import fitz  # PyMuPDF
from PIL import Image

from extract import ROOT, open_guide, read_pages

SCALE, PAD_X, PAD_Y = 2, 7, 1  # tight above and below, so neighbouring lines stay out


def main(pdf_path):
    doc = open_guide(pdf_path)
    desk = json.loads((ROOT / "public/data/desk.json").read_text(encoding="utf-8"))
    pins = [p for i in desk["items"] for p in
            i["feature"] + i["chapter"] + i.get("proposals", []) + ([i["today"]] if "today" in i else [])]
    data = {f: json.loads((ROOT / f"public/data/{f}.json").read_text(encoding="utf-8")) for f in ("review", "claude", "more")}
    pins += [r[k] for r in data["review"] for k in ("missed", "note") if k in r]
    hidden = {r["q"] for r in data["review"] if "hide" in r}
    first = data["claude"]["runs"][0]
    said = [json.loads(a["raw"]) for a in first["check"] + first["examples"] + data["more"]["answers"] if a["q"] not in hidden]
    wanted = {p["passage"] for p in pins} | {r["passage"] for r in said if "passage" in r}
    out = ROOT / "public/clips"
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.webp"):
        old.unlink()
    clips = {}
    for p in read_pages(doc):
        if p["id"] not in wanted:
            continue
        page = doc[p["page"] - 1]
        x0, y0, x1, y1 = p["box"]
        box = fitz.Rect(x0 - PAD_X, y0 - PAD_Y, x1 + PAD_X, y1 + PAD_Y) & page.rect
        pix = page.get_pixmap(matrix=fitz.Matrix(SCALE, SCALE), clip=box)
        Image.frombytes("RGB", (pix.width, pix.height), pix.samples).save(out / f"{p['id']}.webp", "WEBP", quality=80)
        clips[p["id"]] = {"w": round(box.width, 1), "h": round(box.height, 1),
                          "marks": [[[round(r[0] - box.x0, 1), round(r[1] - box.y0, 1),
                                      round(r[2] - r[0], 1), round(r[3] - r[1], 1)] for r in s["rects"]]
                                    for s in p["sentences"]]}
    assert set(clips) == wanted, wanted - set(clips)
    (ROOT / "public/data/clips.json").write_text(json.dumps(clips), encoding="utf-8")
    print(f"{len(clips)} passage cut-outs")


if __name__ == "__main__":
    main(sys.argv[1])
