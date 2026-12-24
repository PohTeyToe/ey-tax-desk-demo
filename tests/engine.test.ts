import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BAR, bestSentence, budgetCheck, buildIndex, decide, isPointer, pasted, proposalFor, ruleFor, runCheck, search, tokens } from "../src/engine.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), "utf8"));
const corpus = read("corpus.json"), desk = read("desk.json"), clips = read("clips.json"), check = read("check.json");
const ix = buildIndex(corpus);
const P = (id: string) => ix.byId.get(id)!;
const item = (id: string) => desk.items.find((i: any) => i.id === id);

test("every pinned quote sits inside its pinned sentences, word for word", () => {
  for (const it of desk.items) for (const pin of [...it.feature, ...it.chapter, ...(it.proposals ?? []), ...(it.today ? [it.today] : [])]) {
    const text = pin.sentences.map((i: number) => P(pin.passage).sentences[i]).join(" ").replace(/’/g, "'");
    assert.ok(pin.sentences.length > 0, pin.quote);
    assert.ok(clips[pin.passage].marks.length === P(pin.passage).sentences.length, `${pin.passage} has a cut-out`);
    assert.ok(text.includes(pin.quote.replace(/’/g, "'")), `${pin.passage}: ${pin.quote}`);
  }
});

test("the headline: $3,000 on page 202, $7,500 on page 12, no chapter page cites a Budget 2026 measure", () => {
  const ins = item("instalments");
  assert.equal(ins.chapter[0].page, 202);
  assert.match(ins.chapter[0].quote, /\$3,000/);
  assert.equal(ins.feature[0].page, 12);
  assert.match(ins.feature[0].quote, /\$7,500/);
  assert.equal(ins.from, 2028);
  assert.deepEqual(corpus.source.chapter_pages_citing_budget_2026, []);
  assert.deepEqual(corpus.source.chapter_pages_linking_to_budget_news, [26]);
});

test("tax year picks the rule", () => {
  assert.equal(ruleFor(item("instalments"), 2027), "chapter");
  assert.equal(ruleFor(item("instalments"), 2028), "budget");
  assert.equal(ruleFor(item("deadline"), 2027), "budget");
  assert.equal(ruleFor(item("objections"), 2028), "unknown");
});

test("the gym and lottery questions are declined at the default bar", () => {
  assert.equal(decide(ix, desk, "Can I deduct my gym membership?", 0.4).kind, "decline");
  assert.equal(decide(ix, desk, "Do I owe tax on lottery winnings?", 0.4).kind, "decline");
  assert.equal(decide(ix, desk, "", 0.4).kind, "decline");
});

test("a fair question is cited and the budget check finds its item", () => {
  const v = decide(ix, desk, "How much is the adoption credit?", 0.4);
  assert.equal(v.kind, "cite");
  if (v.kind === "cite") {
    assert.equal(v.hit.p.page, 101);
    assert.ok(v.budget.some((b) => b.item.id === "flat"));
  }
});

test("search skips footnotes and headings", () => {
  for (const q of desk.questions) for (const h of search(ix, q.q, 8)) assert.ok(!["footnote", "heading"].includes(h.p.kind));
});

test("budget check finds the right item in the top 3 for every recorded question", () => {
  for (const q of desk.questions.filter((q: any) => q.item)) {
    const r = pasted(ix, desk, q, 3);
    const found = r.top.some((h) => budgetCheck(desk, h.p).some((b) => b.item.id === q.item));
    assert.ok(found, q.id);
  }
});

test("with 3 passages every budget page is reached, but the change itself only for 3 of 5", () => {
  const r = desk.questions.filter((q: any) => q.item).map((q: any) => pasted(ix, desk, q, 3));
  assert.equal(r.filter((x: any) => x.budgetHit).length, 5);
  assert.equal(r.filter((x: any) => x.changeIn).length, 3);
});

test("budget terms match whole words only", () => {
  const fake = { ...P(item("instalments").chapter[0].passage), section: "", text: "recommissioned" };
  assert.equal(budgetCheck(desk, fake).length, 0);
});

test("tokens drop stop words and plurals", () => {
  assert.deepEqual(tokens("Do I have to pay tax instalments?"), tokens("must pay tax instalment"));
});

test("a pointer to another chapter is never found or cited", () => {
  assert.ok(isPointer("For more information on instalments, see Chapter 17: Closing it out: tax payments and refunds."));
  const q = "For more information on instalments, see Chapter 17";
  assert.equal(decide(ix, desk, q, BAR).kind, "decline");
  for (const h of search(ix, q, 50)) assert.ok(!isPointer(h.p.sentences[bestSentence(ix, h.p, q)]), h.p.id);
});

test("a section title alone never counts toward the match", () => {
  // p126-2 sits under a title with "deductions" in it and does not use the word itself.
  assert.match(P("p126-2").section, /deductions/);
  assert.equal(search(ix, "deductions", 400).find((h) => h.p.id === "p126-2")?.strength ?? 0, 0);
});

test("one word is too little to cite on", () => {
  for (const q of ["tax", "When do I file?"]) assert.equal(decide(ix, desk, q, BAR).kind, "decline", q);
});

test("topic searches never land on EY's own note about the budget (page 8)", () => {
  for (const q of desk.questions) for (const h of search(ix, q.q, 8)) assert.ok(!/^p8-[123]$/.test(h.p.id), `${q.id}: ${h.p.id}`);
});

test("a proposal is quoted for every budget item, and by topic where one item holds several", () => {
  for (const it of desk.items) assert.match(P(it.feature[0].passage).text, /propos|budget|\$1,000 for the moving/i);
  assert.match(proposalFor(item("flat"), "adoption expenses").quote, /\$1,200 per adopted child/);
  assert.match(proposalFor(item("flat"), "moving expenses").quote, /\$1,000 for the moving/);
});

test("footnote numbers are not glued to figures", () => {
  assert.match(P("p72-13").text, /restricted to \$39,000 \(\$61,000/);
  for (const p of corpus.passages) assert.doesNotMatch(p.text, /\$\d{1,3}(,\d{3})*,\d{4,}/, p.id);
});

test("the error check counts every question once and its call follows the written rule", () => {
  const r = runCheck(ix, desk, check);
  assert.equal(r.citedRight + r.declinedRight + r.declined + r.wrong, check.questions.length);
  const expected = r.wrong / r.rows.length > 0.2 ? "stop" : r.wrong === 0 && r.citedRight / r.answerable >= 0.8 ? "scale" : "iterate";
  assert.equal(r.call, expected);
  // The result published in the README. A change to the search has to restate it.
  assert.deepEqual([r.citedRight, r.declinedRight, r.declined, r.wrong, r.call], [11, 5, 2, 6, "stop"]);
});

test("spelling and wording around the instalment question reach the same page", () => {
  for (const q of ["Do I have to pay installments?", "Do I have to pay tax instalments?", "Must I pay instalments?", desk.questions[0].q]) {
    const v = decide(ix, desk, q, BAR);
    assert.equal(v.kind === "cite" && v.hit.p.id, "p202-7", q);
  }
});
