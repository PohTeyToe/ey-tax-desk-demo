import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bestSentence, budgetCheck, budgetFor, buildIndex, decide, isPointer, judge, proposalFor, readSaved, ruleFor, score, search, strictest, tokens, typed, wordSearch } from "../src/engine.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), "utf8"));
const corpus = read("corpus.json"), desk = read("desk.json"), clips = read("clips.json"), check = read("check.json"), saved = read("claude.json");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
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

test("the gym and lottery questions are declined by the word search", () => {
  assert.equal(decide(ix, "Can I deduct my gym membership?").kind, "decline");
  assert.equal(decide(ix, "Do I owe tax on lottery winnings?").kind, "decline");
  assert.equal(decide(ix, "").kind, "decline");
});

test("a fair question is cited and the budget check finds its item", () => {
  const v = decide(ix, "How much is the adoption credit?");
  assert.equal(v.kind, "cite");
  if (v.kind === "cite") {
    assert.equal(v.hit.p.page, 101);
    assert.equal(budgetFor(desk, "How much is the adoption credit?", v.hit.p, v.hit.p.sentences[v.sentence])[0].item.id, "flat");
  }
});

test("search skips footnotes and headings", () => {
  for (const q of desk.questions) for (const h of search(ix, q.q, 8)) assert.ok(!["footnote", "heading"].includes(h.p.kind));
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
  assert.equal(decide(ix, q).kind, "decline");
  for (const h of search(ix, q, 50)) assert.ok(!isPointer(h.p.sentences[bestSentence(ix, h.p, q)]), h.p.id);
});

test("a section title alone never counts toward the match", () => {
  // p126-2 sits under a title with "deductions" in it and does not use the word itself.
  assert.match(P("p126-2").section, /deductions/);
  assert.equal(search(ix, "deductions", 400).find((h) => h.p.id === "p126-2")?.strength ?? 0, 0);
});

test("one word is too little to cite on", () => {
  for (const q of ["tax", "When do I file?"]) assert.equal(decide(ix, q).kind, "decline", q);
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

test("spelling and wording around the instalment question reach the same page", () => {
  for (const q of ["Do I have to pay installments?", "Do I have to pay tax instalments?", "Must I pay instalments?", desk.questions[0].q]) {
    const v = decide(ix, q);
    assert.equal(v.kind === "cite" && v.hit.p.id, "p202-7", q);
  }
});

const word = score(check, check.questions.map((x: any) => wordSearch(ix, x.q)));
const claude = saved.runs.map((r: any) => score(check, r.check.map((a: any) => readSaved(ix, a))));
const counts = (r: any) => [r.citedRight, r.declinedRight, r.declined, r.wrong, r.call];

test("the baseline still scores what it scored before Claude was tried", () => {
  assert.deepEqual(counts(word), [11, 5, 2, 6, "stop"]);
});

test("Claude's saved runs answer the published questions, in order, and score what the page says", () => {
  assert.equal(saved.model, "claude-opus-5-6");
  assert.equal(saved.runs.length, 3);
  for (const r of saved.runs) {
    assert.deepEqual(r.check.map((a: any) => a.q), check.questions.map((x: any) => x.q));
    assert.deepEqual(r.examples.map((a: any) => a.q), desk.questions.map((x: any) => x.q));
    for (const a of [...r.check, ...r.examples]) assert.deepEqual(a.shown, search(ix, a.q, 8).map((h) => h.p.id), a.q);
  }
  for (const r of claude) assert.deepEqual(counts(r), [16, 6, 2, 0, "scale"]);
  assert.equal(strictest(claude.map((r: any) => r.call)), "scale");
  assert.equal(saved.prompt, readFileSync(new URL("../pipeline/prompt.md", import.meta.url), "utf8"));
});

test("the numbers written into the page are the measured ones", () => {
  for (const r of [word, claude[0]]) assert.ok(html.includes(`${r.citedRight} of ${r.answerable} cited right, ${r.declinedRight} of ${check.questions.length - r.answerable} rightly declined, ${r.wrong} wrong`));
  assert.ok(html.includes(new Date(`${saved.date}T12:00`).toLocaleDateString("en-US", { dateStyle: "long" })));
});

test("a quote is accepted only word for word, from a passage Claude was shown", () => {
  const a = saved.runs[0].check[0], good = JSON.parse(a.raw), read1 = (o: unknown, raw = JSON.stringify(o)) => readSaved(ix, { ...a, raw });
  assert.equal(read1(good).kind, "cite");
  assert.equal(read1({ ...good, quote: good.quote.replace("$8,000", "$9,000") }).kind, "rejected");
  assert.equal(read1({ ...good, passage: "p12-2", quote: "The proposed thresholds would be indexed to inflation" }).kind, "rejected");
  assert.equal(read1({ ...good, quote: "" }).kind, "rejected");
  assert.equal(read1(null, "The limit is $8,000.").kind, "rejected");
  assert.equal(judge([], read1({ ...good, quote: "made up" })), "wrong", "a made-up quote is never a right decline");
});

test("every example leads with its own budget item", () => {
  desk.questions.forEach((q: any, i: number) => {
    const r = readSaved(ix, saved.runs[0].examples[i]);
    assert.equal(r.kind, q.item ? "cite" : "decline", q.id);
    if (r.kind === "cite") assert.equal(budgetFor(desk, q.q, r.p, r.sentences.map((n) => r.p.sentences[n]).join(" "))[0].item.id, q.item);
  });
});

test("the caregiver example is answered from page 126, with the budget change from page 9", () => {
  const i = desk.questions.findIndex((q: any) => q.id === "q-caregiver");
  for (const run of saved.runs) {
    const r = readSaved(ix, run.examples[i]);
    assert.ok(r.kind === "cite" && r.p.page === 126 && /non-refundable credit/.test(r.quote));
    if (r.kind !== "cite") return;
    const [m] = budgetFor(desk, desk.questions[i].q, r.p, r.quote);
    assert.equal(m.item.id, "caregiver");
    assert.equal(proposalFor(m.item, r.quote).page, 9);
  }
});

test("typed questions the reviewer saw answered wrongly are declined", () => {
  for (const q of ["What is the tax filing deadline for 2027?", "How much child care can I deduct for a 5 year old?", "Can I deduct my gym membership?"]) assert.equal(typed(ix, q).match, false, q);
});

test("48 fresh typed questions: the error rate the page and README state", () => {
  const fresh = JSON.parse(readFileSync(new URL("typed.json", import.meta.url), "utf8"));
  const n = { shown: 0, wrong: 0, missed: 0 };
  for (const { q, right } of fresh) {
    const t = typed(ix, q), h = t.near[0];
    const o = judge(right, t.match ? { kind: "cite", p: h.p, sentences: [h.sentence], quote: "" } : { kind: "decline", why: "" });
    if (t.match) n.shown++;
    if (o === "wrong") n.wrong++;
    if (o === "declined") n.missed++;
  }
  assert.equal(fresh.length, 48);
  assert.deepEqual(n, { shown: 11, wrong: 3, missed: 24 });
  assert.ok(html.includes(`Tested on ${fresh.length} new questions: ${n.shown} sentences shown, ${n.wrong} of them wrong. It declined ${n.missed} that these pages do answer.`));
});
