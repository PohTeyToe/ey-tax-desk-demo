// The 48 typed questions, and how the typed box does on them. Both test files use the same count.
import { readFileSync } from "node:fs";
import { buildIndex, judge, typed, type Check } from "../src/engine.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
export const fresh: Check["questions"] = read("typed.json");

export function typedCounts() {
  const ix = buildIndex(read("../public/data/corpus.json"));
  const n = { asked: fresh.length, shown: 0, wrong: 0, missed: 0 };
  for (const { q, right } of fresh) {
    const t = typed(ix, q), h = t.near[0];
    const o = judge(right, t.match ? { kind: "cite", p: h.p, sentences: [h.sentence], quote: "" } : { kind: "decline", why: "" });
    if (t.match) n.shown++;
    if (o === "wrong") n.wrong++;
    if (o === "declined") n.missed++;
  }
  return n;
}
