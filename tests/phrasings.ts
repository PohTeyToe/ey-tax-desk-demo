// The phrasings written before the matching rule existed, and how the rule does on them.
import { readFileSync } from "node:fs";
import { buildIndex, readSaved, wordsBehind } from "../src/engine.ts";
import { buildLibrary, closest, match } from "../src/match.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const saved = read("../public/data/claude.json").runs[0], more = read("../public/data/more.json");
const ix = buildIndex(read("../public/data/corpus.json")), review = read("../public/data/review.json");
const answers = [...saved.examples, ...saved.check, ...more.answers];
export const asked: string[] = answers.map((a: any) => a.q);
export const hidden = (i: number) => review.some((r: any) => r.q === asked[i] && r.hide);
export const library = buildLibrary(asked, answers.map((a: any) => wordsBehind(ix, readSaved(ix, a), review.find((r: any) => r.q === a.q))));
type Phrasing = { q: string; want: string[] };
export const phrasings: Record<"first" | "second" | "third", Phrasing[]> = read("phrasings.json");

/** Right: the question that was meant. Listed: no match, though a saved question fits. Refused: no match, and none fits. Wrong: another question's answer. */
export function matchCounts(set: Phrasing[]) {
  const n = { asked: set.length, right: 0, listed: 0, refused: 0, wrong: 0 }, notes: string[] = [];
  for (const { q, want } of set) {
    const i = match(library, q), got = i === null ? null : asked[i];
    const o = got === null ? (want.length ? "listed" : "refused") : want.includes(got) ? "right" : "wrong";
    n[o]++;
    if (o === "wrong" || o === "listed") notes.push(`${o}: "${q}"${got ? ` got "${got}"` : ""}`);
  }
  return { n, notes };
}

/** Two sets of 40 visitor phrasings, as a visitor would feel them: Enter, then at most one tap on a card. */
export const visitor: Record<"first" | "second", Phrasing[]> = read("visitor.json");
export function visitorCounts(set: Phrasing[]) {
  const n = { opened: 0, oneTap: 0, wrongOnly: 0, nothing: 0, openedWrong: 0, uncoveredNothing: 0, uncoveredCards: 0, uncoveredOpened: 0 }, notes: string[] = [];
  for (const { q, want } of set) {
    const i = match(library, q), cards = i === null ? closest(library, q, hidden).map((x) => asked[x]) : [];
    const o = want.length
      ? i !== null ? (want.includes(asked[i]) ? "opened" : "openedWrong") : !cards.length ? "nothing" : cards.some((c) => want.includes(c)) ? "oneTap" : "wrongOnly"
      : i !== null ? "uncoveredOpened" : cards.length ? "uncoveredCards" : "uncoveredNothing";
    n[o]++;
    notes.push(`${o}: ${q} -> ${i !== null ? asked[i] : cards.join(" | ")}`);
  }
  return { n, notes };
}
