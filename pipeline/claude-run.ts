// Ask Claude the 24 check questions and the example questions, over the word search's top passages.
//
// Usage: node pipeline/claude-run.ts [runs]      (needs a signed-in Claude Code CLI; no API key)
// Writes public/data/claude.json. The site only reads that file. It never calls a model.
//
// Fixed before Claude's first run:
// - pipeline/check.json (questions, expected clauses, rule) was used as it stood. One expected answer was
//   corrected later, on December 26, 2026. It is marked there. Claude never sees expected answers.
// - Claude sees the word search's top passages, up to 8. It never sees the expected clause.
// - Each question is its own call, with no tools, no settings files and no memory of the others.
// - Each reply is saved as it came. A call is repeated only if the CLI itself fails, never for its content.
// - A quote that is not in the passage counts as wrong. The rule is applied to each run, and the
//   published call is the strictest of the runs. The page shows run 1 of the example questions.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { buildIndex, message, search, SHOWN, type Saved, type SavedAnswer } from "../src/engine.ts";

const MODEL = "claude-opus-5-6", EFFORT = "high", AT_ONCE = 10;
const root = new URL("..", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, root), "utf8");
const run = promisify(execFile);
const ix = buildIndex(JSON.parse(read("public/data/corpus.json")));
const checks: string[] = JSON.parse(read("pipeline/check.json")).questions.map((x: any) => x.q);
const examples: string[] = JSON.parse(read("pipeline/desk.json")).questions.map((x: any) => x.q);
const prompt = read("pipeline/prompt.md");
const cwd = mkdtempSync(join(tmpdir(), "tax-desk-"));   // an empty folder: nothing from this repo is in reach
const env = { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };

async function ask(q: string): Promise<SavedAnswer> {
  const shown = search(ix, q, SHOWN).map((h) => h.p);
  const args = ["-p", "--model", MODEL, "--effort", EFFORT, "--safe-mode", "--tools", "", "--strict-mcp-config",
    "--no-session-persistence", "--system-prompt", prompt, "--output-format", "json", message(q, shown)];
  for (let attempt = 1; ; attempt++) {
    try {
      const child = run("claude", args, { cwd, env, timeout: 120_000 });
      child.child.stdin?.end();
      const out = JSON.parse((await child).stdout);
      if (out.is_error || !out.modelUsage?.[MODEL]) throw new Error(`CLI error or another model: ${Object.keys(out.modelUsage ?? {})}`);
      return { q, shown: shown.map((p) => p.id), raw: out.result };
    } catch (e) {
      if (attempt === 3) throw e;
      console.error(`CLI failed, trying again: ${q}`);
    }
  }
}

const times = Number(process.argv[2] ?? 3);
const cli = (await run("claude", ["--version"])).stdout.trim();
const saved: Saved = { model: MODEL, effort: EFFORT, cli, date: new Date().toLocaleDateString("en-CA"), prompt, runs: [] };
for (let r = 0; r < times; r++) {
  const started = new Date().toISOString(), all = [...checks, ...examples], got: SavedAnswer[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < all.length) { const i = next++; got[i] = await ask(all[i]); }
  }));
  saved.runs.push({ started, check: got.slice(0, checks.length), examples: got.slice(checks.length) });
  console.log(`run ${r + 1} done`);
}
writeFileSync(new URL("public/data/claude.json", root), JSON.stringify(saved, null, 1));
