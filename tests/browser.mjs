// Drives the built page in three browsers at two widths.
//   npm run build && npx vite preview --port 4173 &   then   npm run test:browser
//   node tests/browser.mjs https://ey-tax-desk-demo.vercel.app chromium      (another address, one browser)
// SHOTS=/some/folder saves a screenshot of each.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as playwright from "playwright";

const url = process.argv[2] ?? "http://localhost:4173";
const engines = process.argv[3]?.split(",") ?? ["chromium", "firefox", "webkit"];
const TYPED = JSON.parse(readFileSync(new URL("typed.json", import.meta.url), "utf8")).map((x) => x.q);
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

  // What is read and tabbed through first is also higher up. In one column the desk leads and the years follow the question.
  const order = () => page.evaluate(() => {
    const ids = innerWidth <= 1100 ? ["intro", "askText", "yearCtl", "qchips", "table", "result", "checkSec"] : ["intro", "result", "askText", "qchips", "table", "yearCtl", "checkSec"];
    const els = ids.map((id) => document.getElementById(id));
    const column = innerWidth <= 1100 ? els : els.slice(2);
    return els.every((e, i) => !i || els[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)
      && column.every((e, i) => !i || column[i - 1].getBoundingClientRect().bottom <= e.getBoundingClientRect().top + 1);
  });
  assert.ok(await order(), `${where}: reading order and screen order differ`);
  if (width === 390) {
    const bottom = await page.evaluate(() => Math.max(...["askText", "years"].map((id) => document.getElementById(id).getBoundingClientRect().bottom)));
    assert.ok(bottom < height && await top("clip") < height - 100, `${where}: the question, years and quoted page are not on the first screen`);
  }

  // Nothing moves by itself. The old tour changed the question every 8.2 seconds.
  await page.waitForTimeout(300);
  const before = [await top("checkSec"), await top("typeSec"), await text("#askText")];
  await page.waitForTimeout(9500);
  assert.deepEqual([await top("checkSec"), await top("typeSec"), await text("#askText")], before, `${where}: the page moved while idle`);
  const shift = engine === "chromium" ? await page.evaluate(() => window.shift) : null;
  if (shift !== null) assert.ok(shift < 0.02, `${where}: layout shift on load ${shift}`);

  const still = async (id, was, why) => assert.ok(Math.abs(await top(id) - was) < 1, `${where}: ${why}`);

  // Choosing any example, year or checked question leaves the next section where it was.
  if (process.env.SHOTS) for (const fullPage of [true, false]) await page.screenshot({ path: `${process.env.SHOTS}/${engine}-${width}-${fullPage ? "full" : "top"}.png`, fullPage });
  for (const chip of await page.locator("#qchips button").all()) {
    await chip.click();
    for (const y of await page.locator("#years button").all()) {
      await y.click();
      await still("checkSec", before[0], "the desk changed height");
    }
  }
  assert.equal((await text("#stamp")).toLowerCase(), "declined", `${where}: gym membership`);
  for (const b of await page.locator("#pairs button").all()) {
    await b.click();
    await still("typeSec", before[1], "the comparison changed height");
  }

  // Every budget tab and all 48 typed questions leave the next section where it was.
  const how = await top("howSec"), tabs = await top("tabsSec");
  for (const b of await page.locator("#tabs button").all()) {
    await b.click();
    await still("howSec", how, `the budget tab "${await b.innerText()}" moved the next section`);
  }
  const looks = await page.locator("#tabs button").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  assert.ok(looks.at(-1) !== looks[0] && looks.slice(0, -1).every((c) => c === looks[0]), `${where}: the chosen budget tab is not highlighted`);
  const input = page.locator("#ownInput");
  for (const q of [...TYPED, "", "tax", "zzzz"]) {
    await input.fill(q);
    await still("tabsSec", tabs, `the typed question "${q}" moved the next section`);
  }

  // The headline breaks only between sentences. On a phone every example chip is on screen and easy to tap.
  assert.deepEqual(await page.locator("h1 > span").evaluateAll((els) => els.map((e) => Math.round(e.offsetHeight / parseFloat(getComputedStyle(e).lineHeight)))), [1, 1, 1], `${where}: headline`);
  const chips = await page.locator("#qchips button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right, r.height]));
  assert.equal(chips.length, 6);
  for (const [l, r, h] of chips) assert.ok(l >= 0 && r <= width && (width > 720 || h >= 44), `${where}: chip ${l} to ${r}, ${h} tall`);
  assert.equal(await page.locator('a[href="https://www.linkedin.com/in/abdallah-safi"]').count(), 2);

  // The reviewer's question: the words match, the sentence is wrong, and the page says so before showing it.
  await input.fill("When is the tax filing deadline?");
  assert.match(await text("#typed"), /^words match, unchecked\s+Word search only\. About 1 in 4 sentences it shows is wrong\. Claude is not live here\.\s[^]*notice of objection/i, `${where}: deadline`);
  if (process.env.SHOTS) for (const id of ["typeSec", "tabsSec", "desk"]) await page.locator(`#${id}`).screenshot({ path: `${process.env.SHOTS}/${engine}-${width}-${id}.png` });

  // Typed questions.
  for (const [q, want] of [["What is the tax filing deadline for 2027?", "declined"], ["How much child care can I deduct for a 5 year old?", "declined"],
    ["How much is the adoption credit?", "words match, unchecked"], ["zzzz 🎉", "declined"]]) {
    await input.fill(q);
    assert.equal((await text("#typed .stamp")).toLowerCase(), want, `${where}: ${q}`);
    assert.doesNotMatch(await text("#typed"), /cited|100%/i);
  }
  const long = "instalments and moving ".repeat(250);
  await input.fill(long);
  assert.equal((await input.inputValue()).length, long.length, `${where}: input was cut`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}: sideways scroll`);

  // Turning a phone or resizing a window keeps both orders right.
  for (const w of [1440 + 390 - width, width]) {
    await page.setViewportSize({ width: w, height });
    await page.waitForTimeout(200);
    assert.ok(await order(), `${where}: order after resizing to ${w}`);
  }

  // Keyboard.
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
