// The word search on typed questions. The page had a box for it until December 26, 2026. The box is gone, the
// measured result is in the README, and this keeps that result checked.
import { readFileSync } from "node:fs";
import { bestSentence, buildIndex, HOW_MUCH, judge, sentenceTokens, shortlist, tokens, tooBroad, type Check, type Index, type Passage } from "../src/engine.ts";

export type Typed = { found: string[]; missing: string[]; near: { p: Passage; sentence: number }[]; match: boolean; broad: boolean };

/** Word search on a typed question. It knows words, not meaning, so it never claims an answer. It shows a sentence
 *  as a word match only when that one sentence holds every word that matters in the question, years and amounts
 *  included, and an amount if the question asks "how much". Otherwise it declines and lists the nearest passages. */
export function typed(ix: Index, query: string): Typed {
  const near = shortlist(ix, query).map((h) => ({ p: h.p, sentence: bestSentence(ix, h.p, query) }));
  const has = new Set(near.length ? sentenceTokens(near[0].p.sentences[near[0].sentence]) : []);
  const found: string[] = [], missing: string[] = [];
  for (const word of new Set(query.match(/[\p{L}\p{N}$][\p{L}\p{N}$'’.,-]*/gu) ?? [])) {
    const ts = tokens(word);
    if (ts.length) (ts.every((t) => has.has(t)) ? found : missing).push(word.replace(/[.,'’-]+$/, ""));
  }
  if (/\bhow much\b/i.test(query) && !has.has(HOW_MUCH)) missing.push("an amount");
  const broad = tooBroad(query);
  return { found, missing, near, match: !!near.length && !missing.length && !broad, broad };
}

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
