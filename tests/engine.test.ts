import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bestSentence, budgetCheck, budgetFor, buildIndex, decide, firstPublished, isPointer, judge, proposalFor, readSaved, ruleFor, score, search, strictest, tokens, wordSearch } from "../src/engine.ts";
import { extra, fillNumbers } from "../pipeline/numbers.ts";
import { fresh, typed, typedCounts } from "./typed.ts";
import { asked, library, hidden, matchCounts, phrasings, visitor, visitorCounts } from "./phrasings.ts";
import { buildLibrary, closest, match, suggest, yearsNamed } from "../src/match.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), "utf8"));
const corpus = read("corpus.json"), desk = read("desk.json"), clips = read("clips.json"), check = read("check.json"), saved = read("claude.json");
const source = readFileSync(new URL("../index.html", import.meta.url), "utf8"), readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const html = fillNumbers(source).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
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

test("the corrected wheelchair answer moves the word search by one, and leaves Claude alone", () => {
  const old = firstPublished(check), first = score(old, word.rows.map((r) => r.reply));
  assert.deepEqual(counts(first), [11, 5, 2, 6, "stop"], "as first published");
  assert.deepEqual(counts(word), [10, 5, 2, 7, "stop"], "corrected");
  assert.deepEqual(word.rows.filter((r, i) => r.outcome !== first.rows[i].outcome).map((r) => r.q), ["Can I claim a wheelchair as a medical expense?"]);
  for (const r of saved.runs) {
    const replies = r.check.map((a: any) => readSaved(ix, a));
    assert.deepEqual(score(old, replies).rows.map((x) => x.outcome), score(check, replies).rows.map((x) => x.outcome));
  }
  const { right } = check.questions.find((x: any) => x.corrected), cite = (id: string) => ({ kind: "cite" as const, p: P(id), sentences: [0], quote: "" });
  assert.equal(judge(right, cite("p133-13")), "right", "the guide's own entry");
  for (const id of ["p133-5", "p133-8"]) assert.equal(judge(right, cite(id)), "wrong", P(id).text);
});

test("the site's copies match the pipeline's files", () => {
  const from = (f: string) => JSON.parse(readFileSync(new URL(`../pipeline/${f}`, import.meta.url), "utf8"));
  assert.deepEqual(check, from("check.json"));
  assert.deepEqual(desk.questions, from("desk.json").questions);
});

test("short answers state the conditions the visitor did not give", () => {
  const says = (id: string) => desk.questions.find((q: any) => q.id === id).answer;
  for (const a of Object.values(says("q-instalments")) as string[]) assert.match(a, /if you live outside Québec.*For Québec residents/);
  assert.match(says("q-t1135").before, /mainly for rental income.*CDN\$100,000/);
  assert.match(says("q-t1135").after, /all your foreign property together cost CDN\$200,000 or less.*US\$150,000 could be over/);
  for (const a of Object.values(says("q-deadline")) as string[]) assert.match(a, /of the following year/);
  for (const a of Object.values(says("q-moving")) as string[]) assert.match(a, /^Possibly, against taxable scholarships or grants.*full-time student.*40 km closer/);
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

test("the page says how many passages Claude read: up to 8, and fewer for two questions", () => {
  for (const r of saved.runs) {
    assert.ok([...r.check, ...r.examples].every((a: any) => a.shown.length >= 1 && a.shown.length <= 8));
    assert.deepEqual(r.check.filter((a: any) => a.shown.length < 8).map((a: any) => a.shown.length), [1, 3]);
  }
  assert.match(html, /passages Claude reads, up to 8\..*Search finds up to 8 passages/);
  assert.match(readme, /up to 8 passages for each question.*1 for the CPP question and 3 for the vet bills/);
});

test("the numbers written into the page are the measured ones", () => {
  for (const r of [word, claude[0]]) assert.ok(html.includes(`${r.citedRight} of ${r.answerable} cited right, ${r.declinedRight} of ${check.questions.length - r.answerable} rightly declined, ${r.wrong} wrong. Also declined ${r.declined} that the guide does answer.`));
  assert.ok(html.includes("Word search was first published at 11 of 18 right, 6 wrong. I corrected one expected answer (wheelchair) on December 26, 2026, after the results were known."));
  assert.doesNotMatch(source, /\d+ of \d+ (cited|rightly)|\d+ wrong</, "no score is typed into the page by hand");
  const row = (name: string, r: any) => `| ${name} | ${r.citedRight} of 18 | ${r.declinedRight} of 6 | ${r.declined} | ${r.wrong} | **${r.call[0].toUpperCase()}${r.call.slice(1)}** |`;
  for (const line of [row("Word search (baseline), corrected", word), row("Word search (baseline), as first published", score(firstPublished(check), word.rows.map((r) => r.reply))),
    ...claude.map((r: any, i: number) => row(`Claude Opus 5.6, run ${i + 1}`, r))]) assert.ok(readme.includes(line), line);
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

test("48 fresh typed questions: the measured result the README keeps", () => {
  const n = typedCounts();
  assert.deepEqual(n, { asked: 48, shown: 11, wrong: 3, missed: 24 });
  for (const [label, count] of [["Sentence shown, right", n.shown - n.wrong], ["Sentence shown, wrong", n.wrong], ["Rightly declined", n.asked - n.shown - n.missed], ["Declined, but the pages answer it", n.missed]]) assert.ok(readme.includes(`| ${label} | ${count} |`), String(label));
});

test("the older, looser bar gets as many of the 48 wrong as the README says", () => {
  const wrong = fresh.filter(({ q, right }) => judge(right, wordSearch(ix, q)) === "wrong").length;
  assert.equal(wrong, 21);
  assert.ok(readme.includes(`the older, looser bar gets ${wrong} of ${fresh.length} wrong`));
});

// ---------- the extra questions and the question box ----------
const more = read("more.json"), review = read("review.json"), run1 = saved.runs[0];
const replies = [...run1.check, ...run1.examples, ...more.answers];

test("the extra questions are the committed ones, run once each the same way, and apart from the check", () => {
  assert.deepEqual(more.answers.map((a: any) => a.q), JSON.parse(readFileSync(new URL("../pipeline/more.json", import.meta.url), "utf8")));
  assert.deepEqual([more.model, more.effort, more.prompt], [saved.model, saved.effort, saved.prompt]);
  assert.ok(more.calls <= 120);
  for (const a of more.answers) assert.deepEqual(a.shown, search(ix, a.q, 8).map((h) => h.p.id), a.q);
  assert.equal(new Set(replies.map((a) => a.q)).size, replies.length, "no question is in two sets");
  assert.equal(check.questions.length, 24);
});

test("the counts on the page and in the README are the measured ones", () => {
  assert.deepEqual(extra, { asked: 115, quoted: 83, declined: 32, rejected: 0, hidden: 3, missed: 13 });
  assert.ok(html.includes("115 more were run once, on December 26, 2026. Claude quoted the guide for 83 and declined 32. 0 quotes failed the check."));
  assert.ok(html.includes("3 quotes are real but do not answer") && html.includes("13 declines were misses") && html.includes("never count toward the scores"));
  for (const [label, count] of [["Quoted, and the quote answers", extra.quoted - extra.hidden], ["Quoted, but the quote does not answer. Not offered", extra.hidden], ["Quote rejected by the code", extra.rejected], ["Rightly declined", extra.declined - extra.missed], ["Declined, but these pages answer it", extra.missed]]) assert.ok(readme.includes(`| ${label} | ${count} |`), String(label));
});

test("the review of each reply holds up against the data", () => {
  for (const r of review) {
    const a = replies.find((x) => x.q === r.q), reply = readSaved(ix, a);
    assert.equal(reply.kind, r.missed || r.see ? "decline" : "cite", r.q);
    if (r.missed) assert.ok(!a.shown.includes(r.missed.passage), `${r.q}: Claude was never shown the passage`);
    for (const pin of [r.missed, r.note]) if (pin) {
      assert.ok(pin.sentences.map((i: number) => P(pin.passage).sentences[i]).join(" ").replace(/’/g, "'").includes(pin.quote.replace(/’/g, "'")), r.q);
      if (pin === r.missed) assert.ok(clips[pin.passage], `${pin.passage} has a cut-out`);   // a note is shown as text
    }
    if (r.changes) assert.ok(item(r.changes) && isBudget(r.note.page) && reply.kind === "cite" && reply.p.page > 0, r.q);
    if (r.proposal && reply.kind === "cite") assert.ok(isBudget(reply.p.page) || reply.p.page === 56, r.q);
  }
  // A quote from the budget's own pages is marked as a proposal, unless the sentence states today's rule.
  for (const a of replies.filter((x) => !run1.examples.includes(x))) {
    const reply = readSaved(ix, a), r = review.find((x: any) => x.q === a.q);
    if (reply.kind !== "cite") continue;
    if (!r?.hide) assert.ok(clips[reply.p.id], `${reply.p.id} has a cut-out`);
    if (/propos|2026 federal budget/i.test(reply.quote)) assert.ok(r?.proposal, `${a.q} is a proposal`);
  }
});
const isBudget = (page: number) => page >= 8 && page <= 12;

test("150 phrasings: none gets another question's answer, and the counts are the published ones", () => {
  const sets = Object.values(phrasings).map(matchCounts), sum = (k: "asked" | "right" | "listed" | "refused" | "wrong") => sets.reduce((t, x) => t + x.n[k], 0);
  assert.deepEqual(sets.flatMap((x) => x.notes.filter((n) => n.startsWith("wrong"))), []);
  const all = [sum("asked"), sum("right"), sum("listed"), sum("refused"), sum("wrong")];
  assert.ok(readme.includes(`| Rule as it stands, all three sets | ${all.join(" | ")} |`), all.join(" | "));
  // Where a saved question fits but the words were not close enough, it is in the list to pick from.
  for (const { q, want } of Object.values(phrasings).flat()) if (want.length && match(library, q) === null) assert.ok(suggest(library, q).some((i) => want.includes(asked[i])), q);
});

test("no saved question is mistaken for another, and each finds itself", () => {
  asked.forEach((q, i) => {
    assert.equal(match(library, q), i);
    assert.equal(match(library, `  ${q.toUpperCase()} `), i);
    assert.equal(match(buildLibrary(asked.filter((_, j) => j !== i)), q), null, q);
  });
});

test("a word that matters is never skipped: numbers, years, places and long text", () => {
  for (const q of ["How much child care can I deduct for a 5-year-old?", "When is my personal tax return due in 2031?", "How much is the lifetime capital gains exemption in Alberta?", "tfsa", "",
    `${"How much is the adoption credit? ".repeat(80)}And my zeppelin?`]) assert.equal(match(library, q), null, q.slice(0, 60));
  assert.equal(asked[match(library, "do i pay tax on bitcon?")!], "Do I pay tax on bitcoin?", "one slip of the finger is forgiven");
});

test("120 visitor phrasings: the published counts for the rule as it stands, and never a wrong answer opened", () => {
  const { first, second, third } = visitor;
  for (const [name, set] of [["Set A", first], ["Set B", second], ["Set C", third]] as const) {
    const { n } = visitorCounts(set);
    assert.equal(n.openedWrong + n.uncoveredOpened, 0);
    const row = `| ${name}, rule as it stands | ${n.opened + n.oneTap} | ${n.wrongOnly} | ${n.nothing} | ${n.uncoveredNothing} | ${n.uncoveredCards} |`;
    assert.ok(readme.includes(row), row);
  }
});

const opens = (q: string) => { const i = match(library, q); return i === null ? null : asked[i]; };
const cardsFor = (q: string) => closest(library, q, hidden).map((i) => asked[i]);

test("a tax year is read as a year, and an answer that does not cover it never opens", () => {
  assert.deepEqual(yearsNamed("When is my 2026 tax return due?").years, [2026]);
  for (const q of ["Is Budget 2026 changing the deadline?", "the 2026 federal budget", "the 2026-27 guide", "I owe $2,026", "$2027"]) assert.deepEqual(yearsNamed(q).years, [], q);
  for (const y of [2026, 2027, 2028]) assert.equal(opens(`When is my ${y} tax return due?`), "When is my personal tax return due?");
  assert.equal(opens("When are my 2026 taxes due?"), "When is my personal tax return due?");
  assert.equal(opens("tax deadline 2026"), "When is my personal tax return due?");
  assert.equal(opens("How much is the first-time home buyers' tax credit in 2026?"), "How much is the first-time home buyers' tax credit?");
  for (const q of ["When is my 2025 tax return due?", "When is my tax return due in 2031?", "When is my tax return due in 2026 and 2027?", "How much is the first-time home buyers' tax credit in 2028?", "What is the TFSA contribution limit for 2027?",
    "What does the 2026 budget change for commission employees in 2026?", "What happens if I underestimate my 2026 instalments?"]) assert.equal(opens(q), null, q);
});

test("words that narrow the question are never thrown away when an answer opens", () => {
  assert.equal(opens("How much is the Canada caregiver credit?"), "How much is the Canada caregiver credit?");
  for (const place of ["federal", "provincial", "combined", "Ontario", "Alberta", "British Columbia", "Québec", "Yukon", "Nunavut", "PEI"]) {
    assert.equal(opens(`How much is the ${place} caregiver credit?`), null, place);
    assert.equal(opens(`How much is the caregiver credit in ${place}?`), null, place);
  }
  assert.ok(cardsFor("How much is the federal caregiver credit?").includes("How much is the Canada caregiver credit?"));
  for (const q of ["How much can I claim for medical expenses?", "What is the corporate tax rate?", "How much of a car lease can I deduct each year?", "What is the FHSA contribution limit?", "Do I have to pay quarterly tax on bitcoin?", "What is the deadline for the adoption credit?",
    "What is the limit on tuition?", "How much do I owe for child support?", "Does any state charge state income tax?"]) assert.equal(opens(q), null, q);
});

test("fair questions the reviewers saw dead-end now get the right card or answer", () => {
  for (const [q, want] of [["do i need to pay quarterly tax if i owe 4000", "I'll owe about $5,000 when I file. Do I have to pay tax instalments?"], ["I live in Montreal, do I need to pay quarterly", "How much tax can I owe in Québec before I have to pay instalments?"],
    ["bought my first house, any credit?", "How much is the first-time home buyers' tax credit?"], ["how long should I keep receipts", "How long do I have to keep my tax records?"]]) assert.ok(opens(q) === want || cardsFor(q).includes(want), `${q}: ${opens(q)} ${cardsFor(q)}`);
});

test("one shared common word is not a reason for a card", () => {
  for (const q of ["OAS clawback threshold", "la date limite de production", "can I deduct parking", "what's my marginal rate", "can i deduct my cell phone bill", "do I need an accountant"]) assert.deepEqual([opens(q), cardsFor(q)], [null, []], q);
});

test("each budget note says only what the proposal does, in a whole clause", () => {
  assert.doesNotMatch(readFileSync(new URL("../src/main.ts", import.meta.url), "utf8"), /would replace the marked rule/);
  for (const r of review.filter((x: any) => x.changes)) {
    const words = r.note.sentences.map((i: number) => P(r.note.passage).sentences[i]).join(" ");
    assert.doesNotMatch(words, /:$/, `${r.q}: the note stops in the middle`);
    // The flat amounts share one line, and the objection rule has no start year. Every other change is spelled out.
    if (r.changes !== "flat" && r.changes !== "objections") assert.match(r.effect, /^(The marked words are the rule\. )?The yellow note would .*if passed/, r.q);
    for (const n of r.effect?.match(/\$\d[\d,]*\d|(?:May|June) \d+/g) ?? []) assert.ok(words.includes(n) || P(readSaved(ix, replies.find((a) => a.q === r.q)).kind === "cite" ? (readSaved(ix, replies.find((a) => a.q === r.q)) as any).p.id : "").text.includes(n), `${r.q}: ${n}`);
  }
  assert.match(review.find((r: any) => r.q === "Do I need receipts to claim medical expenses?").effect, /only ease prescription paperwork for some expenses/);
  for (const r of review.filter((x: any) => x.see)) assert.ok(r.see.includes(`See p. ${r.seen.page}.`) && isBudget(r.seen.page), r.q);
  for (const r of review.filter((x: any) => /Growth Incentive/.test(x.q))) assert.match(r.proposal.label, /before 2037/);
});

test("the README is plain about how close the commit was to the run", () => {
  assert.match(readme, /The commit is only two seconds before the run started, so the history does not prove the order of the work\./);
});

test("the stamps, on the page and on white, have a contrast of at least 4.5", () => {
  const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8"), colour = (name: string) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))![1];
  const light = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((t, x, i) => t + x * [0.2126, 0.7152, 0.0722][i], 0);
  for (const stamp of ["coral", "green"]) for (const paper of [colour("bg"), "#ffffff"]) assert.ok((light(paper) + 0.05) / (light(colour(stamp)) + 0.05) >= 4.5, `${stamp} on ${paper}`);
});
