import "./style.css";
import {
  budgetFor, buildIndex, isFeature, longDate, proposalFor, readSaved, ruleFor, score, strictest, typed, wordSearch,
  type Check, type Corpus, type Desk, type Index, type Item, type Outcome, type Passage, type Pin, type Reply, type Saved,
} from "./engine.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const get = <T,>(f: string) => fetch(`/data/${f}.json`).then((r) => r.json() as Promise<T>);
type Clip = { w: number; h: number; marks: number[][][] };
const [corpus, desk, clips, check, saved] = await Promise.all([
  get<Corpus>("corpus"), get<Desk>("desk"), get<Record<string, Clip>>("clips"), get<Check>("check"), get<Saved>("claude"),
]);
const ix: Index = buildIndex(corpus);
const P = (id: string) => ix.byId.get(id)!;
const itemOf = (id: string | null) => desk.items.find((i) => i.id === id) ?? null;

// ---------- static text from the data ----------
for (const id of ["srcLink", "footSrc"]) $<HTMLAnchorElement>(id).href = corpus.source.url;
$("nPages").textContent = String(corpus.pages.length);
$("stepSearch").textContent = `From ${corpus.pages.length} of the guide's ${corpus.source.pages_total} pages, by word match.`;

// ---------- the page clipping ----------
/** Show a passage: EY's own cut-out when there is one and it is big enough to read, otherwise its words set in type. */
function clip(el: HTMLElement, passageId: string, sentences: number[], opts: { faded?: boolean; animate?: boolean } = {}) {
  const p = P(passageId), c = clips[passageId];
  const avail = (el.parentElement?.clientWidth || 340) - 20;
  const scale = c ? Math.min(avail / c.w, 1.5) : 0;          // px per point; the guide's text is 10 points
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

const pageLabel = (p: Passage) => `${isFeature(p) ? "Budget 2026 feature" : p.chapter.replace(/^CHAPTER (\d+).*/, "Chapter $1")} · p. ${p.page}`;
const pinText = (pin: Pin) => pin.sentences.map((i) => P(pin.passage).sentences[i]).join(" ");
const yearLine = (item: Item, year: number) => {
  const r = ruleFor(item, year);
  return r === "unknown" ? "Start date not set yet" : r === "budget" ? `Applies to ${year}, if passed` : `Not in ${year}. Covers ${item.fromLabel}, if passed`;
};

// ---------- the desk: Claude's saved answers to the example questions ----------
const examples = desk.questions.map((q, i) => ({ q, reply: readSaved(ix, saved.runs[0].examples[i]), shown: saved.runs[0].examples[i].shown }));
const YEARS = [...$("years").querySelectorAll("button")].map((b) => Number(b.dataset.y));
let at = 0, year = 2028;

function renderDesk(animate = !reduced) {
  const { q, reply, shown } = examples[at];
  $("askText").textContent = q.q;
  $("calYear").textContent = String(year);
  for (const b of $("years").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.y) === year));
  for (const b of $("qchips").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.q) === at));
  const stamp = $("stamp"), sticky = $("sticky"), box = $("clip");
  stamp.className = `stamp ${reply.kind}${animate ? " thump" : ""}`;
  stamp.textContent = { cite: "Quote checked", decline: "Declined", rejected: "Rejected" }[reply.kind];
  sticky.className = "sticky"; sticky.innerHTML = "";
  if (reply.kind !== "cite") {
    const why = reply.kind === "decline" ? reply.why : "Claude's words are not in the passage it named, so they are not shown.";
    const pages = [...new Set(shown.map((id) => P(id).page))].sort((a, b) => a - b);
    box.className = "clip blank"; box.style.width = box.style.height = "";
    box.innerHTML = `<p>No quote.<br>Claude read ${shown.length} passages, on pages ${pages.join(", ")}.</p>`;
    $("sheetCap").textContent = "";
    $("calRule").textContent = "No rule cited";
    $("answer").innerHTML = `<p class="ans-year">Claude declined</p><p class="ans small">“${esc(why)}”</p>`;
    return;
  }
  const { p, sentences } = reply;
  const cited = sentences.map((i) => p.sentences[i]).join(" ");
  const found = budgetFor(desk, q.q, p, cited)[0] ?? null;
  const rule = found && ruleFor(found.item, year);
  box.classList.remove("blank");
  clip(box, p.id, sentences, { animate });
  $("sheetCap").textContent = pageLabel(p);
  $("calRule").textContent = rule === "budget" ? "Budget proposal" : rule === "unknown" ? "No start date yet" : "Rule in force";
  let pages = `p. ${p.page}`;
  if (found) {
    const pin = proposalFor(found.item, `${q.q} ${cited} ${p.section}`);
    if (pin.page !== p.page) pages += ` and p. ${pin.page}`;
    sticky.innerHTML = `<b>Budget 2026 · p. ${pin.page}</b><span class="stk-q">“${esc(pinText(pin))}”</span>
      <span class="stk-y ${rule === "budget" ? "on" : ""}">${esc(yearLine(found.item, year))}</span>`;
    sticky.className = `sticky show${animate ? " land" : ""}${rule === "chapter" ? " later" : ""}`;
  }
  // The short answer was written by hand from a named clause, so it only shows when Claude quoted that clause.
  const from = found?.item.id === q.item ? [...found!.item.chapter, ...(found!.item.today ? [found!.item.today] : [])] : [];
  const written = q.answer && from.some((c) => c.passage === p.id) ? (rule === "budget" ? q.answer.after : q.answer.before) : null;
  $("answer").innerHTML = `<p class="ans-year">For ${year}</p><p class="ans">${esc(written ?? cited)}</p>
    <p class="ans small">From ${pages}.${written ? " Short answer written by hand." : ""}</p>`;
}

/** Hold the desk at the height of its tallest answer, so nothing below it moves when the question or year changes. */
function reserve() {
  const now = [at, year], boxes = [$("askText"), $("table")], tallest = [0, 0];
  for (const b of boxes) b.style.minHeight = "0";
  for (at = 0; at < examples.length; at++) for (year of YEARS) {
    renderDesk(false);
    boxes.forEach((b, i) => { tallest[i] = Math.max(tallest[i], Math.ceil(b.getBoundingClientRect().height)); });
  }
  [at, year] = now;
  boxes.forEach((b, i) => { b.style.minHeight = `${tallest[i]}px`; });
}

$("years").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  year = Number(b.dataset.y); renderDesk(false);
  const c = $("calendar");
  c.classList.remove("flip"); void c.offsetWidth; if (!reduced) c.classList.add("flip");
});
$("qchips").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  at = Number(b.dataset.q); renderDesk();
});

// ---------- the comparison ----------
const word = score(check, check.questions.map(({ q }) => wordSearch(ix, q)));
const runs = saved.runs.map((r) => score(check, r.check.map((a) => readSaved(ix, a))));
const claude = runs[0];
const LOOK: Record<Outcome, [string, string]> = { right: ["✓", "Right"], declined: ["–", "Declined, but the pages answer it"], wrong: ["✕", "Wrong"] };
const verdict = (r: { outcome: Outcome; reply: Reply }) => (r.outcome === "right" && r.reply.kind === "decline" ? "Rightly declined" : LOOK[r.outcome][1]);
const cells = (rows: { outcome: Outcome }[]) => rows.map((r, i) => `<i class="${r.outcome}" style="--i:${i}"></i>`).join("");
$("cellsWord").innerHTML = cells(word.rows);
$("cellsClaude").innerHTML = cells(claude.rows);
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

// ---------- your own question: word search only ----------
const ownInput = $<HTMLInputElement>("ownInput");
const list = (words: string[]) => words.slice(0, 8).map((w) => `<span>${esc(w.length > 24 ? w.slice(0, 24) + "…" : w)}</span>`).join("") + (words.length > 8 ? ` and ${words.length - 8} more` : "");
/** The typed questions with the tallest results, of the 48 in tests/typed.json. The box holds room for them. */
const TALLEST = ["What is a qualified farm property?", "How much is the home accessibility tax credit?", "When is the tax filing deadline?"];
function renderTyped(asked = ownInput.value) {
  const q = asked.trim(), out = $("typed");
  if (!q) { out.innerHTML = `<p class="ans small">Try a topic such as instalments, home office, scholarships or foreign property.</p>`; return; }
  const t = typed(ix, q);
  const near = t.near.map(({ p, sentence }) => `<li><b>${esc(pageLabel(p))}</b> ${esc(p.sentences[sentence])}</li>`);
  const words = (t.found.length ? `<p class="words yes">In ${t.match ? "this" : "the closest"} sentence: ${list(t.found)}</p>` : "") + (t.missing.length ? `<p class="words no">Not in it: ${list(t.missing)}</p>` : "");
  if (t.match) {
    out.innerHTML = `<p><span class="stamp match">Words match, unchecked</span></p>
      <p class="ans small">Word search only. About 1 in 4 sentences it shows is wrong. Claude is not live here.</p><ul class="near top">${near[0]}</ul>${words}
      <p class="ans small">Nothing has checked that this answers you. Read the page.</p>`;
    return;
  }
  out.innerHTML = `<p><span class="stamp decline">Declined</span></p>
    <p class="ans small">${t.broad ? "That is too little to go on. Name a form, a credit or a date." : near.length ? "The closest sentence it found does not hold all your key words." : "It found no passage with these words. It skips very short lines."}</p>
    ${t.broad ? "" : words}${near.length && !t.broad ? `<details><summary>Nearest passages, not answers</summary><ul class="near">${near.join("")}</ul></details>` : ""}`;
}
ownInput.addEventListener("input", () => renderTyped());
$("ownForm").addEventListener("submit", (e) => e.preventDefault());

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
  hold($("typed"), TALLEST.map((q) => () => renderTyped(q))); renderTyped();
  hold($("pair"), desk.items.map((it) => () => renderPair(false, it.id))); renderPair();
}
layout(!reduced);
let lastW = $("sheet").clientWidth;
new ResizeObserver(() => {
  const w = $("sheet").clientWidth;
  if (w !== lastW) { lastW = w; layout(); }
}).observe($("sheet"));
