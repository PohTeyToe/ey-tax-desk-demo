// The real page in jsdom. Each test covers a fault found in review.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { closeServer, openPage, sleep } from "./page.ts";

after(closeServer);

test("a typed result is never called cited or given a match score", async () => {
  const page = await openPage();
  for (const q of ["How much is the adoption credit?", "Do I have to pay tax instalments?", "What is the tax filing deadline for 2027?", "zzzz", "Où déclarer ça?", "🎉"]) {
    page.type(q);
    assert.match(page.text("typed"), /^(Word match|Declined)/, q);
    assert.doesNotMatch(page.text("typed"), /cited|\d%/i, q);
  }
  page.type("How much is the adoption credit?");
  assert.match(page.text("typed"), /^Word match.*Nothing has checked that this answers you/);
  assert.match(page.text("typeSec"), /not Claude\. This site calls no model/);
  assert.deepEqual(page.errors, []);
  page.close();
});

test("every edit replaces the last result at once", async () => {
  const page = await openPage();
  page.type("How much is the adoption credit?");
  page.type("Can I deduct my gym membership?");
  assert.match(page.text("typed"), /^Declined/);
  assert.doesNotMatch(page.text("typed"), /adoption/i);
  page.close();
});

test("a long question is read to its end", async () => {
  const page = await openPage();
  assert.equal(page.$("ownInput").getAttribute("maxlength"), null);
  page.type(`${"How much is the adoption credit? ".repeat(20)}And my zeppelin?`);
  assert.match(page.text("typed"), /^Declined.*zeppelin/);
  page.close();
});

test("the gym question stays declined whatever was typed, and no setting is hidden", async () => {
  const page = await openPage();
  page.type("How much is the adoption credit?");
  page.chip("Gym membership");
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
  page.chip("Caregiver credit");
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
    assert.match(page.text("answer"), b.textContent === "Gym membership" ? /^Claude declined/ : /Short answer written by hand/, b.textContent!);
  }
  assert.match(page.text("desk"), /saved run/);
  assert.match(page.text("result"), /3 saved runs, December 24, 2026/);
  page.close();
});
