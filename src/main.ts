import "./style.css";
import {
  BAR, budgetCheck, buildIndex, bestSentence, decide, isFeature, pasted, proposalFor, ruleFor, runCheck, shortlist,
  type Check, type Corpus, type Desk, type Index, type Item, type Outcome, type Passage, type Pin, type Question,
} from "./engine.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const YEARS = [2026, 2027, 2028];

type State = {
  q: Question | null;              // a recorded question, or null for the visitor's own
  own: { text: string; pick: string | null };
  pending: boolean;                // the question is still being typed: show no result, never the last one
  year: number; mode: "search" | "desk"; showBudget: boolean; touring: boolean; bar: number; k: number;
};

const get = <T,>(f: string) => fetch(`/data/${f}.json`).then((r) => r.json() as Promise<T>);
type Clip = { w: number; h: number; marks: number[][][] };
const [corpus, desk, clips, check] = await Promise.all([
  get<Corpus>("corpus"), get<Desk>("desk"), get<Record<string, Clip>>("clips"), get<Check>("check"),
]);
const ix: Index = buildIndex(corpus);
const P = (id: string) => ix.byId.get(id)!;
const itemOf = (id: string | null) => desk.items.find((i) => i.id === id) ?? null;
const st: State = {
  q: desk.questions[0], own: { text: "", pick: null }, pending: false, year: 2028, mode: "desk",
  showBudget: false, touring: !reduced, bar: BAR, k: 3,
};
const pct = (n: number) => `${Math.round(n * 100)}%`;

// ---------- static text from the data ----------
for (const id of ["srcLink", "footSrc"]) $<HTMLAnchorElement>(id).href = corpus.source.url;
$("nPages").textContent = String(corpus.pages.length);
$("stepSearch").textContent = `${ix.docs.length} passages from ${corpus.pages.length} of ${corpus.source.pages_total} pages, ranked by word match.`;
const pinsOf = (i: Item) => [...i.feature, ...i.chapter, ...(i.proposals ?? []), ...(i.today ? [i.today] : [])];
$("stepCite").textContent = `The sentence is highlighted in EY's own passage. ${desk.items.flatMap(pinsOf).length} fixed quotes are checked word for word at build.`;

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
const caption = (p: Passage, ...more: string[]) => [pageLabel(p), ...more].filter(Boolean).join(" · ");
const pinText = (pin: Pin) => pin.sentences.map((i) => P(pin.passage).sentences[i]).join(" ");
const yearLine = (item: Item, year: number) => {
  const r = ruleFor(item, year);
  return r === "unknown" ? "Start date not set yet" : r === "budget" ? `Applies to ${year}, if passed` : `Not in ${year}. Covers ${item.fromLabel}, if passed`;
};

// ---------- the desk ----------
type View = {
  sheet: { id: string; sents: number[]; faded?: boolean; cap: string } | { blank: string };
  sticky: { item: Item; pin: Pin; why: string } | null;
  stamp: { kind: "cite" | "decline" | "missed"; text: string } | null;
  answer: string; rule: string;
};

const ruleName = (r: ReturnType<typeof ruleFor> | null) => (r === "budget" ? "Budget proposal" : r === "chapter" ? "Chapter rule" : "No rule yet");
const blankView = (blank: string): View => ({ sheet: { blank }, sticky: null, stamp: null, answer: `<p class="ans small">${esc(blank)}</p>`, rule: "" });

function viewFor(): View {
  const text = st.q ? st.q.q : st.own.text;
  if (st.pending) return blankView("Reading the question…");
  if (!text) return blankView("Type a question. The desk cites a clause or declines.");
  if (st.mode === "search" && itemOf(st.q?.item ?? null)) return searchOnlyView(st.q!, itemOf(st.q!.item)!);

  // The tour, the example questions and the visitor's own question all take this one path.
  const v = decide(ix, desk, text, st.bar, st.q ? null : st.own.pick);
  if (v.kind === "decline") {
    const c = v.closest;
    return {
      sheet: !c ? { blank: "No passage uses a word from this question." }
        : { id: c.p.id, sents: [], faded: true, cap: v.broad ? caption(c.p, "one of many matches") : `Closest: ${caption(c.p, `${pct(c.strength)} match`)}` },
      sticky: null,
      stamp: { kind: "decline", text: "Declined" },
      answer: `<p class="ans-year">Declined</p><p class="ans">${v.broad ? "That is too little to go on. Name what you are asking about, such as a form, a credit or a date."
        : `No clause in the ${corpus.pages.length} pages this desk reads covers this well enough to cite${c ? ` (best match ${pct(c.strength)}, bar ${pct(st.bar)})` : ""}.`}</p>`,
      rule: "No clause cited",
    };
  }

  const p = v.hit.p, found = st.mode === "desk" ? v.budget[0] ?? null : null;
  const cited = p.sentences[v.sentence];
  const proposal = found && proposalFor(found.item, `${text} ${cited} ${p.section}`);
  const rule = found && ruleFor(found.item, st.year);
  // The short written answer was written from a named clause, so it only shows when the engine cites that clause.
  const written = st.q?.answer && found?.item.id === st.q.item && found.item.chapter.some((c) => c.passage === p.id) ? st.q.answer : null;
  const budget = found && proposal ? `<p class="ans small">Budget 2026: ${esc(found.item.title)}. ${esc(yearLine(found.item, st.year))}.</p>` : "";
  const cites = `<p class="cites">Cites <button type="button" data-cite="chapter" class="${st.showBudget ? "" : "on"}">${esc(pageLabel(p))}</button>` +
    (proposal && proposal.passage !== p.id ? ` <button type="button" data-cite="budget" class="${st.showBudget ? "on" : ""}">Budget · p. ${proposal.page}</button>` : "") + `</p>`;
  return {
    sheet: st.showBudget && proposal
      ? { id: proposal.passage, sents: proposal.sentences, cap: caption(P(proposal.passage), P(proposal.passage).section) }
      : { id: p.id, sents: [v.sentence], cap: caption(p, `${pct(v.hit.strength)} match`) },
    // No note on top of a passage that is already the budget's own proposal.
    sticky: found && proposal && proposal.passage !== p.id ? { item: found.item, pin: proposal, why: `Budget check matched “${found.term}”` } : null,
    stamp: { kind: "cite", text: "Cited" },
    answer: (written ? `<p class="ans-year">For ${st.year}:</p><p class="ans">${esc(rule === "budget" ? written.after : written.before)}</p>`
      : `<p class="ans-year">EY's guide says:</p><p class="ans quote">“${esc(cited)}”</p>` +
        (st.mode === "search" ? `<p class="ans small">Budget check is off.</p>` : budget || `<p class="ans small">No Budget 2026 item on pages 8 to 12 uses these words.</p>`)) + cites,
    rule: found ? ruleName(rule) : "Chapter rule",
  };
}

const slip = (x: { page: number; n: number; is: string }, i = 0) =>
  `<span class="slip ${x.is === "budget" ? "y" : x.is === "chapter" ? "b" : ""}" style="--i:${i}">p. ${x.page}${x.n > 1 ? ` ×${x.n}` : ""}</span>`;

function searchOnlyView(q: Question, item: Item): View {
  const r = pasted(ix, desk, q, 3);
  const shown = (r.chapterHit ?? r.top[0]).p, page = item.feature[0].page;
  const rule = ruleFor(item, st.year);
  const missed = !r.changeIn && rule === "budget";
  const where = !r.budgetHit ? `Page ${page}, where the budget changes this, is not among them.`
    : r.changeIn ? `Page ${page} is among them, with the budget's change.`
    : `Page ${page} is among them, but only its paragraph on today's rule. The change itself was not pasted.`;
  return {
    sheet: { id: shown.id, sents: [bestSentence(ix, shown, q.q)], cap: caption(shown, "pasted by the search") },
    sticky: null,
    stamp: missed ? { kind: "missed", text: "Missed the change" } : { kind: "cite", text: r.changeIn ? "Change pasted" : "Today's rule only" },
    answer: `<p class="ans-year">3 passages pasted, from:</p><p class="slips-inline">${r.pages.map((x) => slip(x)).join("")}</p><p class="ans small">${where}${
      !r.changeIn && rule === "chapter" ? ` For ${st.year} the chapter's rule still holds.` : ""}</p>`,
    rule: ruleName(rule),
  };
}

let lastSig = "";
function render(animate = !reduced) {
  const v = viewFor();
  const sig = JSON.stringify([v.sheet, v.sticky?.item.id, v.stamp]);
  const fresh = animate && sig !== lastSig;
  lastSig = sig;
  const box = $("clip");
  if ("blank" in v.sheet) {
    box.className = "clip blank"; box.style.width = box.style.height = "";
    box.innerHTML = `<p>${esc(v.sheet.blank)}</p>`;
    $("sheetCap").textContent = "";
  } else {
    box.classList.remove("blank");
    clip(box, v.sheet.id, v.sheet.sents, { faded: v.sheet.faded, animate: fresh });
    $("sheetCap").textContent = v.sheet.cap;
  }
  const sticky = $("sticky");
  if (v.sticky) {
    const it = v.sticky.item, r = ruleFor(it, st.year);
    sticky.innerHTML = `<b>Budget 2026 · p. ${v.sticky.pin.page}</b><span class="stk-q">“${esc(pinText(v.sticky.pin))}”</span>
      <span class="stk-y ${r === "budget" ? "on" : ""}">${esc(yearLine(it, st.year))}</span><span class="stk-why">${esc(v.sticky.why)}</span>`;
    sticky.className = `sticky show${fresh ? " land" : ""}${r === "chapter" ? " later" : ""}`;
  } else { sticky.className = "sticky"; sticky.innerHTML = ""; }
  const stamp = $("stamp");
  stamp.textContent = v.stamp?.text ?? "";
  stamp.className = v.stamp ? `stamp ${v.stamp.kind}${fresh ? " thump" : ""}` : "stamp";
  stamp.hidden = !v.stamp;
  $("answer").innerHTML = v.answer;
  $("calYear").textContent = String(st.year);
  $("calRule").textContent = v.rule;
  for (const b of $("years").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.y) === st.year));
  for (const b of $("modes").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.mode === st.mode));
  for (const b of $("qchips").querySelectorAll("button")) b.setAttribute("aria-pressed", String(st.q?.id === b.dataset.q));
  if (!st.q) $("sugs").innerHTML = suggestions();
}

function flipCalendar() {
  const c = $("calendar");
  c.classList.remove("flip"); void c.offsetWidth; if (!reduced) c.classList.add("flip");
}

// ---------- controls ----------
$("years").innerHTML = YEARS.map((y) => `<button type="button" data-y="${y}">${y}</button>`).join("");
$("qchips").innerHTML = desk.questions.map((q) => `<button type="button" data-q="${q.id}">${esc(q.chip)}</button>`).join("");

$("years").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  stopTour(); st.year = Number(b.dataset.y); flipCalendar(); render();
});
$("modes").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  stopTour(); st.mode = b.dataset.mode as State["mode"]; st.showBudget = false; render();
});
$("qchips").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  stopTour(); pickQuestion(desk.questions.find((q) => q.id === b.dataset.q)!, false);
});
$("answer").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button[data-cite]") as HTMLElement | null; if (!b) return;
  stopTour(); st.showBudget = b.dataset.cite === "budget"; render();
});

function pickQuestion(q: Question, typed: boolean) {
  st.q = q; st.showBudget = false;
  $("ownForm").hidden = true;
  const item = itemOf(q.item);
  if (st.touring && item?.from) { st.year = item.from; flipCalendar(); }
  clearInterval(typer);
  if (!typed || reduced) { $("askText").textContent = q.q; st.pending = false; render(); return; }
  // While the question is being typed the sheet is blank, so the last answer never sits under the next question.
  st.pending = true; render(false);
  const el = $("askText");
  let i = 0; el.textContent = "";
  el.classList.add("typing");
  typer = window.setInterval(() => {
    el.textContent = q.q.slice(0, ++i);
    if (i >= q.q.length) { clearInterval(typer); el.classList.remove("typing"); st.pending = false; render(); }
  }, 28);
}

let typer = 0;

// ---------- the tour ----------
let tourTimer = 0, tourAt = 0;
function tourStep() {
  if (!st.touring) return;
  pickQuestion(desk.questions[tourAt % desk.questions.length], true);
  tourAt++;
  tourTimer = window.setTimeout(tourStep, 8200);
}
function stopTour() {
  if (!st.touring) return;
  st.touring = false; clearTimeout(tourTimer); clearInterval(typer);
  $("askText").classList.remove("typing");
  if (st.q) $("askText").textContent = st.q.q;
  if (st.pending) { st.pending = false; render(false); }
  $("pause").textContent = "▶ Play tour";
}
$("pause").addEventListener("click", () => {
  if (st.touring) { stopTour(); return; }
  st.touring = true; st.mode = "desk";
  $("pause").textContent = "❚❚ Pause tour";
  tourAt = Math.max(0, desk.questions.findIndex((q) => q.id === st.q?.id) + 1); tourStep();
});

// ---------- your own question ----------
const ownInput = $<HTMLInputElement>("ownInput");
function openOwn() {
  stopTour(); clearTimeout(debounce);
  st.q = null; st.own = { text: "", pick: null }; st.pending = false; st.showBudget = false;
  $("ownForm").hidden = false; $("askText").textContent = "Your question…"; ownInput.value = "";
  render(false); ownInput.focus();
}
$("ownBtn").addEventListener("click", openOwn);
$("askText").addEventListener("click", openOwn);
let debounce = 0;
/** Every edit clears the last result at once; the new one lands when typing pauses. */
ownInput.addEventListener("input", () => {
  clearTimeout(debounce);
  st.own = { text: ownInput.value.trim(), pick: null }; st.showBudget = false;
  st.pending = !!st.own.text;
  $("askText").textContent = st.own.text || "Your question…";
  render(false);
  if (st.pending) debounce = window.setTimeout(settle, 250);
});
function settle() { clearTimeout(debounce); if (st.pending) { st.pending = false; render(); } }
$("ownForm").addEventListener("submit", (e) => { e.preventDefault(); settle(); });

/** The passages the desk weighed for the visitor's question. The one it cites is marked. */
function suggestions(): string {
  if (!st.own.text) return `<p class="fine">Type a question about filing, instalments, credits, students, foreign property…</p>`;
  if (st.pending) return "";
  const hits = shortlist(ix, st.own.text, st.bar);
  if (!hits.length) return `<p class="fine">No passage shares a word with that, so the desk declines.</p>`;
  const v = decide(ix, desk, st.own.text, st.bar, st.own.pick);
  return hits.map((h) => {
    const weak = h.strength < st.bar, on = v.kind === "cite" && v.hit.p.id === h.p.id;
    const s = h.p.sentences[bestSentence(ix, h.p, st.own.text)];
    return `<button type="button" class="sug ${on ? "on" : ""} ${weak ? "weak" : ""}" aria-pressed="${on}" data-p="${h.p.id}">
      <span class="sug-where">${esc(caption(h.p, h.p.section))}</span>
      <span class="sug-text">${esc(s.length > 120 ? s.slice(0, 120).trimEnd() + "…" : s)}</span>
      <span class="meter"><i style="width:${pct(h.strength)}"></i></span><span class="sug-pct">${pct(h.strength)}${weak ? " · below the bar" : ""}</span></button>`;
  }).join("");
}
$("sugs").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button[data-p]") as HTMLElement | null; if (!b) return;
  st.own.pick = b.dataset.p!; st.showBudget = false; render();
  $("sheet").scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
});
$("bar").addEventListener("input", () => {
  st.bar = Number($<HTMLInputElement>("bar").value) / 100;
  $("barOut").textContent = pct(st.bar);
  render(false);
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
$("tabs").innerHTML = desk.items.map((it) => `<button type="button" role="tab" data-item="${it.id}">${icon(it.icon)}<span>${esc(it.title)}</span></button>`).join("");
$("tabs").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  tabSel = b.dataset.item!; renderPair(true);
});
function renderPair(animate = false) {
  const it = itemOf(tabSel)!;
  for (const b of $("tabs").querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.item === tabSel));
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

// ---------- section: how many passages to paste ----------
const keyed = desk.questions.filter((q) => q.item);
function renderSlips() {
  const k = st.k;
  $("kOut").textContent = String(k);
  let onPage = 0, withChange = 0, checked = 0;
  $("slips").innerHTML = keyed.map((q) => {
    const item = itemOf(q.item)!;
    const r = pasted(ix, desk, q, k);
    const viaCheck = r.top.some((h) => budgetCheck(desk, h.p).some((b) => b.item.id === item.id));
    if (r.budgetHit) onPage++;
    if (r.changeIn) withChange++;
    if (r.changeIn || viaCheck) checked++;
    const res = r.changeIn ? "Change pasted" : r.budgetHit ? "Right page, today's rule only" : "Budget page not pasted";
    return `<div class="row ${r.changeIn ? "ok" : "miss"}"><span class="rq">${icon(item.icon)}${esc(q.chip)}</span><span class="stack">${r.pages.map(slip).join("")}</span>
      <span class="res">${res}</span></div>`;
  }).join("");
  const n = keyed.length;
  $("pasteLede").textContent = `Paste ${k} passage${k > 1 ? "s" : ""} and ${onPage} of ${n} questions get the budget page, but only ${withChange} of ${n} get the passage that states the change. With the budget check, ${checked} of ${n} do.`;
}
$("k").addEventListener("input", () => { st.k = Number($<HTMLInputElement>("k").value); renderSlips(); });

// ---------- section: the error check ----------
const report = runCheck(ix, desk, check);
const LOOK: Record<Outcome, [string, string]> = { right: ["✓", "Right"], declined: ["–", "Declined, but the pages answer it"], wrong: ["✕", "Wrong"] };
$("checkCall").textContent = { scale: "Scale", iterate: "Iterate", stop: "Stop" }[report.call];
$("checkCall").className = `call ${report.call}`;
$("nCheck").textContent = String(report.rows.length);
$("checkRule").textContent = `${check.rule[report.call]} Here ${report.wrong} of ${report.rows.length} were.`;
$("checkCounts").innerHTML = ([["right", report.citedRight, `of ${report.answerable} cited right`],
  ["right", report.declinedRight, `of ${report.rows.length - report.answerable} rightly declined`],
  ["declined", report.declined, "declined by mistake"], ["wrong", report.wrong, "wrong"]] as const)
  .map(([o, n, t]) => `<span class="count ${o}"><b>${n}</b> ${t}</span>`).join("");
$("checkTiles").innerHTML = report.rows.map((r, i) => `<button type="button" class="tile ${r.outcome}" data-i="${i}" aria-label="${esc(`${r.q} ${LOOK[r.outcome][1]}`)}">${LOOK[r.outcome][0]}</button>`).join("");
function showRow(i: number) {
  const r = report.rows[i];
  for (const b of $("checkTiles").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.i) === i));
  $("checkRow").innerHTML = `<p class="ans">${esc(r.q)}</p>
    <p><b class="tag ${r.outcome}">${LOOK[r.outcome][1]}</b> ${r.page === null ? "The desk declined." : `The desk cited p. ${r.page}: “${esc(r.text)}”`}</p>
    <p class="meta">${r.right.length ? `Expected: ${r.right.map((x) => `p. ${x.page}, “${esc(x.has)}”`).join(" or ")}` : "Expected: decline. These pages do not answer it."}</p>`;
}
$("checkTiles").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button"); if (b) showRow(Number(b.dataset.i));
});
showRow(Math.max(0, report.rows.findIndex((r) => r.outcome === "wrong")));

// ---------- start ----------
let lastW = 0;
new ResizeObserver(() => {
  const w = $("sheet").clientWidth;
  if (w === lastW) return;
  if (lastW) { render(false); renderPair(); }
  lastW = w;
}).observe($("sheet"));
renderPair(); renderSlips();
if (st.touring) tourStep();
else { $("askText").textContent = st.q!.q; render(false); $("pause").textContent = "▶ Play tour"; }
