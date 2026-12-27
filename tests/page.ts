// Loads the real page (index.html and src/main.ts) in jsdom, so tests type and click like a visitor.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { JSDOM } from "jsdom";
import { fillNumbers } from "../pipeline/numbers.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let vite: ViteDevServer | null = null;

export async function openPage({ reduced = true, broken = "" } = {}) {
  const html = fillNumbers(readFileSync(`${ROOT}/index.html`, "utf8")).replace(/<script type="module".*<\/script>/, "");
  const { window } = new JSDOM(html, { url: "http://desk.test/", pretendToBeVisual: true });
  const errors: string[] = [];
  window.addEventListener("error", (e: any) => { errors.push(String(e.error ?? e.message)); e.preventDefault(); });
  const g = globalThis as any;
  Object.assign(g, {
    window, document: window.document, HTMLElement: window.HTMLElement,
    matchMedia: () => ({ matches: reduced }),
    ResizeObserver: class { observe() {} },
    fetch: async (url: string) => ({ ok: !broken || !url.includes(broken), status: 200, json: async () => JSON.parse(readFileSync(`${ROOT}/public${url}`, "utf8")) }),
  });
  vite ??= await createServer({ root: ROOT, configFile: false, appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
  vite.moduleGraph.invalidateAll();
  const load = vite.ssrLoadModule("/src/main.ts");
  await (broken ? load.catch((e) => { errors.push(String(e)); }) : load);

  const $ = (id: string) => window.document.getElementById(id)!;
  const click = (el: Element) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  return {
    $, click, errors, doc: window.document,
    text: (id: string) => $(id).textContent!.replace(/\s+/g, " ").trim(),
    chip: (name: string) => click([...$("qchips").children].find((b) => b.textContent === name)!),
    press: (group: string, data: string) => click($(group).querySelector(`[${data}]`)!),
    /** Type into the question box without sending it. */
    type(value: string) {
      ($("askInput") as HTMLInputElement).value = value;
      $("askInput").dispatchEvent(new window.Event("input", { bubbles: true }));
    },
    key: (key: string) => $("askInput").dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
    send: () => $("ask").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })),
    listed: () => [...$("options").children].map((o) => o.textContent!),
    close: () => window.close(),
  };
}
export const closeServer = () => vite?.close();
