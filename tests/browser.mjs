// Drives the built page in three browsers at two widths.
//   npm run build && npx vite preview --port 4173 &   then   npm run test:browser
//   node tests/browser.mjs https://ey-tax-desk-demo.vercel.app chromium      (another address, one browser)
// SHOTS=/some/folder saves a screenshot of each.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as playwright from "playwright";

const url = process.argv[2] ?? "http://localhost:4173";
const engines = process.argv[3]?.split(",") ?? ["chromium", "firefox", "webkit"];
const TYPED = ["phrasings.json", "visitor.json"].flatMap((f) => Object.values(JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"))).flat().map((x) => x.q));
const WIDTHS = [[1440, 900], [390, 844]];

async function visit(engine, browser, [width, height]) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("requestfailed", (r) => errors.push(`failed: ${r.url()}`));
  const hosts = new Set();
  page.on("request", (r) => { if (/^http/.test(r.url())) hosts.add(new URL(r.url()).host); });
  if (engine === "chromium") await page.addInitScript(() => {
    window.shift = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.shift += e.value; }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(url);
  await page.waitForSelector("#pair .half");
  const top = (id) => page.evaluate((x) => document.getElementById(x).getBoundingClientRect().top + scrollY, id);
  const text = async (sel) => (await page.locator(sel).innerText()).trim();
  const where = `${engine} ${width}`;

  // What is read and tabbed through first is also higher up: the scores above the desk on a wide screen, below it in one column.
  const order = () => page.evaluate(() => {
    const desk = ["ask", "qchips", "askText", "yearCtl", "clip", "answer"];
    const ids = innerWidth <= 1100 ? ["intro", ...desk, "result", "checkSec"] : ["intro", "result", ...desk, "checkSec"];
    const els = ids.map((id) => document.getElementById(id)), beside = innerWidth <= 720 ? [] : ["yearCtl", "answer"];
    const column = els.filter((e) => !beside.includes(e.id));
    return els.every((e, i) => !i || els[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)
      && column.every((e, i) => !i || column[i - 1].getBoundingClientRect().bottom <= e.getBoundingClientRect().top + 1);
  });
  assert.ok(await order(), `${where}: reading order and screen order differ`);
  const bottom = await page.evaluate((ids) => Math.max(...ids.map((id) => document.getElementById(id).getBoundingClientRect().bottom)), width === 390 ? ["askInput", "askText", "years"] : ["result", "desk"]);
  assert.ok(bottom < height && await top("clip") < height - 100, `${where}: the box, the question and the quoted page are not on the first screen`);

  // Nothing moves by itself. The old tour changed the question every 8.2 seconds.
  await page.waitForTimeout(300);
  const before = [await top("checkSec"), await top("allSec"), await text("#askText")];
  await page.waitForTimeout(9500);
  assert.deepEqual([await top("checkSec"), await top("allSec"), await text("#askText")], before, `${where}: the page moved while idle`);
  const shift = engine === "chromium" ? await page.evaluate(() => window.shift) : null;
  if (shift !== null) assert.ok(shift < 0.02, `${where}: layout shift on load ${shift}`);

  const still = async (id, was, why) => assert.ok(Math.abs(await top(id) - was) < 1, `${where}: ${why}`);

  // Choosing any example, year or checked question leaves the next section where it was.
  if (process.env.SHOTS) for (const fullPage of [true, false]) await page.screenshot({ path: `${process.env.SHOTS}/${engine}-${width}-${fullPage ? "full" : "top"}.png`, fullPage });
  for (const chip of await page.locator("#qchips button").all()) {
    await chip.click();
    // On a phone the desk is as tall as its answer. Everywhere else, and for any change of year, it keeps its height.
    const at = width > 720 ? before[0] : await top("checkSec");
    await still("checkSec", at, "the desk changed height");
    if (await page.locator("#yearPick").isHidden()) continue;
    for (const y of await page.locator("#years button").all()) {
      await y.click();
      await still("checkSec", at, "the desk changed height with the year");
    }
  }
  assert.equal((await text("#stamp")).toLowerCase(), "declined", `${where}: gym membership`);
  before[1] = await top("allSec");
  for (const b of await page.locator("#pairs button").all()) {
    await b.click();
    await still("allSec", before[1], "the comparison changed height");
  }

  // Every budget tab leaves the next section where it was.
  const how = await top("howSec");
  for (const b of await page.locator("#tabs button").all()) {
    await b.click();
    await still("howSec", how, `the budget tab "${await b.innerText()}" moved the next section`);
  }
  const looks = await page.locator("#tabs button").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  assert.ok(looks.at(-1) !== looks[0] && looks.slice(0, -1).every((c) => c === looks[0]), `${where}: the chosen budget tab is not highlighted`);

  // Opening any saved question, or typing or sending any of the test phrasings, or opening a topic, leaves the next section and the box where they were.
  const moved = await page.evaluate((typed) => {
    const $ = (id) => document.getElementById(id), y = (id) => $(id).getBoundingClientRect().top + scrollY, input = $("askInput");
    // On a phone, sending a question may move what is below the answer. Typing and changing the year may not, and nothing
    // above or at the top of the answer ever moves.
    const phone = innerWidth <= 720, at = [y("checkSec"), y("ask"), y("table")], bad = [];
    const check = (what, sent) => {
      if (phone && sent) at[0] = y("checkSec");
      if (["checkSec", "ask", "table"].some((id, i) => Math.abs(y(id) - at[i]) >= 1) || document.documentElement.scrollWidth > innerWidth) bad.push(what);
      if (phone && sent) {   // no empty desk under the tallest year of this answer
        const inside = $("choices").hidden ? [$("answer"), $("calendar"), $("sticky"), $("sheet")] : [$("choices")];
        let end = 0; const now = [...$("years").children].find((b) => b.getAttribute("aria-pressed") === "true");
        for (const b of $("yearPick").hidden ? [null] : $("years").children) { b?.click(); end = Math.max(end, ...inside.map((e) => e.getBoundingClientRect().bottom)); }
        if (!$("yearPick").hidden) now.click();
        if ($("table").getBoundingClientRect().bottom - end > 60) bad.push(`empty desk after ${what}: ${$("table").getBoundingClientRect().bottom - end}`);
      }
    };
    // A click on the full list also scrolls and focuses, so go through the box, as a visitor does.
    for (const q of [...document.querySelectorAll("#all button")].map((b) => b.textContent).concat(typed, "", "zeppelin", "tax", "budget 2026", "medical expenses", "caregiver", "capital gains exemption", "🎉", "instalments and moving ".repeat(250), "W".repeat(300))) {
      input.value = q; input.dispatchEvent(new Event("input", { bubbles: true })); check(`typing "${q.slice(0, 80)}"`);
      $("ask").requestSubmit(); check(`sending "${q.slice(0, 80)}"`, true);
      const topics = $("choices").hidden ? 0 : $("choices").querySelectorAll("[data-t]").length;
      if (q === "zeppelin") for (let t = 0; t < topics; t++) { $("ask").requestSubmit(); $("choices").querySelectorAll("[data-t]")[t].click(); check(`topic ${t}`, true); input.value = q; }
      for (const b of $("years").querySelectorAll("button")) if (!$("yearPick").hidden) { b.click(); check(`${b.textContent} for "${q}"`); }
    }
    return bad;
  }, TYPED);
  assert.deepEqual(moved, [], `${where}: the page moved`);

  if (width <= 720) assert.ok((await page.locator("#tabs button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))).every((h) => h >= 44), `${where}: budget tabs are easy to tap`);

  // The headline breaks only between sentences. On a phone every example chip is on screen and easy to tap.
  assert.deepEqual(await page.locator("h1 > span").evaluateAll((els) => els.map((e) => Math.round(e.offsetHeight / parseFloat(getComputedStyle(e).lineHeight)))), [1, 1, 1], `${where}: headline`);
  const chips = await page.locator("#qchips button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right, r.height]));
  assert.equal(chips.length, 6);
  for (const [l, r, h] of chips) assert.ok(l >= 0 && r <= width && (width > 720 || h >= 44), `${where}: chip ${l} to ${r}, ${h} tall`);
  assert.equal(await page.locator('a[href="https://www.linkedin.com/in/abdallah-safi"]').count(), 2);
  assert.ok((await text(".top")).includes("Unofficial") && (await text(".top")).includes("Abdallah Safi"), `${where}: name and unofficial line`);

  // The question box, by real keys: the list lies over the desk, arrows choose, Enter opens, the wording shown is the saved one.
  const input = page.getByRole("combobox", { name: "Ask a tax question" });
  await input.fill("");
  await input.pressSequentially("mortgage inter");
  assert.equal(await input.getAttribute("aria-expanded"), "true");
  const option = page.getByRole("option").first(), wanted = await option.innerText();
  assert.equal(wanted, "Can I deduct mortgage interest if I work from home?", where);
  assert.ok(await option.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + 20, r.top + 10)); }), `${where}: the list is covered`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${engine}-${width}-typing.png` });
  await page.keyboard.press("ArrowDown");
  assert.equal(await option.getAttribute("aria-selected"), "true");
  await page.keyboard.press("Enter");
  assert.equal(await text("#askText"), wanted);
  assert.equal((await text("#stamp")).toLowerCase(), "quote checked");
  assert.match(await page.getByRole("status").textContent(), /Page 72: As a homeowner, you cannot deduct/);
  await input.fill("home internet");
  await page.getByRole("option").first().click();
  assert.equal(await text("#askText"), "Can I deduct my home internet if I work from home?", `${where}: picked with the pointer`);

  // Sent as typed: a match says it is the closest saved question.
  for (const [q, stamp] of [["am i a first time home buyer", "quote checked"], ["rrsp limit", "declined"]]) {
    await input.fill(q);
    await page.keyboard.press("Enter");
    assert.deepEqual([await text("#askedLab"), (await text("#stamp")).toLowerCase()], ["Closest saved question. Claude was asked", stamp], `${where}: ${q}`);
  }
  // A near miss lays out cards, a question with nothing close gets topics, and neither shows a quote. All of it is on screen and easy to tap.
  const heading = page.locator("#choicesHead");
  for (const [q, head, buttons] of [["what happens if I miss an instalment", "Which of these did you mean?", ".card"], ["do I pay tax on gifts", "Claude has not been asked that. Here is what this desk covers:", ".topics button"],
    ["zzzz 🎉", "Claude has not been asked that. Here is what this desk covers:", ".topics button"], ["<b>x</b><img src=x>", "Claude has not been asked that. Here is what this desk covers:", ".topics button"]]) {
    await input.fill(q);
    await page.keyboard.press("Enter");
    assert.equal(await heading.innerText(), head, `${where}: ${q}`);
    assert.equal(await page.locator("#clip:visible, #sticky:visible, #answer:visible, #calendar:visible, #choices img").count(), 0, `${where}: ${q} shows a quote`);
    const boxes = await page.locator(`#choices ${buttons}`).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right, r.height]));
    assert.ok(boxes.length >= 3 && boxes.every(([l, r, h]) => l >= 0 && r <= width && h >= 44), `${where}: ${q}: ${boxes}`);
    if (process.env.SHOTS && !q.startsWith("<") && !q.startsWith("z")) await page.screenshot({ path: `${process.env.SHOTS}/${engine}-${width}-${buttons.slice(1, 5)}.png` });
  }
  await page.locator(".topics button").first().click();
  await page.locator(".card").first().press("Enter");
  assert.equal((await text("#stamp")).toLowerCase(), "quote checked", `${where}: a topic, then a card, by key`);
  assert.equal(await page.evaluate(() => document.activeElement.id), "askText", `${where}: focus after a card`);
  if (process.env.SHOTS) for (const id of ["desk", "checkSec", "allSec"]) await page.locator(`#${id}`).screenshot({ path: `${process.env.SHOTS}/${engine}-${width}-${id}.png` });
  const long = "instalments and moving ".repeat(250);
  await input.fill(long);
  assert.equal((await input.inputValue()).length, long.length, `${where}: input was cut`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}: sideways scroll`);
  await page.keyboard.press("Escape");

  // Turning a phone or resizing a window keeps both orders right.
  for (const w of [1440 + 390 - width, width]) {
    await page.setViewportSize({ width: w, height });
    await page.waitForTimeout(200);
    for (let i = 0; i < 14 && !await order(); i++) await page.waitForTimeout(200);   // WebKit can take a moment to lay out again
    assert.ok(await order(), `${where}: order after resizing to ${w}`);
  }

  // A year in the question is the year on the desk. An example clears the box. A file that does not load is said in one line.
  await input.fill("When is my 2026 tax return due?");
  await page.keyboard.press("Enter");
  assert.deepEqual([await text("#askText"), await text("#calYear"), await text("#years [aria-pressed=true]")], ["When is my personal tax return due?", "2026", "2026"], `${where}: year`);
  await page.locator("#qchips button").nth(1).click();
  assert.equal(await input.inputValue(), "", `${where}: the box keeps old words`);
  const broken = await browser.newPage({ viewport: { width, height } });
  await broken.route("**/data/more.json", (r) => r.fulfill({ status: 500, body: "" }));
  await broken.goto(url);
  assert.equal(await broken.getByRole("alert").innerText(), "The saved answers did not load. Please reload the page.", `${where}: data failure`);
  await broken.close();

  // Keyboard. The first stop is the link that skips to the box, and tabbing on from the box reaches Ask, then the examples.
  if (engine !== "webkit") {   // WebKit leaves links out of the tab order by default
    await page.reload();
    await page.waitForSelector("#pair .half");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "askInput", `${where}: skip link`);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Ask", `${where}: tab order`);
  }
  await page.locator("#qchips button").first().focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#qchips button").first().getAttribute("aria-pressed"), "true", `${where}: keyboard`);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.waitForSelector("#pair .half");
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, `${where}: motion under reduced motion`);

  assert.deepEqual(errors, [], where);
  assert.deepEqual([...hosts], [new URL(url).host], `${where}: the page called another host`);
  await page.close();
  return `ok ${where}${shift === null ? "" : `, layout shift ${shift.toFixed(4)}`}`;
}

const results = await Promise.allSettled(engines.flatMap((name) => {
  const browser = playwright[name].launch();
  return WIDTHS.map(async (w) => visit(name, await browser, w).finally(async () => { browser.uses = (browser.uses ?? 0) + 1; if (browser.uses === WIDTHS.length) await (await browser).close(); }));
}));
for (const r of results) console.log(r.status === "fulfilled" ? r.value : `FAIL ${r.reason.message.split("\n").slice(0, 12).join("\n")}`);
process.exit(results.every((r) => r.status === "fulfilled") ? 0 : 1);
