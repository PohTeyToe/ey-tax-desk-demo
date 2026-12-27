// Which saved question did the visitor type? Code compares words. No model reads what is typed.
// A match shows that question's exact wording. Anything less than a match shows a list to pick from, never an answer.
import { tokens } from "./engine.ts";

/** Different words for one thing. Longer phrases come first. "~" marks a word that only says what kind of answer is wanted. */
const SAME: [RegExp, string][] = ([
  ["first[- ]time (?:home ?)?buyers?|first home buyers?", "firsthome"],
  ["home buyers'? plan|hbp", "hbp"],
  ["alternative minimum tax|minimum tax|amt", "amt"],
  ["capital cost allowance|cca", "cca"],
  ["lifetime capital gains exemption|lcge", "lifetime capital gains exemption"],
  ["employee ownership trusts?|eot", "eot"],
  ["tax[- ]free savings accounts?|tfsas?", "tfsa"],
  ["(?:tax[- ]free )?first home savings(?: accounts?)?|fhsas?", "fhsa"],
  ["(?:my|our|a|the) first (?:house|home|condo|place)", "firsthome"],
  ["qu[eé]bec(?:ers?)?", "québec"],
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
  ["(?<=when (?:is|are) (?:my )?)taxes|tax(?:es)?(?= (?:deadline|due\\b))|(?<=(?:deadline|due date) for (?:my )?)taxes", "return"],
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

/** Words that cannot bring a question up by themselves. Those in SHARED still have to be in the question that opens. */
const FILLER = new Set(tokens("canada canadian cra tax my personal please tell know want like question help someone somebody person people " +
  "get getting use used using mean still really just per year yearly annual annually pay paying count need must amount limit maximum max worth " +
  "most deadline due date long still owe eligible qualify spend make happen buy bought am file filing federal contribution quarterly expense"));
/** Dropping one of these changes what was asked: the federal credit is not the combined one, and an amount to spend is
 *  not an amount to claim. If the visitor typed it, the saved question must have it before it may open. */
const SHARED = new Set(tokens("federal contribution quarterly expense spend owe"));
/** Words that narrow a question. When the saved question has one, the visitor must have typed it too. */
const NARROW = new Set(tokens("budget québec quebec spouse selfemployed parttime fulltime student trust corporation foreign unitedstates disabled part spend ontario florida"));

type Kind = "amount" | "when" | "who" | "how long" | "yes or no" | "other";
/** What kind of answer is wanted. "How much is it?" and "Who can claim it?" share every other word. */
export function kindOf(s: string): Kind {
  const q = s.toLowerCase().replace(/’/g, "'");
  if (/\bhow long|how many (days|years|months)\b/.test(q)) return "how long";
  if (/\b(who|qualif(y|ies)|am i|which (spouse|parent|partner)|eligib\w+)\b/.test(q)) return "who";
  if (/^\W*when\b|\bwhen (is|are|do|does|did|will|would|can|must|should)\b|\b(deadline|due|what (date|day|year)s?|which year)\b/.test(q)) return "when";
  if (/\b(how much|how far|amount|limit|max|maximum|the most|worth|rates?|brackets?|threshold)\b/.test(q)) return "amount";
  if (/^\W*(can|could|do|does|did|is|are|am|must|should|will|would|may)\b/.test(q)) return "yes or no";
  return "other";
}

/** Tax years named in a question, and the question without them. "Budget 2026" and "2026-27" are names, not tax years. */
export function yearsNamed(s: string): { years: number[]; rest: string } {
  const years = new Set<number>();
  const rest = s.replace(/\bbudget (?:of )?2026\b/gi, "budget").replace(/\b2026 (?=(?:federal )?budget\b)/gi, "").replace(/\b2026[-–\/](?:20)?27\b/g, " ")
    .replace(/(?<![\d$,.])((?:19|20)\d\d)(?!\d|,\d)/g, (_, y) => { years.add(Number(y)); return " "; });
  return { years: [...years], rest };
}

export type Reading = { words: Set<string>; every: Set<string>; years: number[]; kind: Kind; plain: string };
export function read(s: string): Reading {
  const text = s.normalize("NFC").replace(/’/g, "'").slice(0, 4000), { years, rest } = yearsNamed(text);
  let t = ` ${rest.replace(/\s+/g, " ")} `;
  for (const [from, to] of SAME) t = t.replace(from, to).replace(/ +/g, " ");
  const all = tokens(t.replace(/(?<=\p{L})-(?=\p{L})/gu, " ").replace(/\b(\d+)[- ](?=year)/g, "$1 "));
  return { words: new Set(all.filter((w) => !FILLER.has(w))), every: new Set(all), years, kind: kindOf(rest), plain: text.toLowerCase().replace(/[^\p{L}\p{N}$]+/gu, " ").trim() };
}

export type Library = { asked: string[]; read: Reading[]; weight: Map<string, number>; vocabulary: string[]; quoted: Set<string>[]; rare: Map<string, number>; years: number[][]; count: Map<string, number> };
/** quoted: the guide's words behind each reply. They help the list find a question. They never open an answer.
 *  years: the tax years each reply may be opened for when the visitor names one. */
export function buildLibrary(asked: string[], quoted: string[] = [], years: number[][] = []): Library {
  const all = asked.map(read), df = new Map<string, number>();
  for (const r of all) for (const w of r.words) df.set(w, (df.get(w) ?? 0) + 1);
  const behind = asked.map((_, i) => read(quoted[i] ?? "").words), n = new Map<string, number>();
  all.forEach((r, i) => { for (const w of new Set([...r.words, ...behind[i]])) n.set(w, (n.get(w) ?? 0) + 1); });
  return { asked, read: all, count: df, quoted: behind, years: asked.map((_, i) => years[i] ?? []), rare: new Map([...n].map(([w, k]) => [w, Math.log(1 + asked.length / k)])), weight: new Map([...df].map(([w, n]) => [w, Math.log(1 + asked.length / n)])), vocabulary: [...df.keys()] };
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
const known = (lib: Library, w: string) => (lib.weight.has(w) || NEAR.has(w) || w.length < 6 || /\d/.test(w) ? w : lib.vocabulary.find((v) => v.length >= 5 && oneSlip(w, v)) ?? w);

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
 *  must have been typed, both must want the same kind of answer, it must cover the tax year typed, and no second saved question may fit as well. */
export const BAR = 0.65;
export function match(lib: Library, query: string): number | null {
  if (query.length > 400) return null;   // too long to be one of these questions, and read() stops at 4,000 characters
  const q = read(query);
  const same = lib.read.findIndex((r) => r.plain === q.plain);
  if (same >= 0) return same;
  if (q.years.length > 1) return null;
  const typed = new Set([...q.words].map((w) => known(lib, w)));
  if (!typed.size || (typed.size === 1 && q.kind === "other")) return null;   // "TFSA" is a topic, not a question
  const fits = lib.read.flatMap((r, i) => {
    const c = compare(lib, typed, i, null);
    const kind = q.kind === r.kind || q.kind === "other";   // "What is it?" does not answer "What is its limit?"
    const narrower = [...r.words].some((w) => NARROW.has(w) && !typed.has(w));
    const lost = [...SHARED].some((w) => q.every.has(w) && !r.every.has(w)) || (/\b(year|annual)/i.test(query) && r.every.has("month"))
      || (/\bdeadline\b/i.test(query) && !/\b(deadline|due|dates?)\b/i.test(lib.asked[i]));   // a deadline is not the year to claim in
    const year = q.years.every((y) => lib.years[i].includes(y));
    return c.typed === 1 && c.saved >= BAR && kind && !narrower && !lost && year ? [{ i, saved: c.saved }] : [];
  }).sort((a, b) => b.saved - a.saved);
  return fits.length && (fits.length === 1 || fits[0].saved - fits[1].saved > 0.1) ? fits[0].i : null;
}

/** Everyday words, and what the saved questions and the guide call the same thing. For the list only: a near miss there
 *  still helps, and nothing opens because of it. Several words on the right mean any of them will do. */
const NEAR = new Map<string, string[]>();
for (const [said, means] of Object.entries({
  "miss missed forgot overdue behind": "late", "fine fines punishment": "penalty", "disabled elderly aging senior seniors": "infirm parent",
  "bursary bursaries grant fellowship award": "scholarship research", "osap": "loan", "class classes course college campus degree textbook": "school student tuition",
  "macbook ipad chromebook": "laptop", "wifi broadband": "internet", "truck van suv tesla ev mileage gas driving": "car perkm", "km kms kilometre kilometres reimburses reimbursed": "perkm",
  "electrician plumber carpenter welder roofer apprentice construction": "tradesperson trade", "crew site jobsite": "relocation",
  "landlord tenant tenants airbnb vrbo duplex triplex basement sublet": "rental rent", "condo apartment cabin": "home", "cabin": "cottage",
  "brother sister cousin uncle aunt relative relatives": "family", "sold sale selling": "sell", "company firm shop startup": "business", "corporation": "business",
  "doctor dentist dental surgery hospital clinic glasses eyeglasses therapy physio braces treatment": "medical", "pills drugs medication medicine prescriptions": "prescription medical",
  "drive": "travel", "ramp grab bathroom renovate renovation renovating stairlift": "renovation accessibility", "suite basement": "suite",
  "slips receipt proof paperwork invoices": "receipt record", "camp babysitter preschool kindergarten": "childcare",
  "immigrant immigrated newcomer immigration landed": "moved", "abroad overseas offshore india china mexico france europe uk england": "foreign",
  "arizona california texas hawaii york nevada": "florida unitedstates", "irs": "unitedstates", "assets asset": "property investment foreign",
  "mailing moved": "address moving", "reassessed reassessment audit audited": "assessment object", "disagree fight contest": "object",
  "boss employer's": "employer", "remote telework": "homeoffice", "salesperson salesman saleswoman": "commission", "farmer farmland": "farm",
  "shares stock investments": "stock shares", "dog": "dog animal", "nurse": "caregiver",
  "quarterly": "instalment", "montreal laval gatineau": "québec", "file filed filing": "return", "owe owing": "owe",
}) as [string, string][]) for (const w of said.split(" ")) {
  const k = tokens(w)[0]; if (k) NEAR.set(k, [...new Set([...(NEAR.get(k) ?? []), ...tokens(means)])]);
}
/** Small talk around the question. It says nothing about which question is meant, so it does not count against one. */
const CHAT = new Set(tokens("i've i'd she he her his hers own owns owned run runs ago before after then when while last next month week day today now still again already supposed " +
  "allowed able want need trying think wondering hi hello thanks good give gave given take takes took taking put earn earns earned more than some one two three ten few lot lots every all both same back because since until " +
  "during only it's that's there's what's whats bought buying buy make made go going went come thing things something anything nothing new old actually ok okay yes percent money cheap cheaply expensive tell told say said ask asked see find " +
  "start started happen happens happened really very too out up down off over under into without got gets getting im ive dont didn't don't didnt wasn't can't cant won't isn't was were been being has had live lives living"));
/** Words that say what is wanted, not what it is about. They count half and bring nothing up alone: "minimum tax rate" is
 *  about minimum tax, and "marginal rate" is about nothing the desk holds. */
const WANTED = new Set(tokens("rate penalty report credit money back threshold"));
/** One shared word is a subject if several saved questions are about it ("adoption"). If not ("bill", "membership") it has
 *  to be about half of what was typed. Otherwise it is a coincidence, and topics help more. */
const SUBJECT = 3, ALONE = 0.5;
const SUBJECTS = new Set(tokens("firsthome hbp amt cca eot tfsa fhsa rrsp cpp gst childcare perkm creditline homeoffice bitcoin glutenfree"));
/** The saved questions are in English. French words that look like English ones find nonsense. */
const FRENCH = /(?<!\p{L})(?:le|la|les|de|des|du|une?|je|mon|ma|mes|est|et|sur|pour|quel(?:le)?s?|puis|combien|où|comment|quand|impôts?|dois)(?!\p{L})/giu;
const QUARTERLY = tokens("quarterly")[0];
/** A word behind one question in four says too little to bring one up by itself ("deduct"). */
const TELLING = Math.log(1 + 4);

/** Saved questions to pick from, closest first. A word of the question counts in full, a word of the guide's passage
 *  behind it counts half. Only questions about as close as the closest are kept, so weak ones are left out
 *  rather than used to fill the list. While typing, the last word may be half typed. */
export function suggest(lib: Library, query: string, k = 5, typing = true): number[] {
  const q = read(query), words = [...q.words, ...(q.every.has(QUARTERLY) ? [QUARTERLY] : [])].filter((w) => !CHAT.has(w) && !/^\d{3,}$/.test(w)).map((w) => known(lib, w));
  const last = typing && /[\p{L}\p{N}]$/u.test(query) ? words.at(-1) ?? "" : "", strange = 3;   // a word no saved question knows
  if ((query.match(FRENCH) ?? []).length > 1) return [];
  const best = match(lib, query);
  const scored = lib.asked.map((_, i) => {
    const own = lib.read[i].words, behind = lib.quoted[i];
    let all = 0, got = 0, telling = 0, form = false, inQuestion = false, subject = false;   // a form number is enough by itself
    for (const w of new Set(words)) {
      const as = [w, ...(NEAR.get(w) ?? [])], weight = Math.max(...as.map((x) => lib.rare.get(x) ?? 0)) * (WANTED.has(w) ? 0.5 : 1) || strange;
      const share = own.has(w) ? 1 : as.some((x) => own.has(x)) ? 0.9 : as.some((x) => behind.has(x)) ? 0.5
        : w === last && w.length > 1 && [...own].some((x) => x.startsWith(w)) ? 0.5 : 0;
      all += weight; got += share * weight;
      if (share && !WANTED.has(w) && weight >= TELLING) telling++;
      const inIt = as.find((x) => own.has(x)) ?? (share && !as.some((x) => behind.has(x)) ? w : undefined);   // or half typed
      if (inIt && !WANTED.has(w) && weight >= TELLING) { inQuestion = true; if (SUBJECTS.has(inIt) || (lib.count.get(inIt) ?? 0) >= SUBJECT) subject = true; }
      if (share && /^t\d/.test(w)) form = true;
    }
    const score = telling && (inQuestion || form) && (form || got / all >= (telling > 1 || subject ? 0.3 : ALONE)) ? got * (q.kind === lib.read[i].kind ? 1.25 : 1) : 0;
    return { i, score: i === best ? Infinity : score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  const bar = 0.65 * (scored.find((x) => x.score < Infinity)?.score ?? 0);
  return scored.filter((x) => x.score >= bar).slice(0, k).map((x) => x.i);
}

/** The cards laid on the desk when Enter opens nothing: at most four, or none when nothing is close.
 *  skip: replies the review kept off the desk, which would be a dead end. */
export const closest = (lib: Library, query: string, skip: (i: number) => boolean): number[] =>
  suggest(lib, query, 8, false).filter((i) => !skip(i)).slice(0, 4);
