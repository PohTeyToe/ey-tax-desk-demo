// The phrasings written before the matching rule existed, and how the rule does on them.
import { readFileSync } from "node:fs";
import { buildLibrary, match } from "../src/match.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const saved = read("../public/data/claude.json").runs[0], more = read("../public/data/more.json");
export const asked: string[] = [...saved.examples, ...saved.check, ...more.answers].map((a: any) => a.q);
export const library = buildLibrary(asked);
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
