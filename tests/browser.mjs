// Drives the built page in three browsers at two widths.
//   npm run build && npx vite preview --port 4173 &   then   npm run test:browser
//   node tests/browser.mjs https://ey-tax-desk-demo.vercel.app chromium      (another address, one browser)
// SHOTS=/some/folder saves a screenshot of each.
import assert from "node:assert/strict";
import * as playwright from "playwright";

const url = process.argv[2] ?? "http://localhost:4173";
const engines = process.argv[3]?.split(",") ?? ["chromium", "firefox", "webkit"];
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

  // Nothing moves by itself. The old tour changed the question every 8.2 seconds.
  await page.waitForTimeout(300);
  const before = [await top("checkSec"), await top("typeSec"), await text("#askText")];
  await page.waitForTimeout(9500);
  assert.deepEqual([await top("checkSec"), await top("typeSec"), await text("#askText")], before, `${where}: the page moved while idle`);
  const shift = engine === "chromium" ? await page.evaluate(() => window.shift) : null;
  if (shift !== null) assert.ok(shift < 0.02, `${where}: layout shift on load ${shift}`);

  const still = async (id, was, why) => assert.ok(Math.abs(await top(id) - was) < 1, `${where}: ${why}`);

  // Choosing any example, year or checked question leaves the next section where it was.
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${engine}-${width}-full.png`, fullPage: true });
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

  // Typed questions.
  const input = page.locator("#ownInput");
  for (const [q, want] of [["What is the tax filing deadline for 2027?", "declined"], ["How much child care can I deduct for a 5 year old?", "declined"],
    ["How much is the adoption credit?", "word match"], ["zzzz 🎉", "declined"]]) {
    await input.fill(q);
    assert.equal((await text("#typed .stamp")).toLowerCase(), want, `${where}: ${q}`);
    assert.doesNotMatch(await text("#typed"), /cited|100%/i);
  }
  const long = "instalments and moving ".repeat(250);
  await input.fill(long);
  assert.equal((await input.inputValue()).length, long.length, `${where}: input was cut`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}: sideways scroll`);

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
