// One test per fault found in review of 5e6b99e. Each fails there and passes here:
//   git worktree add ../old 5e6b99e && DESK_ROOT=../old node --test tests/faults.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { closeServer, openPage, sleep } from "./page.ts";

const HERO = "I'll owe about $5,000 when I file. Do I have to pay tax instalments?";
after(closeServer);

test("1. a question that matches nothing is declined without an error", async () => {
  const page = await openPage();
  for (const q of ["zzzz qqqq", "Où déclarer ça?", "🎉🎉🎉"]) {
    page.type(q);
    await sleep(320);
    assert.deepEqual(page.errors, [], q);
    assert.equal(page.text("stamp"), "Declined", q);
  }
  page.close();
});

test("2. the tour and a visitor typing the same question get the same result", async () => {
  const page = await openPage();
  for (const chip of [...page.$("qchips").children].map((b) => b.textContent!)) {
    page.chip(chip);
    const q = page.text("askText");
    const tour = [page.text("stamp"), page.text("sheetCap"), page.text("sticky")];
    page.type(q);
    await sleep(320);
    // The version under review only showed a result after a tap, so give it one.
    if (!page.$("sugs").querySelector(".on")) page.click(page.$("sugs").querySelector("button")!);
    assert.deepEqual([page.text("stamp"), page.text("sheetCap"), page.text("sticky")], tour, q);
  }
  page.type(HERO);
  await sleep(320);
  assert.equal(page.text("stamp"), "Cited");
  assert.match(page.text("sheetCap"), /Chapter 17 · p\. 202/);
  page.close();
});

test("3. no old result stays under a new question, while typing or after", async () => {
  const page = await openPage();
  page.type("How much is the adoption credit?");
  await sleep(320);
  page.$("sugs").querySelector("button")?.dispatchEvent(new (globalThis as any).window.MouseEvent("click", { bubbles: true }));
  assert.equal(page.text("stamp"), "Cited");
  page.type("Can I deduct my gym membership?");
  assert.notEqual(page.text("stamp"), "Cited", "the moment the question changes");
  assert.doesNotMatch(page.text("answer") + page.text("sheetCap") + page.text("sticky"), /adoption|101/i);
  await sleep(320);
  assert.equal(page.text("stamp"), "Declined");
  page.close();
});

test("4. search only never lists the budget page and then says it is missing", async () => {
  const page = await openPage();
  page.press("modes", 'data-mode="search"');
  for (const chip of [...page.$("qchips").children].map((b) => b.textContent!)) {
    page.chip(chip);
    const listed = [...page.$("answer").querySelectorAll(".slip")].map((s) => s.textContent!.match(/\d+/)![0]);
    const absent = page.text("answer").match(/page (\d+) (?:was|is) not/i)?.[1];
    assert.ok(!absent || !listed.includes(absent), `${chip}: lists ${listed}, says page ${absent} is missing`);
  }
  for (let k = 1; k <= 8; k++) {
    (page.$("k") as HTMLInputElement).value = String(k);
    page.$("k").dispatchEvent(new (globalThis as any).window.Event("input", { bubbles: true }));
    const budgetPage: Record<string, number> = { Instalments: 12, "Filing date": 11, "Florida condo": 11, "Caregiver credit": 9, "Moving for school": 10 };
    for (const row of page.$("slips").children) {
      const name = row.querySelector(".rq")!.textContent!.trim();
      const has = [...row.querySelectorAll(".slip")].some((s) => Number(s.textContent!.match(/\d+/)![0]) === budgetPage[name]);
      const says = row.querySelector(".res")!.textContent!;
      assert.equal(/^Missed|page not pasted/.test(says), !has, `${name} at ${k}: ${says}`);
    }
  }
  page.close();
});

test("5. a budget note quotes the proposal, not the sentence that restates today's rule", async () => {
  const page = await openPage();
  page.type("Do I have to pay tax instalments?");
  await sleep(320);
  if (!page.$("sugs").querySelector(".on")) page.click(page.$("sugs").querySelector("button")!);
  assert.match(page.text("sticky"), /proposes to increase the instalment threshold from \$3,000 to \$7,500/);
  assert.doesNotMatch(page.text("sticky"), /Generally, if the difference/);
  assert.match(page.text("sticky"), /Applies to 2028, if passed/);
  page.close();
});
