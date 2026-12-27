"""Pin every quote in pipeline/desk.json and pipeline/review.json to a passage and sentence of the guide.

Exits 1 if any quote is not found word for word in corpus.json, so the page
can never show a citation the guide does not contain.
Usage: python pipeline/resolve.py
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def norm(s):
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("“", '"').replace("”", '"')).strip()


def main():
    corpus = json.loads((ROOT / "public/data/corpus.json").read_text(encoding="utf-8"))
    desk = json.loads((ROOT / "pipeline/desk.json").read_text(encoding="utf-8"))
    bad = []

    order = [p["id"] for p in corpus["passages"]]

    def pin(quote, after=None):
        nq = norm(quote)
        for p in corpus["passages"][order.index(after) if after else 0:]:
            nt = norm(p["text"])
            at = nt.find(nq)
            if at < 0:
                continue
            sents, pos = [], 0
            for i, s in enumerate(p["sentences"]):
                ns = norm(s)
                start = nt.find(ns, pos)
                end = start + len(ns)
                pos = max(pos, end)
                if start < at + len(nq) and end > at:
                    sents.append(i)
            return {"passage": p["id"], "page": p["page"], "sentences": sents, "quote": quote}
        bad.append(quote)
        return None

    for item in desk["items"]:
        # The start date is a stock sentence that repeats on several pages, so pin the first one after its own proposal.
        first = pin(item["feature"][0])
        item["feature"] = [first] + [pin(q, first and first["passage"]) for q in item["feature"][1:]]
        item["chapter"] = [pin(q) for q in item["chapter"]]
        if "today" in item:
            item["today"] = pin(item["today"])
        if "proposals" in item:
            item["proposals"] = [{"term": p["term"], **(pin(p["quote"]) or {})} for p in item["proposals"]]
    # What the review found on reading Claude's saved replies against the guide. A question with no entry was
    # quoted or declined correctly, and no Budget 2026 item changes the rule it quotes.
    review = json.loads((ROOT / "pipeline/review.json").read_text(encoding="utf-8"))
    items = {i["id"]: i for i in desk["items"]}
    for r in review:
        if "missed" in r:
            r["missed"] = pin(r["missed"])
        if "seen" in r:
            r["seen"] = pin(r["seen"])
        if "changes" in r:
            r["note"] = pin(r.pop("quote")) if "quote" in r else items[r["changes"]]["feature"][0]
    if bad:
        print("NOT FOUND in the guide text:")
        for b in bad:
            print("  -", b)
        sys.exit(1)
    check = json.loads((ROOT / "pipeline/check.json").read_text(encoding="utf-8"))
    for q in check["questions"]:
        for r in q["right"]:
            if not any(p["page"] == r["page"] and any(r["has"] in s for s in p["sentences"]) for p in corpus["passages"]):
                sys.exit(f"Error check expects words page {r['page']} does not have: {r['has']}")
    (ROOT / "public/data/check.json").write_text(json.dumps(check, ensure_ascii=False, indent=1), encoding="utf-8")
    (ROOT / "public/data/desk.json").write_text(json.dumps(desk, ensure_ascii=False, indent=1), encoding="utf-8")
    (ROOT / "public/data/review.json").write_text(json.dumps(review, ensure_ascii=False, indent=1), encoding="utf-8")
    n = sum(len(i["feature"]) + len(i["chapter"]) + len(i.get("proposals", [])) + ("today" in i) for i in desk["items"])
    print(f"{n} quotes pinned to the guide, {len(desk['questions'])} questions")


if __name__ == "__main__":
    main()
