// Fills the {{...}} places in index.html when the page is built: the scores, from the saved results, so nobody types
// one by hand, and the example buttons, so the page does not move when the script loads.
import corpus from "../public/data/corpus.json" with { type: "json" };
import check from "../public/data/check.json" with { type: "json" };
import desk from "../public/data/desk.json" with { type: "json" };
import saved from "../public/data/claude.json" with { type: "json" };
import { buildIndex, firstPublished, longDate, readSaved, score, strictest, wordSearch, type Check, type Corpus, type Saved } from "../src/engine.ts";

const ix = buildIndex(corpus as unknown as Corpus);
const now = check as Check, runs = (saved as Saved).runs;
const searched = now.questions.map(({ q }) => wordSearch(ix, q));
export const word = score(now, searched);
export const first = score(firstPublished(now), searched);
export const claude = runs.map((r) => score(now, r.check.map((a) => readSaved(ix, a))));

const said = (name: string, r: typeof word, call = r.call) => ({
  [`${name}.call`]: call,
  [`${name}.right`]: `${r.citedRight} of ${r.answerable} cited right, ${r.declinedRight} of ${r.rows.length - r.answerable} rightly declined`,
  [`${name}.wrong`]: `${r.wrong} wrong`,
  [`${name}.missed`]: `Also declined ${r.declined} that the guide does answer`,
});
const numbers: Record<string, string> = {
  ...said("word", word),
  ...said("claude", claude[0], strictest(claude.map((r) => r.call))),
  "first.right": String(first.citedRight), "first.wrong": String(first.wrong), answerable: String(word.answerable),
  chips: desk.questions.map((q, i) => `<button type="button" data-q="${i}">${q.chip}</button>`).join(""),
  corrected: [...new Set(now.questions.flatMap((x) => (x.corrected ? [longDate(x.corrected.on)] : [])))].join(" and "),
};

export const fillNumbers = (html: string) => html.replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => {
  if (!(key in numbers)) throw new Error(`index.html asks for a number that does not exist: ${key}`);
  return numbers[key];
});
