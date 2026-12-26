// The real page in jsdom. Each test covers a fault found in review.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { closeServer, openPage, sleep } from "./page.ts";
import { typedCounts } from "./typed.ts";

after(closeServer);

test("a typed result is never called cited or given a match score", async () => {
  const page = await openPage();
  for (const q of ["How much is the adoption credit?", "Do I have to pay tax instalments?", "What is the tax filing deadline for 2027?", "zzzz", "Où déclarer ça?", "🎉"]) {
    page.type(q);
    assert.match(page.text("typed"), /^(Words match, unchecked|Declined)/, q);
    assert.doesNotMatch(page.text("typed"), /cited|\d%/i, q);
  }
  page.type("How much is the adoption credit?");
  assert.match(page.text("typed"), /^Words match, unchecked.*Nothing has checked that this answers you/);
  assert.match(page.text("typeSec"), /not Claude\. This site calls no model/);
  assert.deepEqual(page.errors, []);
  page.close();
});

test("a sentence that only shares the question's words is never presented as an answer", async () => {
  const page = await openPage();
  page.type("When is the tax filing deadline?");   // finds the notice of objection deadline on page 12, which is wrong
  const { shown, wrong } = typedCounts();
  const box = page.$("typed"), at = page.text("typed");
  assert.match(at, new RegExp(`^Words match, unchecked Word search only\\. About 1 in ${Math.round(shown / wrong)} sentences it shows is wrong\\. Claude is not live here\\..*notice of objection.*Nothing has checked that this answers you`));
  assert.equal(box.querySelector(".stamp")!.className, "stamp match");
  assert.doesNotMatch(at.replace("Nothing has checked that this answers you", ""), /answer|cited|quote checked|scale/i);
  assert.equal(page.text("typeSec").startsWith("Try the word search I stopped"), true);
  page.close();
});

test("a decline says only what was checked: the closest sentence", async () => {
  const page = await openPage();
  page.type("How much is the caregiver credit?");   // p126-8 holds every word, but the search looks at p126-1
  assert.match(page.text("typed"), /^Declined The closest sentence it found does not hold all your key words\. In the closest sentence: caregiver ?credit ?Not in it: an amount/);
  page.type("Can I claim diapers or orthopedic shoes?");
  assert.doesNotMatch(page.text("typed"), /No single sentence|No passage uses/);
  page.type("diapers zeppelin");   // page 133 lists "Diapers", a line too short for the search
  assert.match(page.text("typed"), /^Declined It found no passage with these words\. It skips very short lines\./);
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
