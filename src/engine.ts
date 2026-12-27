// The desk's logic. Everything here runs in the browser. Nothing here calls a model.
// 1. Word search (BM25) over the guide passages this desk reads. It is the baseline.
// 2. Saved Claude runs over the same search's top passages: check that each quote is really there.
// 3. Budget check: does a Budget 2026 item on pages 8-12 use the cited passage's words?
// 4. The error check: one set of questions, one rule, both systems.
// Matching a visitor's words to a saved question is in match.ts.

export type Passage = {
  id: string; page: number; kind: string; text: string; chapter: string; section: string; sentences: string[];
};
export type Corpus = {
  source: { title: string; publisher: string; url: string; pages_total: number; up_to_date: string;
    chapter_pages: [number, number]; chapter_pages_citing_budget_2026: number[]; chapter_pages_linking_to_budget_news: number[] };
  pages: number[]; passages: Passage[];
};
export type Pin = { passage: string; page: number; sentences: number[]; quote: string };
export type Item = {
  id: string; title: string; icon: string; from: number | null; fromLabel: string;
  pointsTo: string | null; covered?: boolean; gist?: string; feature: Pin[]; chapter: Pin[]; today?: Pin; terms: string[];
  proposals?: (Pin & { term: string })[];
};
export type Question = {
  id: string; chip: string; item: string | null; q: string;
  answer: { before: string; after: string } | null;
};
export type Desk = { items: Item[]; questions: Question[] };

export const BAR = 0.4;

const STOP = new Set(("a an and are as at be but by can do does for from has have how i if in is it its " +
  "my of on or so that the their them then there this to was what when where which who will with you your " +
  "i'll i'm me we our not no any about also would could should may much many get got").split(" "));

// Words that mean the same thing in tax questions, one irregular form and one US spelling.
const SAME: Record<string, string> = { cost: "expense", owing: "owe", payable: "owe", paid: "pay", installment: "instalment" };

/** Words to search on. "Have to", "must" and "required to" all become the word "must". */
export function tokens(s: string): string[] {
  return s.toLowerCase().normalize("NFC").replace(/’/g, "'").replace(/'s\b/g, "")
    .replace(/\b(have|has|had|need|needs|required|obliged) to\b/g, " must ")
    .split(/[^\p{L}\p{N}$'.,-]+/u).map((t) => t.replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((t) => t && !STOP.has(t)).map(stem);
}

/** Added to a "how much" question and to every sentence that states an amount, so the two find each other. */
export const HOW_MUCH = "$?";
const AMOUNT = /[$%]/;
export const sentenceTokens = (s: string) => (AMOUNT.test(s) ? [...tokens(s), HOW_MUCH] : tokens(s));

export const isAmount = (t: string) => /^[\d.]+$/.test(t);

function stem(t: string): string {
  if (/^\$?[\d,.]+$/.test(t)) return t.replace(/[$,]/g, "");
  if (t.length > 4 && t.endsWith("ies")) t = t.slice(0, -3) + "y";
  else if (t.length > 4 && /(ss|sh|ch|x)es$/.test(t)) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) t = t.slice(0, -1);
  if (Object.hasOwn(SAME, t)) t = SAME[t];   // not SAME[t] alone: "constructor" is on every object
  // deduct, deducted, deductible and deduction meet; so do move, moved and moving.
  const cut = t.replace(/(ible|able|ion|ing|ed)$/, "");
  if (cut.length >= 3 && /[aeiouy]/.test(cut)) t = cut;
  return t.length > 3 && t.endsWith("e") ? t.slice(0, -1) : t;
}

/** "For more information on instalments, see Chapter 17" sends the reader elsewhere. It answers nothing. */
export const isPointer = (s: string) =>
  /\b(find|found) (more|further) information\b/i.test(s) ||
  (/^(for|see|refer)\b/i.test(s) && /\b(see|refer to|contact|consult with)\b/i.test(s) && !/[$%]/.test(s));
/** A clause worth quoting: not a pointer, not a list label such as "Tax returns", not a bare "including:". */
const citable = (s: string) => !isPointer(s) && s.split(" ").length >= 6 && (!s.endsWith(":") || AMOUNT.test(s));

type Doc = { p: Passage; tf: Map<string, number>; own: Set<string>; len: number };
export type Index = { corpus: Corpus; docs: Doc[]; df: Map<string, number>; avg: number; byId: Map<string, Passage> };

export function buildIndex(corpus: Corpus): Index {
  const docs: Doc[] = [];
  for (const p of corpus.passages) {
    const said = p.sentences.filter(citable);
    if (!said.length) continue;
    const words = said.flatMap(sentenceTokens);
    const tf = new Map<string, number>();
    for (const t of words) tf.set(t, (tf.get(t) ?? 0) + 1);
    // A section title helps ranking at half weight. It never counts toward the match.
    for (const t of new Set(tokens(p.section))) tf.set(t, (tf.get(t) ?? 0) + 0.5);
    docs.push({ p, tf, own: new Set(words), len: words.length });
  }
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const avg = docs.reduce((s, d) => s + d.len, 0) / docs.length;
  return { corpus, docs, df, avg, byId: new Map(corpus.passages.map((p) => [p.id, p])) };
}

export function idf(ix: Index, t: string): number {
  const n = ix.docs.length, df = ix.df.get(t) ?? 0;
  return Math.log(1 + (n - df + 0.5) / (df + 0.5));
}

/** Question words and their weight. What is asked counts in full, the background sentence before it counts half.
 *  A word none of these pages use counts double: it is usually the very thing being asked about ("gym").
 *  The visitor's own amounts ("about $5,000") help ranking but are not something the guide has to contain. */
function weights(ix: Index, query: string): { t: string; w: number; counts: boolean }[] {
  const parts = query.match(/[^.?!]+(?:[.?!](?=\S)[^.?!]+)*[.?!]*/g) ?? [];
  const asks = parts.some((s) => s.includes("?"));
  const share = new Map<string, number>();
  for (const s of parts) for (const t of tokens(s)) share.set(t, Math.max(share.get(t) ?? 0, asks && !s.includes("?") ? 0.5 : 1));
  if (/\bhow much\b/i.test(query)) share.set(HOW_MUCH, 1);
  return [...share].map(([t, k]) => ({ t, w: k * idf(ix, t) * (ix.df.has(t) ? 1 : 2), counts: !isAmount(t) && t !== HOW_MUCH }));
}

/** Québec has its own rules: a passage written only for its residents needs a question that says so. */
const QUEBEC = /qu[eé]bec/i;
const quebecOnly = (s: string) => /^(if you're a resident of|for|in) qu[eé]bec\b/i.test(s.replace(/’/g, "'"));

export type Hit = { p: Passage; score: number; strength: number };

/** BM25 ranking, scaled so a passage that covers more of the question beats one that repeats a single word.
 *  strength = share of the question's weight found in the passage's own words (0-1). */
export function search(ix: Index, query: string, k = 3): Hit[] {
  const q = weights(ix, query);
  const total = q.reduce((s, x) => s + (x.counts ? x.w : 0), 0);
  const k1 = 1.2, b = 0.75;
  const hits = ix.docs.filter((d) => QUEBEC.test(query) || !quebecOnly(d.p.text)).map((d) => {
    let score = 0, got = 0;
    for (const { t, w, counts } of q) {
      const f = d.tf.get(t);
      if (!f) continue;
      score += w * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / ix.avg));
      if (counts && d.own.has(t)) got += w;
    }
    const strength = total ? got / total : 0;
    return { p: d.p, score: score * strength, strength };
  });
  return hits.filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id)).slice(0, k);
}

/** Index of the citable sentence in a passage that shares the most question weight. */
export function bestSentence(ix: Index, p: Passage, query: string): number {
  const q = weights(ix, query);
  let best = 0, bestW = -1;
  p.sentences.forEach((s, i) => {
    if (!citable(s)) return;
    const has = new Set(sentenceTokens(s));
    const w = q.reduce((a, x) => a + (has.has(x.t) ? x.w : 0), 0);
    if (w > bestW) { best = i; bestW = w; }
  });
  return best;
}

export const isFeature = (p: Passage) => p.page >= 8 && p.page <= 12;

const uses = (text: string, term: string) =>
  new RegExp(`[^a-z0-9]${term.replace(/[$.]/g, "\\$&")}[^a-z0-9]`).test(` ${text.toLowerCase().replace(/’/g, "'")} `);

export type Match = { item: Item; term: string };

/** Budget 2026 items whose words appear in this passage (or its section title). */
export function budgetCheck(desk: Desk, p: Passage): Match[] {
  return desk.items.flatMap((item) => {
    const term = item.terms.find((t) => uses(`${p.section} ${p.text}`, t));
    return term ? [{ item, term }] : [];
  });
}

/** The budget's own proposal sentence for an item. Never the sentence that restates today's rule. */
export function proposalFor(item: Item, text: string): Pin {
  return item.proposals?.find((p) => uses(text, p.term)) ?? item.feature[0];
}

/** The passages the desk considers, best first. Chapters state the rule in force, so a chapter passage
 *  that matches about as well as a budget page goes first, unless the question asks about the budget. */
export function shortlist(ix: Index, query: string, k = 3): Hit[] {
  const hits = search(ix, query, 8);
  const top = hits[0];
  if (top && isFeature(top.p) && !/budget|propos/i.test(query)) {
    const ch = hits.find((h) => !isFeature(h.p) && h.strength >= Math.max(BAR, 0.75 * top.strength));
    if (ch) return [ch, ...hits.filter((h) => h !== ch)].slice(0, k);
  }
  return hits.slice(0, k);
}

export type Verdict =
  | { kind: "cite"; hit: Hit; sentence: number }
  | { kind: "decline"; closest: Hit | null; broad?: boolean };

/** One word ("tax", "When do I file?") matches dozens of passages equally well, so there is nothing to pick on. */
export const tooBroad = (query: string) => new Set(tokens(query).filter((t) => t !== "must" && !isAmount(t))).size < 2;

/** Cite the first passage on the shortlist, only when enough of the question's weight is in it. */
export function decide(ix: Index, query: string): Verdict {
  const hit = shortlist(ix, query)[0] ?? null;
  if (hit && tooBroad(query)) return { kind: "decline", closest: hit, broad: true };
  if (!hit || hit.strength < BAR) return { kind: "decline", closest: hit };
  return { kind: "cite", hit, sentence: bestSentence(ix, hit.p, query) };
}

/** Budget items for a cited sentence. When its passage touches several, lead with one the question names,
 *  then the one the sentence names first ("moving expenses ... against taxable scholarships" is about moving). */
export function budgetFor(desk: Desk, query: string, p: Passage, cited: string): Match[] {
  const low = cited.toLowerCase();
  const near = (m: Match) => (m.item.terms.some((t) => uses(query, t)) ? -1
    : Math.min(...m.item.terms.map((t) => (uses(cited, t) ? low.indexOf(t) : Infinity))));
  return budgetCheck(desk, p).map((m) => ({ m, at: near(m) })).sort((a, b) => (a.at === b.at ? 0 : a.at - b.at)).map((x) => x.m);
}

/** Which rule holds for a tax year: the chapter's, or the budget proposal's. */
export function ruleFor(item: Item, year: number): "chapter" | "budget" | "unknown" {
  if (item.from === null) return "unknown";
  return year >= item.from ? "budget" : "chapter";
}

// ---------- the error check ----------
export type Check = {
  rule: { scale: string; stop: string; iterate: string };
  questions: { q: string; right: Expected[]; corrected?: { on: string; was: Expected[] } }[];
};
export type Expected = { page: number; has: string };
export type Outcome = "right" | "declined" | "wrong";
export type Call = "scale" | "iterate" | "stop";

/** What a system did with a question: cite sentences of a passage, decline, or (Claude only) give words
 *  that are not in the passage it named. Code never shows such a quote, and the check counts it as wrong. */
export type Reply =
  | { kind: "cite"; p: Passage; sentences: number[]; quote: string }
  | { kind: "decline"; why: string }
  | { kind: "rejected"; raw: string };

/** Right: the cited sentence is on an expected page and holds the expected words, or a question these pages
 *  do not answer was declined. Declined: an answerable question was declined. Wrong: anything else. */
export function judge(right: Expected[], r: Reply): Outcome {
  if (r.kind === "rejected") return "wrong";
  if (r.kind === "decline") return right.length ? "declined" : "right";
  const text = r.sentences.map((i) => r.p.sentences[i]).join(" ");
  return right.some((x) => x.page === r.p.page && text.includes(x.has)) ? "right" : "wrong";
}

/** The counts and the call for one run of one system over the fixed questions. */
export function score(check: Check, replies: Reply[]) {
  const rows = check.questions.map(({ q, right }, i) => ({ q, right, reply: replies[i], outcome: judge(right, replies[i]) }));
  const n = (o: Outcome, answerable?: boolean) =>
    rows.filter((r) => r.outcome === o && (answerable === undefined || (r.right.length > 0) === answerable)).length;
  const answerable = rows.filter((r) => r.right.length).length;
  const citedRight = n("right", true), wrong = n("wrong");
  const call: Call = wrong / rows.length > 0.2 ? "stop" : wrong === 0 && citedRight / answerable >= 0.8 ? "scale" : "iterate";
  return { rows, answerable, citedRight, declinedRight: n("right", false), declined: n("declined"), wrong, call };
}

/** The check as it was first published, before any expected answer was corrected. */
export const firstPublished = (check: Check): Check =>
  ({ ...check, questions: check.questions.map((x) => ({ ...x, right: x.corrected?.was ?? x.right })) });

/** The baseline: the word search exactly as it ran before Claude was tried. */
export const wordSearch = (ix: Index, q: string): Reply => {
  const v = decide(ix, q);
  return v.kind === "decline" ? { kind: "decline", why: "Too few words in common." }
    : { kind: "cite", p: v.hit.p, sentences: [v.sentence], quote: v.hit.p.sentences[v.sentence] };
};

// ---------- the second system: Claude over the same search's passages, saved runs only ----------
/** The most passages Claude is given. Set before Claude's first run, to the 8 the search already ranks. */
export const SHOWN = 8;
export type SavedAnswer = { q: string; shown: string[]; raw: string };
export type Saved = {
  model: string; effort: string; cli: string; date: string; prompt: string;
  runs: { started: string; check: SavedAnswer[]; examples: SavedAnswer[] }[];
};

/** The extra questions, asked once each. They are not part of the check. */
export type More = Omit<Saved, "runs"> & { started: string; calls: number; answers: SavedAnswer[] };

/** What the review found on reading a saved reply against the guide (pipeline/review.json, pinned by resolve.py).
 *  hide: the quote is real but does not answer. missed: Claude declined, yet these pages answer it here.
 *  changes and note: the budget item that would change the quoted rule. proposal: the quote is itself a proposal.
 *  effect: what that item would do to the marked words, and no more. see and seen: declined rightly, but the budget pages
 *  propose something on it. year: the one tax year the quote is about.
 *  later: what to say about the amount for years after 2026. */
export type Review = {
  q: string; hide?: string; missed?: Pin; hint?: string; changes?: string; note?: Pin; later?: string;
  proposal?: { from: number | null; label: string };
  effect?: string; see?: string; seen?: Pin; year?: number;
};

/** The user message for one question. The rules are in pipeline/prompt.md. */
export const message = (q: string, shown: Passage[]) =>
  `Question: ${q}\n\n` + shown.map((p) => `[${p.id}] page ${p.page}${p.section ? `, ${p.section}` : ""}\n${p.text}`).join("\n\n");

const plain = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/** Check a saved answer: the passage must be one Claude was shown, and the quote must be in it word for word.
 *  Only curly quotes and spacing are evened out. */
export function readSaved(ix: Index, a: SavedAnswer): Reply {
  const bad: Reply = { kind: "rejected", raw: a.raw };
  let r: any;
  try { r = JSON.parse(a.raw.replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { return bad; }
  if (typeof r?.decline === "string") return { kind: "decline", why: r.decline };
  const p = a.shown.includes(r?.passage) ? ix.byId.get(r.passage) : undefined;
  const quote = typeof r?.quote === "string" ? plain(r.quote) : "";
  if (!p || !quote) return bad;
  const at = plain(p.sentences.join(" ")).indexOf(quote);
  if (at < 0) return bad;
  const sentences: number[] = [];
  let pos = 0;
  p.sentences.forEach((s, i) => {
    const end = pos + plain(s).length;
    if (pos < at + quote.length && end > at) sentences.push(i);
    pos = end + 1;
  });
  return { kind: "cite", p, sentences, quote: r.quote.trim() };
}
/** The budget change next to a quote. By code for the examples, as when they were first published; for the rest, from the review. */
export function noteFor(desk: Desk, q: string, reply: Reply, r: Review | undefined, isExample: boolean): { item: Item; pin: Pin } | null {
  if (reply.kind !== "cite") return null;
  if (!isExample) return r?.changes && r.note ? { item: desk.items.find((i) => i.id === r.changes)!, pin: r.note } : null;
  const cited = reply.sentences.map((i) => reply.p.sentences[i]).join(" "), found = budgetFor(desk, q, reply.p, cited)[0];
  return found ? { item: found.item, pin: proposalFor(found.item, `${q} ${cited} ${reply.p.section}`) } : null;
}
/** The tax years the desk can pick from. */
export const YEARS = [2026, 2027, 2028];
/** The years a saved reply may be opened for when the visitor names one. The guide states its rules for 2026. Later
 *  years are safe only where the desk shows what the budget would change, or where the quote itself is about that year. */
export function yearsOf(desk: Desk, q: string, reply: Reply, r: Review | undefined, isExample: boolean): number[] {
  if (noteFor(desk, q, reply, r, isExample)) return YEARS;
  if (r?.proposal) return YEARS.filter((y) => r.proposal!.from !== null && y >= r.proposal!.from!);
  return [r?.year ?? 2026];
}
/** The guide's words behind a saved reply: the passage it quotes, or the one the review found for a miss, with its heading. */
export function wordsBehind(ix: Index, reply: Reply, r?: Review): string {
  const p = r?.missed ? ix.byId.get(r.missed.passage)! : reply.kind === "cite" ? reply.p : null;
  return p ? `${p.section} ${p.text}` : "";
}
export const longDate = (iso: string) => new Date(`${iso}T12:00`).toLocaleDateString("en-US", { dateStyle: "long" });

/** Several runs, one call: the most cautious of them. */
export const strictest = (calls: Call[]): Call => (["stop", "iterate", "scale"] as const).find((c) => calls.includes(c))!;
