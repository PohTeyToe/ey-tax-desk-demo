// Ask Claude the fixed questions, over the word search's top passages.
//
// Usage: node pipeline/claude-run.ts [runs]      the 24 check questions and the examples, into public/data/claude.json
//        node pipeline/claude-run.ts more        the questions in pipeline/more.json, once each, into public/data/more.json
// Needs a signed-in Claude Code CLI; no API key. The site only reads the saved files. It never calls a model.
//
// Fixed before Claude's first run:
// - pipeline/check.json (questions, expected clauses, rule) was used as it stood. One expected answer was
//   corrected later, on December 26, 2026. It is marked there. Claude never sees expected answers.
// - Claude sees the word search's top passages, up to 8. It never sees the expected clause.
// - Each question is its own call, with no tools, no settings files and no memory of the others.
// - Each reply is saved as it came. A call is repeated only if the CLI itself fails, never for its content.
// - A quote that is not in the passage counts as wrong. The rule is applied to each run, and the
//   published call is the strictest of the runs. The page shows run 1 of the example questions.
// - The questions in more.json are not part of the check and never count toward its scores. They were committed
//   before they were run. Same model, effort, prompt and search. A second start asks only what has no reply yet.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { buildIndex, message, search, SHOWN, type More, type Saved, type SavedAnswer } from "../src/engine.ts";

const MODEL = "claude-opus-5-6", EFFORT = "high", AT_ONCE = 10;
const root = new URL("..", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, root), "utf8");
const write = (f: string, data: unknown) => writeFileSync(new URL(f, root), JSON.stringify(data, null, 1));
const run = promisify(execFile);
const ix = buildIndex(JSON.parse(read("public/data/corpus.json")));
const checks: string[] = JSON.parse(read("pipeline/check.json")).questions.map((x: any) => x.q);
const examples: string[] = JSON.parse(read("pipeline/desk.json")).questions.map((x: any) => x.q);
const prompt = read("pipeline/prompt.md");
const cwd = mkdtempSync(join(tmpdir(), "tax-desk-"));   // an empty folder: nothing from this repo is in reach
const env = { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };

/** A usage limit is not a glitch: stop asking, and keep what is saved. */
const isLimit = (e: any) => /usage limit|rate limit|limit reached|hit your .*limit/i.test(`${e?.stdout ?? ""} ${e?.stderr ?? ""} ${e?.message ?? ""}`);
let calls = 0, most = Infinity;

async function ask(q: string): Promise<SavedAnswer> {
  const shown = search(ix, q, SHOWN).map((h) => h.p);
  const args = ["-p", "--model", MODEL, "--effort", EFFORT, "--safe-mode", "--tools", "", "--strict-mcp-config",
    "--no-session-persistence", "--system-prompt", prompt, "--output-format", "json", message(q, shown)];
  for (let attempt = 1; ; attempt++) {
    if (calls >= most) throw new Error(`limit reached: ${most} calls`);
    calls++;
    try {
      const child = run("claude", args, { cwd, env, timeout: 120_000 });
      child.child.stdin?.end();
      const out = JSON.parse((await child).stdout);
      if (out.is_error || !out.modelUsage?.[MODEL]) throw new Error(`CLI error or another model: ${Object.keys(out.modelUsage ?? {})} ${out.is_error ? out.result : ""}`);
      return { q, shown: shown.map((p) => p.id), raw: out.result };
    } catch (e) {
      if (attempt === 3 || isLimit(e)) throw e;
      console.error(`CLI failed, trying again: ${q}`);
    }
  }
}

const cli = (await run("claude", ["--version"])).stdout.trim();
const date = new Date().toLocaleDateString("en-CA");

async function runCheck(times: number) {
  const saved: Saved = { model: MODEL, effort: EFFORT, cli, date, prompt, runs: [] };
  for (let r = 0; r < times; r++) {
    const started = new Date().toISOString(), all = [...checks, ...examples], got: SavedAnswer[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < all.length) { const i = next++; got[i] = await ask(all[i]); }
    }));
    saved.runs.push({ started, check: got.slice(0, checks.length), examples: got.slice(checks.length) });
    console.log(`run ${r + 1} done`);
  }
  write("public/data/claude.json", saved);
}

/** Every reply is written down as soon as it arrives. A failure stops new questions and loses nothing. */
async function runMore() {
  const questions: string[] = JSON.parse(read("pipeline/more.json")), file = "public/data/more.json";
  const saved: More = existsSync(new URL(file, root)) ? JSON.parse(read(file))
    : { model: MODEL, effort: EFFORT, cli, date, prompt, started: new Date().toISOString(), calls: 0, answers: [] };
  const todo = questions.filter((q) => !saved.answers.some((a) => a.q === q));
  const before = saved.calls;
  let stopped: unknown = null;
  most = 120 - before;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (todo.length && !stopped) {
      try { saved.answers.push(await ask(todo.shift()!)); } catch (e) { stopped ??= e; }
      saved.calls = before + calls;
      saved.answers.sort((a, b) => questions.indexOf(a.q) - questions.indexOf(b.q));
      write(file, saved);
    }
  }));
  console.log(`${saved.answers.length} of ${questions.length} questions have a reply, ${saved.calls} calls`);
  if (stopped) { console.error("Stopped early.", stopped); process.exitCode = 1; }
}

try { await (process.argv[2] === "more" ? runMore() : runCheck(Number(process.argv[2] ?? 3))); }
finally { rmSync(cwd, { recursive: true, force: true }); }
