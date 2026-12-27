import "./style.css";
import {
  buildIndex, isFeature, longDate, noteFor, readSaved, ruleFor, score, strictest, wordsBehind, wordSearch, YEARS, yearsOf,
  type Check, type Corpus, type Desk, type Index, type Item, type More, type Outcome, type Passage, type Pin, type Reply, type Review, type Saved, type SavedAnswer,
} from "./engine.ts";
import { TOPICS } from "./topics.ts";
import { buildLibrary, closest, match, suggest, yearsNamed } from "./match.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const get = <T,>(f: string) => fetch(`/data/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f}.json: ${r.status}`); return r.json() as Promise<T>; });
type Clip = { w: number; h: number; marks: number[][][] };
const [corpus, desk, clips, check, saved, more, review] = await Promise.all([
  get<Corpus>("corpus"), get<Desk>("desk"), get<Record<string, Clip>>("clips"), get<Check>("check"), get<Saved>("claude"), get<More>("more"), get<Review[]>("review"),
]).catch((e) => {
  $("asked").hidden = true;
  $("table").innerHTML = '<p class="failed" role="alert">The saved answers did not load. Please reload the page.</p>';
  throw e;
});
const ix: Index = buildIndex(corpus);
const P = (id: string) => ix.byId.get(id)!;
const itemOf = (id: string | null) => desk.items.find((i) => i.id === id) ?? null;

// ---------- static text from the data ----------
for (const id of ["srcLink", "footSrc"]) $<HTMLAnchorElement>(id).href = corpus.source.url;
$("nPages").textContent = String(corpus.pages.length);
$("stepSearch").textContent = `From ${corpus.pages.length} of the guide's ${corpus.source.pages_total} pages, by word match.`;

// ---------- the page clipping ----------
/** Show a passage: EY's own cut-out when there is one and it is big enough to read, otherwise its words set in type. */
function clip(el: HTMLElement, passageId: string, sentences: number[], opts: { faded?: boolean; animate?: boolean; big?: number } = {}) {
  const big = opts.big ?? 1.5;
  const p = P(passageId), c = clips[passageId];
  const avail = (el.parentElement?.clientWidth || 340) - 20;
  const scale = c ? Math.min(avail / c.w, big) : 0;          // px per point; the guide's text is 10 points
  el.classList.toggle("faded", !!opts.faded);
  el.classList.toggle("typeset", scale < 0.9);
  if (scale < 0.9) {
    el.style.width = el.style.height = "";
    el.innerHTML = `<p>${p.sentences.map((s, i) => (sentences.includes(i) ? `<mark>${esc(s)}</mark>` : esc(s))).join(" ")}</p>
      <p class="typeset-note">EY's words, p. ${p.page}, set in type here</p>`;
    return;
  }
  el.style.width = `${c.w * scale}px`;
  el.style.height = `${c.h * scale}px`;
  el.innerHTML = `<img alt="${esc(p.text)}" src="/clips/${passageId}.webp" />` +
    sentences.flatMap((i) => c.marks[i] ?? []).map(([x, y, w, h], i) => `<i class="mark${opts.animate ? " sweep" : ""}" style="left:${x * scale - 2}px;top:${y * scale}px;width:${w * scale + 4}px;height:${h * scale}px;animation-delay:${0.15 + i * 0.22}s"></i>`).join("");
}

const chapterOf = (p: Passage) => (isFeature(p) ? "Budget 2026 feature" : p.chapter.replace(/^CHAPTER (\d+).*/, "Chapter $1"));
const pageLabel = (p: Passage) => `${chapterOf(p)} · p. ${p.page}`;
/** With the guide's own heading, so a one-line entry such as "Wheelchair" is seen under the list it belongs to. */
const sheetLabel = (p: Passage) => `${chapterOf(p)}${/^[A-Z][^.!?]{3,58}$/.test(p.section) && !/^TAX TIP/.test(p.section) && p.section !== "2026" ? ` · ${p.section}` : ""} · p. ${p.page}`;
const pinText = (pin: Pin) => pin.sentences.map((i) => P(pin.passage).sentences[i]).join(" ");
const yearLine = (item: Item, year: number) => {
  const r = ruleFor(item, year);
  return r === "unknown" ? `Starts ${item.fromLabel}` : r === "budget" ? `Applies to ${year}, if passed` : `Not in ${year}. Covers ${item.fromLabel}, if passed`;
};

// ---------- the desk: every saved reply, whichever set it came from ----------
type Entry = { q: string; shown: string[]; reply: Reply; review?: Review; example?: Desk["questions"][0] };
const entry = (a: SavedAnswer, example?: Desk["questions"][0]): Entry =>
  ({ q: a.q, shown: a.shown, reply: readSaved(ix, a), review: review.find((r) => r.q === a.q), example });
const first = saved.runs[0];
const entries: Entry[] = [...first.examples.map((a, i) => entry(a, desk.questions[i])), ...first.check.map((a) => entry(a)), ...more.answers.map((a) => entry(a))];
const noteOf = (e: Entry) => noteFor(desk, e.q, e.reply, e.review, !!e.example);
const lib = buildLibrary(entries.map((e) => e.q), entries.map((e) => wordsBehind(ix, e.reply, e.review)), entries.map((e) => yearsOf(desk, e.q, e.reply, e.review, !!e.example)));
let at = 0, year = 2028, asked: string | null = null;   // asked: typed words that match no saved question, or a topic
let topic = false;

const para = (cls: string, text: string) => `<p class="${cls}">${esc(text)}</p>`;
/** What the paper holds when there is no quote to show. */
function blank(html: string) {
  const box = $("clip");
  box.className = "clip blank"; box.style.width = box.style.height = "";
  box.innerHTML = html;
  $("sheetCap").textContent = "";
}

/** Where a card leads. If the visitor named a tax year its answer does not cover, the card says so. */
const leadsTo = (i: number, years: number[]) => {
  const off = years.filter((y) => !lib.years[i].includes(y));
  return source(entries[i]) + (off.length ? `, not about ${off.join(" or ")}` : "");
};
const source = ({ reply, review: r }: Entry) => (r?.missed ? `Passage on p. ${r.missed.page}` : reply.kind === "cite" ? `Quote from p. ${reply.p.page}` : "Claude declined this one");

/** No saved question matches. Close ones are laid out as cards, with a quiet word that these are not the visitor's own
 *  words. Only when none is close does the desk say no, and then it says what it can answer. */
function renderChoices(typed: string) {
  const near = topic ? TOPICS[typed].map((q) => entries.findIndex((e) => e.q === q)) : closest(lib, typed, (i) => !!entries[i].review?.hide), box = $("choices");
  const { years } = yearsNamed(typed);
  box.innerHTML = near.length
    ? `<h3 id="choicesHead">${topic ? "Pick a question:" : near.length > 1 ? "Which of these did you mean?" : "Did you mean this?"}</h3>
      <div class="cards">${near.map((i) => `<button type="button" class="card" data-i="${i}"><b>${esc(entries[i].q)}</b><span>${leadsTo(i, topic ? [] : years)}</span></button>`).join("")}</div>
      <p class="quiet">${topic ? "Claude answered these earlier." : `Claude was asked ${near.length > 1 ? "these" : "this"}, not your exact words.`} Nothing here is live.</p>`
    : `<p class="stamp quiet">Not answered yet</p><h3 id="choicesHead">Claude has not been asked that. Here is what this desk covers:</h3>
      <div class="topics">${Object.keys(TOPICS).map((t) => `<button type="button" data-t="${t}">${t}</button>`).join("")}</div>
      <p class="quiet">The answers were saved earlier. Nothing here is live, so the desk will not guess.</p>`;
}

function renderDesk(animate = !reduced) {
  const e = entries[at], { reply, review: r } = e, stamp = $("stamp"), sticky = $("sticky"), answer = $("answer");
  for (const b of $("qchips").querySelectorAll("button")) b.setAttribute("aria-pressed", String(asked === null && Number(b.dataset.q) === at));
  for (const b of $("years").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.y) === year));
  $("askText").textContent = asked ?? e.q;
  sticky.className = "sticky"; sticky.innerHTML = "";
  $("clip").classList.remove("blank");
  const look = (kind: string, words: string) => { stamp.className = `stamp ${kind}${animate ? " thump" : ""}`; stamp.textContent = words; };
  const note = asked === null ? noteOf(e) : null, quoted = asked === null && reply.kind === "cite" && !r?.hide;
  $("yearPick").hidden = !note;
  $("yearNone").hidden = !quoted || !!note;
  $("yearNone").textContent = r?.proposal ? "This quote is a proposal, not law." : "No Budget 2026 change found for this quote.";
  $("calendar").hidden = !quoted;
  $("calendar").classList.toggle("wordy", !note);

  const choosing = asked !== null;
  $("choices").hidden = !choosing;
  $("table").classList.toggle("choosing", choosing);
  if (choosing) { renderChoices(asked!); return; }
  if (reply.kind === "cite" && r?.hide) {
    look("quiet", "Not offered");
    blank("<p>Claude quoted a real line here,<br>but it does not answer the question.</p>");
    answer.innerHTML = para("ans-year", "Not offered") + para("ans small", `${r.hide} The reply is in the saved data.`);
    return;
  }
  if (reply.kind !== "cite") {
    look(reply.kind, reply.kind === "decline" ? "Declined" : "Rejected");
    const why = reply.kind === "decline" ? `“${reply.why}”` : "Claude's words are not in the passage it named, so they are not shown.";
    if (r?.missed) {
      clip($("clip"), r.missed.passage, r.missed.sentences, { animate, big: 2 });
      $("sheetCap").textContent = sheetLabel(P(r.missed.passage));
      answer.innerHTML = para("ans-year", "Claude declined, a miss") + para("ans", `The guide does answer this, on p. ${r.missed.page}. The search did not hand Claude that passage.`) +
        para("ans small", `This passage was found later, in a review. ${r.hint ?? ""}`);
      return;
    }
    const pages = [...new Set(e.shown.map((id) => P(id).page))].sort((a, b) => a - b);
    blank(`<p>No quote.<br>Claude read ${e.shown.length} passage${e.shown.length > 1 ? "s" : ""}, on page${pages.length > 1 ? "s" : ""} ${pages.join(", ")}.</p>`);
    answer.innerHTML = para("ans-year", "Claude declined") + para("ans small", why) +
      para("ans small", r?.see ?? `This desk reads ${corpus.pages.length} of the guide's ${corpus.source.pages_total} pages. The rest may cover it.`);
    return;
  }
  const { p, sentences } = reply;
  look("cite", "Quote checked");
  if (note) sticky.className = "sticky show";   // before the cut-out is sized: the note takes part of the paper's width
  clip($("clip"), p.id, sentences, { animate, big: 2 });
  $("sheetCap").textContent = sheetLabel(p);
  if (!note) {
    const from = r?.proposal;
    $("calHead").textContent = from ? "Proposed" : "Guide text";
    $("calYear").textContent = from ? (from.from ? `From ${from.from}` : "No date yet") : "2026-27";
    $("calRule").textContent = from ? "if passed" : `as of ${corpus.source.up_to_date}`;
    answer.innerHTML = para("ans-year", "Claude's answer") + para("ans", from ? "The marked words are the proposal." : "The marked words are the answer.") +
      para("ans small", from ? `It would cover ${from.label}. It is not law yet.` : `They are on p. ${p.page}, word for word. Read the whole passage for conditions.`);
    return;
  }
  const rule = ruleFor(note.item, year), option = note.item.id === "flat";
  $("calHead").textContent = "Tax year";
  $("calYear").textContent = String(year);
  $("calRule").textContent = rule === "budget" ? (option ? "Budget option" : "Budget proposal") : rule === "unknown" ? "No start date yet" : "Rule in force";
  sticky.innerHTML = `<b>Budget 2026 · p. ${note.pin.page}</b><span class="stk-q">“${esc(pinText(note.pin))}”</span>
    <span class="stk-y ${rule === "budget" ? "on" : ""}">${esc(yearLine(note.item, year))}</span>`;
  sticky.className = `sticky show${animate ? " land" : ""}${rule === "chapter" ? " later" : ""}`;
  // The short answer was written by hand from a named clause, so it only shows when Claude quoted that clause.
  const x = e.example, own = x && note.item.id === x.item ? [...note.item.chapter, ...(note.item.today ? [note.item.today] : [])] : [];
  const written = x?.answer && own.some((c) => c.passage === p.id) ? (rule === "budget" ? x.answer.after : x.answer.before) : null;
  const plain = rule === "unknown" ? `The marked words are the rule. The change would only cover assessments sent from ${note.item.fromLabel}.`
    : rule !== "budget" ? "The marked words are the rule."
    : option ? "The marked words are the rule. The yellow note would add a flat amount to choose instead, if passed." : r?.effect ?? "The yellow note is a proposal, not law.";
  const pages = [...new Set([p.page, note.pin.page])].map((n) => `p. ${n}`).join(" and ");
  answer.innerHTML = para("ans-year", `For ${year}`) + para("ans", written ?? plain) +
    para("ans small", `${year > 2026 && r?.later ? `${r.later} ` : ""}From ${pages}.${written ? " Short answer written by hand." : ""}`);
}

/** What a screen reader hears after a question is chosen: the question, then the outcome with its words. */
function say() {
  const e = entries[at], r = e.review;
  $("status").textContent = asked !== null ? `${$("choicesHead").textContent} ${$("choices").querySelectorAll("button").length} to pick from, on the desk.`
    : `${$("askedLab").textContent}: ${e.q} ${$("stamp").textContent}. ${e.reply.kind === "cite" && !r?.hide ? `Page ${e.reply.p.page}: ${e.reply.quote}` : ""} ${$("sticky").textContent} ${$("answer").textContent}`.replace(/\s+/g, " ");
}
/** typed: the visitor's own words, when they were not the saved ones. A tax year named in them is the year shown. */
function choose(i: number, typed: string | null = null, named = yearsNamed(typed ?? "").years) {
  at = i; asked = null;
  if (named.length === 1 && YEARS.includes(named[0]) && noteOf(entries[i])) year = named[0];
  $("askedLab").textContent = typed === null || lib.read[i].plain === typed.toLowerCase().replace(/[^\p{L}\p{N}$]+/gu, " ").trim() ? "Claude was asked" : "Closest saved question. Claude was asked";
  fit(); renderDesk(); say();
}

/** On a phone the desk is as tall as the answer on it, for any year, so a short answer leaves no empty desk below it.
 *  Changing the year moves nothing. On wider screens every answer gets the same height, set by reserve(). */
const phone = matchMedia("(max-width: 720px)");
function fit() {
  if (!phone.matches) return;
  const table = $("table"), was = year;
  let tallest = 0;
  table.style.minHeight = "0";
  for (year of YEARS) { renderDesk(false); tallest = Math.max(tallest, Math.ceil(table.getBoundingClientRect().height)); }
  year = was;
  table.style.minHeight = `${tallest}px`;
}

/** Hold the desk at the height of its tallest answer, so nothing below it moves when the question or year changes.
 *  These are the tallest at one width or another. The browser test opens every saved question to check the list. */
const TALLEST = ["How much closer to school do I have to move to deduct moving expenses?", "How much can a tradesperson deduct for temporary relocation?",
  "How far must a tradesperson relocate to claim the labour mobility deduction?", "How long do I have to object to my tax assessment?", "Do I need a prescription to claim insulin?",
  "My spouse and I are buying a home together. Can we each claim the home buyers' credit?"];
function reserve() {
  const now = [at, year] as const, was = asked, boxes = [$("asked"), $("table")], tallest = [0, 0];
  for (const b of boxes) b.style.minHeight = "0";
  asked = null;
  for (at = 0; at < entries.length; at++) if (entries[at].example || TALLEST.includes(entries[at].q)) for (year of YEARS) {
    renderDesk(false);
    boxes.forEach((b, i) => { tallest[i] = Math.max(tallest[i], Math.ceil(b.getBoundingClientRect().height)); });
  }
  [at, year] = now; asked = was;
  boxes.forEach((b, i) => { b.style.minHeight = `${tallest[i]}px`; });
  if (asked === null) fit();
  else if (phone.matches) boxes[1].style.minHeight = "0";
}

$("years").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  year = Number(b.dataset.y); renderDesk(false); say();
  const c = $("calendar");
  c.classList.remove("flip"); void c.offsetWidth; if (!reduced) c.classList.add("flip");
});
$("qchips").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  input.value = ""; choose(Number(b.dataset.q));
});
$("choices").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  if (b.dataset.t) { input.value = ""; lay(b.dataset.t, true); }
  else { const { years } = yearsNamed(topic ? "" : asked ?? ""); input.value = entries[Number(b.dataset.i)].q; choose(Number(b.dataset.i), null, years); }
  $("askText").focus({ preventScroll: true });   // the button is gone, and focus in the box would raise a phone's keyboard
});

// ---------- the question box ----------
// The list lies over the desk, so typing moves nothing. The desk changes only on Enter, Ask or a choice.
const input = $<HTMLInputElement>("askInput"), drop = $("drop"), options = $("options");
let listed: number[] = [], active = -1;
function close() {
  drop.hidden = true; active = -1;
  input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
}
function mark(i: number) {
  active = i;
  [...options.children].forEach((o, n) => o.setAttribute("aria-selected", String(n === i)));
  if (i < 0) input.removeAttribute("aria-activedescendant");
  else { input.setAttribute("aria-activedescendant", `opt${i}`); options.children[i].scrollIntoView({ block: "nearest" }); }
}
function open() {
  if (!input.value.trim()) { close(); return; }
  listed = suggest(lib, input.value);
  options.innerHTML = listed.map((i, n) => `<li id="opt${n}" role="option" aria-selected="false" data-i="${i}">${esc(entries[i].q)}</li>`).join("");
  $("dropHead").textContent = listed.length ? "Questions Claude was asked. Pick one:" : "No saved question uses these words yet.";
  drop.hidden = false; active = -1;
  input.setAttribute("aria-expanded", String(!!listed.length)); input.removeAttribute("aria-activedescendant");
}
function pick(i: number) {
  const { years } = yearsNamed(input.value);
  input.value = entries[i].q; close(); choose(i, null, years); settle();
}
/** On a phone, put the keyboard away so the answer can be seen. */
function settle() { if (matchMedia("(pointer: coarse)").matches) input.blur(); }
input.addEventListener("input", open);
input.addEventListener("focus", () => input.select());
input.addEventListener("blur", close);
input.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape" && !drop.hidden) { e.preventDefault(); close(); return; }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  if (drop.hidden) open();
  if (drop.hidden || !listed.length) return;
  e.preventDefault();
  const n = listed.length + 1, step = e.key === "ArrowDown" ? 1 : -1;   // one stop is the box itself
  mark(((active + 1 + step + n) % n) - 1);
});
options.addEventListener("pointerdown", (e) => e.preventDefault());   // keep the focus in the box
options.addEventListener("click", (e) => {
  const o = (e.target as HTMLElement).closest("li"); if (o) pick(Number(o.dataset.i));
});
$("ask").addEventListener("submit", (e) => {
  e.preventDefault();
  if (active >= 0) { pick(listed[active]); return; }
  const typed = input.value.trim();
  if (!typed) { input.focus(); return; }
  close(); ask(typed); settle();
});
/** A match opens its saved question. Anything less lays out choices. */
function ask(typed: string) {
  const i = match(lib, typed);
  if (i !== null) { choose(i, typed); return; }
  lay(typed);
}
/** Put choices on the desk in place of an answer. */
function lay(words: string, isTopic = false) {
  asked = words; topic = isTopic;
  $("askedLab").textContent = isTopic ? "Topic" : "You asked";
  if (phone.matches) $("table").style.minHeight = "0";
  renderDesk(); say();
}

// ---------- the comparison ----------
const word = score(check, check.questions.map(({ q }) => wordSearch(ix, q)));
const runs = saved.runs.map((r) => score(check, r.check.map((a) => readSaved(ix, a))));
const claude = runs[0];
const LOOK: Record<Outcome, [string, string]> = { right: ["✓", "Right"], declined: ["–", "Declined, but the pages answer it"], wrong: ["✕", "Wrong"] };
const verdict = (r: { outcome: Outcome; reply: Reply }) => (r.outcome === "right" && r.reply.kind === "decline" ? "Rightly declined" : LOOK[r.outcome][1]);
$("ruleText").textContent = `${check.rule.scale} ${check.rule.stop} ${check.rule.iterate} Word search: ${word.call}. Claude: ${strictest(runs.map((r) => r.call))}.`;

$("pairs").innerHTML = check.questions.map(({ q }, i) => {
  const a = word.rows[i], b = claude.rows[i];
  return `<button type="button" data-i="${i}" aria-label="${esc(`${q} Word search: ${verdict(a)}. Claude: ${verdict(b)}.`)}"><i class="${a.outcome}">${LOOK[a.outcome][0]}</i><i class="${b.outcome}">${LOOK[b.outcome][0]}</i></button>`;
}).join("");
function sideHtml(name: string, r: { outcome: Outcome; reply: Reply }, note = "") {
  const said = r.reply.kind === "cite" ? `“${esc(r.reply.quote)}” <span class="pg">p. ${r.reply.p.page}</span>`
    : r.reply.kind === "decline" ? `Declined. ${esc(r.reply.why)}` : "Gave words that are not in the passage.";
  return `<div class="half"><h3>${name}</h3><p><b class="tag ${r.outcome}">${LOOK[r.outcome][0]} ${verdict(r)}</b></p><p>${said}</p>${note ? `<p class="meta">${note}</p>` : ""}</div>`;
}
let shownRow = Math.max(0, word.rows.findIndex((r, i) => r.outcome === "wrong" && claude.rows[i].outcome === "right"));
const correctedNote = ({ on, was }: NonNullable<Check["questions"][0]["corrected"]>) =>
  `Corrected ${longDate(on)}, after the results were known. It was any line on ${was.map((x) => `p. ${x.page} with “${x.has}”`).join(" or ")}.`;
function rowHtml(i: number) {
  const same = runs.filter((r) => r.rows[i].outcome === claude.rows[i].outcome).length;
  const { q, right, corrected } = check.questions[i];
  return `<p class="vs-q">${esc(q)}</p><div class="vs">${sideHtml("Word search", word.rows[i])}${sideHtml("Claude, run 1", claude.rows[i], `Same result in ${same} of ${runs.length} runs.`)}</div>
    <p class="meta">Expected: ${right.length ? right.map((x) => `p. ${x.page}, “${esc(x.has)}”`).join(" or ") : "decline. These pages do not answer it."}${corrected ? `. ${esc(correctedNote(corrected))}` : ""}</p>`;
}
function renderRow() {
  for (const b of $("pairs").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.i) === shownRow));
  $("versus").innerHTML = rowHtml(shownRow);
}
/** Hold a box at the height of the tallest thing it will show. Whoever calls this draws the current one again after. */
function hold(box: HTMLElement, draws: (() => void)[]) {
  let tallest = 0;
  box.style.minHeight = "0";
  for (const draw of draws) { draw(); tallest = Math.max(tallest, Math.ceil(box.getBoundingClientRect().height)); }
  box.style.minHeight = `${tallest}px`;
}
$("pairs").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  shownRow = Number(b.dataset.i); renderRow();
});

// ---------- every saved question ----------
const outcome = ({ reply, review: r }: Entry) => (r?.hide ? "Not offered" : r?.missed ? `Declined, but it is on p. ${r.missed.page}` : reply.kind === "cite" ? `Quoted p. ${reply.p.page}` : reply.kind === "decline" ? "Declined" : "Rejected");
$("all").innerHTML = entries.map((e, i) => `<li><button type="button" data-i="${i}">${esc(e.q)}</button> <span>${outcome(e)}</span></li>`).join("");
$("all").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  input.value = entries[Number(b.dataset.i)].q;
  choose(Number(b.dataset.i));
  $("desk").scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  $("askText").focus({ preventScroll: true });
});

// ---------- section: tabs ----------
const ICON: Record<string, string> = {
  coins: '<circle cx="12" cy="14" r="6"/><circle cx="18" cy="10" r="6"/>',
  calendar: '<rect x="4" y="6" width="20" height="18" rx="2"/><path d="M4 11h20M9 3v6M19 3v6"/>',
  globe: '<circle cx="14" cy="14" r="10"/><path d="M4 14h20M14 4c4 4 4 16 0 20M14 4c-4 4-4 16 0 20"/>',
  hands: '<path d="M5 18c3-1 6-1 9 1l6-4c1-1 3 0 2 2l-7 6H6"/><circle cx="16" cy="8" r="3"/>',
  cap: '<path d="M2 11l12-5 12 5-12 5z"/><path d="M8 14v5c4 3 8 3 12 0v-5"/>',
  box: '<path d="M4 9l10-5 10 5v11l-10 5-10-5z"/><path d="M4 9l10 5 10-5M14 14v11"/>',
  car: '<path d="M4 18v-4l3-6h14l3 6v4z"/><circle cx="9" cy="19" r="2"/><circle cx="19" cy="19" r="2"/>',
  seedling: '<path d="M14 24V12"/><path d="M14 14c-6 0-8-4-8-8 5 0 8 3 8 8zM14 12c0-5 3-8 9-8 0 5-3 8-9 8z"/>',
  pill: '<rect x="3" y="10" width="22" height="9" rx="4.5" transform="rotate(-30 14 14)"/><path d="M11 9l6 10"/>',
  rocket: '<path d="M14 3c5 3 7 9 5 15h-10c-2-6 0-12 5-15z"/><path d="M9 18l-3 5 5-2M19 18l3 5-5-2"/><circle cx="14" cy="11" r="2"/>',
  scale: '<path d="M14 4v20M7 24h14M5 9h18"/><path d="M5 9l-3 7h6zM23 9l-3 7h6z"/>',
  gear: '<circle cx="14" cy="14" r="4"/><path d="M14 3v4M14 21v4M3 14h4M21 14h4M6 6l3 3M19 19l3 3M6 22l3-3M19 9l3-3"/>',
};
const icon = (k: string) => `<svg viewBox="0 0 28 28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${ICON[k] ?? ""}</svg>`;
let tabSel = "instalments";
$("tabs").innerHTML = desk.items.map((it) => `<button type="button" data-item="${it.id}">${icon(it.icon)}<span>${esc(it.title)}</span></button>`).join("");
$("tabs").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  tabSel = b.dataset.item!; renderPair(true);
});
function renderPair(animate = false, id = tabSel) {
  const it = itemOf(id)!;
  for (const b of $("tabs").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.item === tabSel));
  const left = it.chapter[0] ?? it.today;
  $("pair").innerHTML = `
    <div class="half"><h3>${left ? esc(pageLabel(P(left.passage))) : "No rule to change"}</h3>${left ? `<div class="clip" id="pairA"></div>` :
      `<p class="none">This one is new. The pages this desk reads have no rule it changes.</p>`}
      <p class="meta">${!left ? "" : it.covered ? "The chapter already covers this one" : "The rule today"}</p></div>
    <div class="arrow" aria-hidden="true">→</div>
    <div class="half y"><h3>Budget 2026 · p. ${it.feature[0].page}</h3><div class="clip" id="pairB"></div>
      <p class="meta">${it.pointsTo ? `EY points to: <b>${esc(it.pointsTo)}</b> · ` : ""}Starts: <b>${esc(it.fromLabel)}</b></p>${it.gist ? `<p class="meta">${esc(it.gist)}</p>` : ""}</div>`;
  if (left) clip($("pairA"), left.passage, left.sentences, { animate });
  clip($("pairB"), it.feature[0].passage, it.feature[0].sentences, { animate });
}

// ---------- start ----------
function layout(animate = false) {
  reserve(); renderDesk(animate);
  hold($("versus"), check.questions.map((_, i) => () => { $("versus").innerHTML = rowHtml(i); })); renderRow();
  hold($("pair"), desk.items.map((it) => () => renderPair(false, it.id))); renderPair();
}
layout(!reduced);
// The table, not the paper on it: the paper is away while there are cards to pick from.
let lastW = $("table").clientWidth;
new ResizeObserver(() => {
  const w = $("table").clientWidth;
  if (w !== lastW) { lastW = w; requestAnimationFrame(() => layout()); }   // on the next frame: it changes the size being watched
}).observe($("table"));
