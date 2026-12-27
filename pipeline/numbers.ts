// Fills the {{...}} places in index.html when the page is built: the scores, from the saved results, so nobody types
// one by hand, and the example buttons, so the page does not move when the script loads.
import corpus from "../public/data/corpus.json" with { type: "json" };
import check from "../public/data/check.json" with { type: "json" };
import desk from "../public/data/desk.json" with { type: "json" };
import more from "../public/data/more.json" with { type: "json" };
import review from "../public/data/review.json" with { type: "json" };
import saved from "../public/data/claude.json" with { type: "json" };
import { buildIndex, firstPublished, longDate, readSaved, score, strictest, wordSearch, type Check, type Corpus, type More, type Review, type Saved } from "../src/engine.ts";

const ix = buildIndex(corpus as unknown as Corpus);
const now = check as Check, runs = (saved as Saved).runs;
const searched = now.questions.map(({ q }) => wordSearch(ix, q));
export const word = score(now, searched);
export const first = score(firstPublished(now), searched);
export const claude = runs.map((r) => score(now, r.check.map((a) => readSaved(ix, a))));

/** The extra questions: how Claude replied, and what the review found on reading each reply. They never touch the scores. */
export const extra = (() => {
  const { answers } = more as More, notes = review as Review[];
  const kinds = answers.map((a) => readSaved(ix, a).kind), of = (k: string) => kinds.filter((x) => x === k).length;
  const noted = (k: "hide" | "missed") => answers.filter((a) => notes.some((r) => r.q === a.q && r[k])).length;
  return { asked: answers.length, quoted: of("cite"), declined: of("decline"), rejected: of("rejected"), hidden: noted("hide"), missed: noted("missed") };
})();
const example = desk.questions.length, all = now.questions.length + example + extra.asked;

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
  ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`more.${k}`, String(v)])),
  "more.date": longDate((more as More).date), "runs.date": longDate((saved as Saved).date),
  examples: String(example), all: String(all),
  corrected: [...new Set(now.questions.flatMap((x) => (x.corrected ? [longDate(x.corrected.on)] : [])))].join(" and "),
};

export const fillNumbers = (html: string) => html.replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => {
  if (!(key in numbers)) throw new Error(`index.html asks for a number that does not exist: ${key}`);
  return numbers[key];
});
