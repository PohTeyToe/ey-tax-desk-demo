// Which saved question did the visitor type? Code compares words. No model reads what is typed.
// A match shows that question's exact wording. Anything less than a match shows a list to pick from, never an answer.
import { tokens } from "./engine.ts";

/** Different words for one thing. Longer phrases come first. "~" marks a word that only says what kind of answer is wanted. */
const SAME: [RegExp, string][] = ([
  ["first[- ]time home ?buyers?|first home buyers?", "firsthome"],
  ["home buyers'? plan|hbp", "hbp"],
  ["alternative minimum tax|minimum tax|amt", "amt"],
  ["capital cost allowance|cca", "cca"],
  ["lifetime capital gains exemption|lcge", "lifetime capital gains exemption"],
  ["employee ownership trusts?|eot", "eot"],
  ["tax[- ]free savings accounts?|tfsas?", "tfsa"],
  ["(?:tax[- ]free )?first home savings(?: accounts?)?|fhsas?", "fhsa"],
  ["registered retirement savings plans?|rrsps?", "rrsp"],
  ["canada pension plan|cpp", "cpp"],
  ["gst ?/ ?hst|gst|hst", "gst"],
  ["child[- ]?care|day ?care|babysitting|nanny", "childcare"],
  ["per[- ](?:kilometre|kilometer|km)", "perkm"],
  ["line of credit", "creditline"],
  ["self[- ]employed", "selfemployed"],
  ["part[- ]time", "parttime"], ["full[- ]time", "fulltime"],
  ["gluten[- ]free", "glutenfree"],
  ["work(?:ing)? from home|home office", "homeoffice"],
  ["below[- ]market(?: rent| rate)?s?|less than market(?: rent| rate)?s?", "belowmarket"],
  ["write[- ]offs?|written off|writing off|claim(?:s|ed|ing|able)?|tax[- ]deductible|deduct(?:s|ed|ing|ible|ions?)?|expense(?= a)", "deduct"],
  ["which parent|wife|husband|common[- ]law partner|partner(?!ship)", "spouse"],
  ["mom|mum|mother|dad|father", "parent"],
  ["kids?|sons?|daughters?|children", "child"],
  ["disabled|disability|disabilities", "disabled"],
  ["bitcoins?|crypto ?currenc(?:y|ies)|crypto", "bitcoin"],
  ["paycheques?|paychecks?|pay ?cheques?|my pay|my salary|wages", "paycheque"],
  ["cars?|vehicles?|automobiles?", "car"],
  ["laptops?|computers?", "laptop"],
  ["u\\.s\\.a?\\.?|usa|us(?= (?:home|house|condo|rent|tax|stocks?|vacation|withholding))|american", "unitedstates"],
  ["objections?|object(?:ing)?|appeal(?:ing)?|disput(?:e|ing)", "object"],
  ["(?<=when (?:is|are) (?:my )?)taxes", "return"],
  ["taxed|taxable|taxation|taxes", "tax"],
  ["(?:file|filing) (?:(?:a|my|your|our) )?(?:tax(?:es)?|return|deadline|date)(?: return)?|tax returns?|returns?", "return"],
  ["school|university|college", "school"],
  ["donat(?:e|es|ed|ing|ions?)", "donation"], ["charit(?:y|ies|able)", "charity"],
  ["withheld|withhold(?:ing)?|taken off|source deductions?", "withhold"],
  ["reduced?|reducing|lower(?:ed|ing)?|less|cut", "reduce"],
  ["online|electronic(?:ally)?", "electronic"],
  ["changing|change[sd]?", "change"],
  ["tuition (?:fees|credits?|amounts?)", "tuition"],
  ["infirm|sick|ill", "infirm"],
] as [string, string][]).map(([a, b]) => [new RegExp(`(?<![\\p{L}\\p{N}])(?:${a})(?![\\p{L}\\p{N}])`, "giu"), ` ${b} `]);

/** Words that change nothing about which question is asked. */
const FILLER = new Set(tokens("canada canadian cra tax my personal please tell know want like question help someone somebody person people " +
  "get getting use used using mean still really just per year yearly annual annually pay paying count need must amount limit maximum max worth " +
  "most deadline due date long still owe eligible qualify spend 2026 make happen buy bought am file filing federal contribution quarterly expense"));
/** Words that narrow a question. When the saved question has one, the visitor must have typed it too. */
const NARROW = new Set(tokens("budget québec quebec spouse selfemployed parttime fulltime student trust corporation foreign unitedstates disabled part"));

type Kind = "amount" | "when" | "who" | "how long" | "yes or no" | "other";
/** What kind of answer is wanted. "How much is it?" and "Who can claim it?" share every other word. */
export function kindOf(s: string): Kind {
  const q = s.toLowerCase().replace(/’/g, "'");
  if (/\bhow long|how many (days|years|months)\b/.test(q)) return "how long";
  if (/\b(who|qualif(y|ies)|am i|which (spouse|parent|partner)|eligib\w+)\b/.test(q)) return "who";
  if (/^\W*when\b|\bwhen (is|are|do|does|did|will|would|can|must|should)\b|\b(deadline|due|what (date|year)s?|which year)\b/.test(q)) return "when";
  if (/\b(how much|how far|amount|limit|max|maximum|the most|worth|rates?|brackets?|threshold)\b/.test(q)) return "amount";
  if (/^\W*(can|could|do|does|did|is|are|am|must|should|will|would|may)\b/.test(q)) return "yes or no";
  return "other";
}

export type Reading = { words: Set<string>; kind: Kind; plain: string };
export function read(s: string): Reading {
  const text = s.normalize("NFC").replace(/’/g, "'").slice(0, 4000);
  let t = ` ${text} `;
  for (const [from, to] of SAME) t = t.replace(from, to).replace(/ +/g, " ");
  const all = tokens(t.replace(/(?<=\p{L})-(?=\p{L})/gu, " ").replace(/\b(\d+)[- ](?=year)/g, "$1 "));
  return { words: new Set(all.filter((w) => !FILLER.has(w))), kind: kindOf(text), plain: text.toLowerCase().replace(/[^\p{L}\p{N}$]+/gu, " ").trim() };
}

export type Library = { asked: string[]; read: Reading[]; weight: Map<string, number>; vocabulary: string[]; quoted: Set<string>[]; rare: Map<string, number> };
/** quoted: the guide's words behind each reply. They help the list find a question. They never open an answer. */
export function buildLibrary(asked: string[], quoted: string[] = []): Library {
  const all = asked.map(read), df = new Map<string, number>();
  for (const r of all) for (const w of r.words) df.set(w, (df.get(w) ?? 0) + 1);
  const behind = asked.map((_, i) => read(quoted[i] ?? "").words), n = new Map<string, number>();
  all.forEach((r, i) => { for (const w of new Set([...r.words, ...behind[i]])) n.set(w, (n.get(w) ?? 0) + 1); });
  return { asked, read: all, quoted: behind, rare: new Map([...n].map(([w, k]) => [w, Math.log(1 + asked.length / k)])), weight: new Map([...df].map(([w, n]) => [w, Math.log(1 + asked.length / n)])), vocabulary: [...df.keys()] };
}

/** One slip in a word of six letters or more: a letter added, dropped, changed or swapped with the next. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return a === b;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x[0] === y[1] && x[1] === y[0]);
}
const known = (lib: Library, w: string) => (lib.weight.has(w) || w.length < 6 || /\d/.test(w) ? w : lib.vocabulary.find((v) => v.length >= 5 && oneSlip(w, v)) ?? w);

/** How much of the typed words the saved question holds, and the other way round, by weight. An unknown word weighs the most. */
function compare(lib: Library, typed: Set<string>, i: number, prefix: string | null) {
  const saved = lib.read[i].words, top = Math.log(1 + lib.asked.length);
  const w = (t: string) => lib.weight.get(t) ?? top;
  let typedAll = 0, savedAll = 0, typedIn = 0, savedIn = 0;
  for (const t of typed) {
    const hit = saved.has(t) || (t === prefix && t.length > 1 && [...saved].some((s) => s.startsWith(t)));
    typedAll += w(t); if (hit) typedIn += w(t);
  }
  for (const t of saved) { savedAll += w(t); if (typed.has(t)) savedIn += w(t); }
  return { typed: typedAll ? typedIn / typedAll : 0, saved: savedAll ? savedIn / savedAll : 0, shared: typedIn };
}

/** A saved question that asks the same thing, or null. Every key word typed must be in it, most of its own key words
 *  must have been typed, both must want the same kind of answer, and no second saved question may fit as well. */
export const BAR = 0.65;
export function match(lib: Library, query: string): number | null {
  if (query.length > 400) return null;   // too long to be one of these questions, and read() stops at 4,000 characters
  const q = read(query);
  const same = lib.read.findIndex((r) => r.plain === q.plain);
  if (same >= 0) return same;
  const typed = new Set([...q.words].map((w) => known(lib, w)));
  if (!typed.size || (typed.size === 1 && q.kind === "other")) return null;   // "TFSA" is a topic, not a question
  const fits = lib.read.flatMap((r, i) => {
    const c = compare(lib, typed, i, null);
    const kind = q.kind === r.kind || q.kind === "other";   // "What is it?" does not answer "What is its limit?"
    const narrower = [...r.words].some((w) => NARROW.has(w) && !typed.has(w));
    return c.typed === 1 && c.saved >= BAR && kind && !narrower ? [{ i, saved: c.saved }] : [];
  }).sort((a, b) => b.saved - a.saved);
  return fits.length && (fits.length === 1 || fits[0].saved - fits[1].saved > 0.1) ? fits[0].i : null;
}

/** Words a visitor uses for one thing and the guide for another. For the list only, where a near miss is still a help. */
const NEAR: Record<string, string> = Object.fromEntries(([["miss", "late"], ["missed", "late"], ["forgot", "late"], ["disabled", "infirm"], ["landlord", "rental"], ["condo", "home"], ["bursary", "scholarship"]])
  .map(([a, b]) => [tokens(a)[0], tokens(b)[0]]));
/** Words that say what is wanted, not what it is about. They count half, so "minimum tax rate" is about minimum tax. */
const WANTED = new Set(tokens("rate penalty report credit money back"));
/** A word that sits in one question out of ten says too little to bring a question up by itself ("deduct", "credit"). */
const TELLING = Math.log(1 + 10);

/** Saved questions to pick from, closest first. A word of the question counts in full, a word of the guide's passage
 *  behind it counts half. Only questions about as close as the closest are kept, so weak ones are left out
 *  rather than used to fill the list. While typing, the last word may be half typed. */
export function suggest(lib: Library, query: string, k = 5, typing = true): number[] {
  const q = read(query), words = [...q.words].map((w) => known(lib, w));
  const last = typing && /[\p{L}\p{N}]$/u.test(query) ? words.at(-1) ?? "" : "", top = Math.log(1 + lib.asked.length);
  const best = match(lib, query);
  const scored = lib.asked.map((_, i) => {
    const own = lib.read[i].words, behind = lib.quoted[i];
    let all = 0, got = 0, telling = false, form = false;   // a form number is enough by itself
    for (const w of new Set(words)) {
      const as = [w, ...(Object.hasOwn(NEAR, w) ? [NEAR[w]] : [])], weight = Math.max(...as.map((x) => lib.rare.get(x) ?? 0)) * (WANTED.has(w) ? 0.5 : 1) || top;
      const share = own.has(w) ? 1 : as.some((x) => own.has(x)) ? 0.9 : as.some((x) => behind.has(x)) ? 0.5
        : w === last && w.length > 1 && [...own].some((x) => x.startsWith(w)) ? 0.5 : 0;
      all += weight; got += share * weight;
      if (share && weight >= (WANTED.has(w) ? 0.5 : 1) * TELLING) telling = true;
      if (own.has(w) && /^t\d/.test(w)) form = true;
    }
    const score = telling && (form || got / all >= 0.3) ? got * (q.kind === lib.read[i].kind ? 1.15 : 1) : 0;
    return { i, score: i === best ? Infinity : score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  const bar = 0.65 * (scored.find((x) => x.score < Infinity)?.score ?? 0);
  return scored.filter((x) => x.score >= bar).slice(0, k).map((x) => x.i);
}

/** The cards laid on the desk when Enter opens nothing: at most four, or none when nothing is close.
 *  skip: replies the review kept off the desk, which would be a dead end. */
export const closest = (lib: Library, query: string, skip: (i: number) => boolean): number[] =>
  suggest(lib, query, 8, false).filter((i) => !skip(i)).slice(0, 4);
