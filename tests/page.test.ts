// The real page in jsdom. Each test covers a fault found in review.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { closeServer, openPage, sleep } from "./page.ts";
import { readFileSync } from "node:fs";
import { asked } from "./phrasings.ts";

after(closeServer);

const file = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), "utf8"));
const review = file("review");

test("typing lists saved questions word for word, and changes nothing on the desk until one is chosen", async () => {
  const page = await openPage();
  const before = page.text("asked") + page.text("table");
  page.type("child care");
  assert.equal(page.$("drop").hidden, false);
  assert.equal(page.$("askInput").getAttribute("aria-expanded"), "true");
  assert.ok(page.listed().length === 5 && page.listed().every((q) => asked.includes(q)));
  assert.equal(page.text("asked") + page.text("table"), before);
  page.type("");
  assert.equal(page.$("drop").hidden, true);
  assert.deepEqual(page.errors, []);
  page.close();
});

test("other words for a saved question show that question's own wording and say so", async () => {
  const page = await openPage();
  page.type("do canadian student loans have interest"); page.send();
  assert.equal(page.text("askedLab"), "Closest saved question. Claude was asked");
  assert.equal(page.text("askText"), "Do Canada Student Loans charge interest?");
  assert.equal(page.text("stamp"), "Quote checked");
  assert.match(page.text("status"), /Do Canada Student Loans charge interest\?.*interest was eliminated/);
  page.type("Do Canada Student Loans charge interest"); page.send();
  assert.equal(page.text("askedLab"), "Claude was asked", "the same words need no notice");
  page.close();
});

const noQuote = (page: Awaited<ReturnType<typeof openPage>>) => {
  assert.ok(page.$("table").classList.contains("choosing") && !page.$("choices").hidden, "choices take the place of the paper, the note and the year");
  assert.ok(page.$("yearPick").hidden && page.$("yearNone").hidden);
};
const cards = (page: Awaited<ReturnType<typeof openPage>>) => [...page.$("choices").querySelectorAll(".card")];

test("a near miss leads with cards to pick from, not with a refusal, and one tap opens the answer", async () => {
  const page = await openPage();
  for (const [q, right] of [["is my bursary taxable", "Is a scholarship taxed for a full-time student?"], ["T2200", "Which form does my employer sign so I can claim job expenses?"],
    ["what happens if I miss an instalment", "What is the penalty for paying instalments late?"], ["instalments", "What is the penalty for paying instalments late?"]]) {
    page.type(q); page.send();
    noQuote(page);
    assert.equal(page.text("askedLab") + page.text("askText"), `You asked${q}`);
    assert.match(page.text("choicesHead"), /^(Which of these did you mean|Did you mean this)\?$/);
    assert.doesNotMatch(page.text("choices"), /not answered/i, q);
    assert.match(page.text("choices"), /Claude was asked (these|this), not your exact words\. Nothing here is live\.$/);
    const card = cards(page).find((c) => c.querySelector("b")!.textContent === right);
    assert.ok(card && cards(page).length <= 4, `${q}: ${cards(page).map((c) => c.textContent)}`);
    page.click(card!);
    assert.equal(page.text("askText"), right);
    assert.equal(page.text("stamp"), "Quote checked");
    assert.ok(page.$("choices").hidden && !page.$("table").classList.contains("choosing"));
    assert.equal(page.doc.activeElement!.id, "askText", "focus lands on the opened question");
  }
  page.close();
});

test("weak matches are left out rather than used to fill the desk", async () => {
  const page = await openPage(), shown = (q: string) => { page.type(q); page.send(); return cards(page).map((c) => c.querySelector("b")!.textContent); };
  assert.deepEqual(shown("alternative minimum tax rate"), ["Can using the capital gains exemption trigger alternative minimum tax?"]);
  const car = shown("can I write off my car");
  assert.ok(car.length > 1 && car.every((q) => /\bcar\b/.test(q!)), String(car));
  for (const r of review.filter((x: any) => x.hide)) assert.ok(!shown(`${r.q} zeppelin`).includes(r.q), "a reply kept off the desk is not offered as a card");
  page.close();
});

test("when nothing is close the desk says so, says what it covers, and each topic opens four questions", async () => {
  const page = await openPage(), nothing = () => { page.type("do I pay tax on gifts"); page.send(); };
  nothing(); noQuote(page);
  assert.match(page.text("choices"), /^Not answered yet ?Claude has not been asked that\. Here is what this desk covers:/);
  const topics = [...page.$("choices").querySelectorAll("[data-t]")].map((b) => b.textContent!);
  assert.ok(topics.length >= 6);
  for (const t of topics) {
    nothing();
    page.click([...page.$("choices").querySelectorAll("[data-t]")].find((b) => b.textContent === t)!);
    assert.equal(page.text("askedLab") + page.text("askText"), `Topic${t}`);
    assert.equal(cards(page).length, 4, t);
    for (const c of cards(page)) { assert.ok(asked.includes(c.querySelector("b")!.textContent!), t); assert.match(c.textContent!, /Quote from p\. \d+$/, `${t}: every topic card has an answer`); }
  }
  page.click(cards(page)[0]);
  assert.equal(page.text("stamp"), "Quote checked");
  assert.deepEqual(page.errors, []);
  page.close();
});

test("the box works from the keyboard", async () => {
  const page = await openPage(), input = page.$("askInput");
  page.type("scholarship"); page.key("ArrowDown"); page.key("ArrowDown");
  assert.equal(input.getAttribute("aria-activedescendant"), "opt1");
  assert.equal(page.$("opt1").getAttribute("aria-selected"), "true");
  const want = page.listed()[1];
  page.send();
  assert.equal(page.text("askText"), want);
  assert.equal((input as HTMLInputElement).value, want);
  assert.ok(page.$("drop").hidden && !input.hasAttribute("aria-activedescendant"));
  page.type("scholarship"); page.key("ArrowUp");
  assert.equal(input.getAttribute("aria-activedescendant"), `opt${page.listed().length - 1}`, "up goes to the last one");
  page.key("Escape");
  assert.equal(page.$("drop").hidden, true);
  page.close();
});

test("odd input is safe: markup, emoji, other scripts, control characters, very long text", async () => {
  const page = await openPage();
  for (const q of ["<img src=x onerror=alert(1)>", "\"><script>alert(1)</script>", "🎉🎉", "税金はいくら", "Où déclarer ça?", "\u202e\u0000abc", "$$$ ((( [[[ \\", "__proto__", "constructor", "instalments and moving ".repeat(5000)]) {
    page.type(q); page.send();
    assert.equal(page.text("askedLab"), "You asked", q.slice(0, 40));
    noQuote(page);
    assert.equal(page.doc.querySelectorAll("#desk script, #desk .asked img, #choices img").length, 0);
  }
  const before = page.text("asked");
  for (const q of ["", "   "]) { page.type(q); page.send(); assert.equal(page.text("asked"), before, "nothing typed changes nothing"); }
  assert.deepEqual(page.errors, []);
  page.close();
});

test("every saved question opens with the right outcome, page and budget note", async () => {
  const page = await openPage(), { runs } = file("claude"), raw = new Map([...runs[0].examples, ...runs[0].check, ...file("more").answers].map((a: any) => [a.q, a.raw]));
  const buttons = [...page.$("all").querySelectorAll("button")];
  assert.deepEqual(buttons.map((b) => b.textContent), asked);
  buttons.forEach((b, i) => {
    page.click(b);
    const q = b.textContent!, r = review.find((x: any) => x.q === q), said = JSON.parse(raw.get(q)!), example = i < 6;
    assert.equal(page.text("askText"), q);
    assert.equal(page.text("stamp"), r?.hide ? "Not offered" : said.decline ? "Declined" : "Quote checked", q);
    if (r?.hide) assert.ok(!page.text("desk").includes(said.quote), `${q}: the quote is not offered`);
    if (r?.missed) assert.match(page.text("answer"), new RegExp(`a miss.*on p\\. ${r.missed.page}\\.`));
    if (!example) {
      assert.equal(page.text("sticky") !== "", !!r?.changes, `${q}: budget note`);
      assert.equal(page.$("yearPick").hidden, !r?.changes, `${q}: a tax year is offered only where it changes something`);
      assert.doesNotMatch(page.text("answer"), /written by hand/i, `${q}: short answers are for the examples only`);
    }
    if (r?.proposal) assert.match(page.text("table"), /Proposed.*if passed.*not law yet/, q);
  });
  page.close();
});

const pressed = (page: Awaited<ReturnType<typeof openPage>>) => page.$("years").querySelector("[aria-pressed=true]")!.textContent;

test("a year in the question is the year on the desk, by Enter, by card and from the list", async () => {
  const page = await openPage();
  for (const [y, rule] of [["2026", /For 2026 ?The marked words are the rule/], ["2027", /For 2027 ?The yellow note would move the marked date to May 15/], ["2026", /For 2026/], ["2028", /For 2028/]] as const) {
    page.type(`When is my ${y} tax return due?`); page.send();
    assert.equal(page.text("askText"), "When is my personal tax return due?");
    assert.equal(pressed(page), y);
    assert.equal(page.text("calYear"), y);
    assert.match(page.text("answer"), rule);
  }
  page.type("do I owe instalments in 2027"); page.send();
  page.click(cards(page).find((c) => c.textContent!.startsWith("I'll owe about $5,000"))!);
  assert.equal(pressed(page), "2027", "by card");
  page.type("instalments 2026"); page.key("ArrowDown"); page.send();
  assert.equal(pressed(page), "2026", "from the list");
  page.type("When is my tax return due in 2031?"); page.send();
  noQuote(page);
  assert.ok(cards(page).length > 0 && cards(page).every((c) => /, not about 2031$/.test(c.textContent!)), "the cards say they are not about that year");
  page.close();
});

test("the receipts answer keeps today's rule and shows a whole proposal", async () => {
  const page = await openPage();
  page.type("Do I need receipts to claim medical expenses?"); page.send();
  page.press("years", 'data-y="2027"');
  assert.match(page.text("answer"), /The marked words are the rule\. The yellow note would only ease prescription paperwork for some expenses, if passed\./);
  assert.match(page.text("sticky"), /Removing prescription requirements for certain expenses.*machines”/);
  page.type("Do I have to report a foreign bank account?"); page.send();
  assert.match(page.text("answer"), /raise the marked \$100,000 to \$200,000, if passed\. The rest of the rule stays/);
  page.close();
});

test("two declines point to the budget page, and start and end conditions are shown", async () => {
  const page = await openPage(), read = (q: string) => { page.type(q); page.send(); return page.text("table"); };
  for (const [q, n] of [["Do I need a prescription to claim insulin?", 9], ["Can I claim gluten-free food if I have celiac disease?", 10]]) {
    const t = read(q as string);
    assert.match(t, new RegExp(`The budget proposes .*See p\\. ${n}\\. It is not law yet\\.`));
    assert.doesNotMatch(t, /The rest may cover it/);
  }
  assert.match(read("What is the TFSA contribution limit?"), /The rest may cover it/);
  for (const q of ["What is the Canada Growth Incentive exemption?", "Which businesses are excluded from the Canada Growth Incentive?"]) assert.match(read(q), /from November 5, 2026 and before 2037/);
  assert.match(read("How would the budget change the deadline to object?"), /It would cover assessments sent from three months after the law passes\. It is not law yet\./);
  read("How long do I have to object to my tax assessment?");
  for (const y of [2026, 2027, 2028]) {
    page.press("years", `data-y="${y}"`);
    assert.match(page.text("answer"), /only cover assessments sent from three months after the law passes/);
    assert.match(page.text("sticky"), /Starts three months after the law passes/);
  }
  page.close();
});

test("choosing an example clears what was typed", async () => {
  const page = await openPage();
  page.type("do I pay tax on gifts"); page.send();
  page.chip("Filing date");
  assert.equal((page.$("askInput") as HTMLInputElement).value, "");
  assert.equal(page.$("choices").hidden, true);
  page.close();
});

test("if a data file does not load, the desk says so", async () => {
  for (const broken of ["more", "corpus"]) {
    const page = await openPage({ broken });
    assert.equal(page.text("table"), "The saved answers did not load. Please reload the page.");
    assert.ok(page.$("table").querySelector("[role=alert]"));
    page.close();
  }
});

test("an amount given for 2026 is not passed off as a later year's", async () => {
  const page = await openPage();
  page.type("How much is the home accessibility tax credit?"); page.send();
  page.press("years", 'data-y="2028"');
  assert.match(page.text("answer"), /for 2026 only/);
  page.press("years", 'data-y="2026"');
  assert.doesNotMatch(page.text("answer"), /for 2026 only/);
  page.close();
});

test("the corrected question says so, and what it was before", async () => {
  const page = await openPage();
  page.press("pairs", 'data-i="13"');
  assert.match(page.text("versus"), /^Can I claim a wheelchair.*✕ Wrong.*alter a vehicle.*Expected: p\. 133, “Wheelchair”\. Corrected December 26, 2026, after the results were known\. It was any line on p\. 133 with “heelchair”\.$/);
  page.press("pairs", 'data-i="0"');
  assert.doesNotMatch(page.text("versus"), /Corrected/);
  page.close();
});

test("the gym question stays declined whatever was typed, and no setting is hidden", async () => {
  const page = await openPage();
  page.type("What is the most I can claim for adopting a child this year?"); page.send();
  page.chip("Gym");
  assert.equal(page.text("stamp"), "Declined");
  assert.equal(page.text("sticky"), "");
  assert.equal(page.doc.querySelector("input[type=range]"), null);
  page.close();
});

test("the desk never changes by itself", async () => {
  const page = await openPage({ reduced: false });
  const before = page.$("desk").innerHTML;
  await sleep(9000);   // the old tour moved on every 8.2 seconds
  assert.equal(page.$("desk").innerHTML, before);
  page.close();
});

test("the caregiver example is answered, and its year picks the rule", async () => {
  const page = await openPage();
  page.chip("Caregiver");
  assert.equal(page.text("stamp"), "Quote checked");
  assert.match(page.text("sheetCap"), /p\. 126/);
  assert.match(page.text("sticky"), /p\. 9.*proposes making the Canada caregiver credit refundable/);
  page.press("years", 'data-y="2026"');
  assert.match(page.text("answer"), /^For 2026 ?No\./);
  page.press("years", 'data-y="2028"');
  assert.match(page.text("answer"), /^For 2028 ?The budget proposes making it refundable/);
  page.close();
});

test("every example shows a short answer or a decline, labelled as a saved run", async () => {
  const page = await openPage();
  for (const b of [...page.$("qchips").children]) {
    page.click(b);
    assert.match(page.text("answer"), b.textContent === "Gym" ? /^Claude declined/ : /Short answer written by hand/, b.textContent!);
  }
  assert.match(page.text("live"), /^145 saved Claude replies\. Nothing is live\.$/);
  assert.match(page.text("checkSec"), /3 saved runs, December 24, 2026/);
  page.close();
});
