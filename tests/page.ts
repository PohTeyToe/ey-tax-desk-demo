// Loads the real page (index.html and src/main.ts) in jsdom, so tests type and click like a visitor.
// DESK_ROOT=/path/to/another/checkout runs the same tests against that version of the page.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { JSDOM } from "jsdom";

export const ROOT = resolve(process.env.DESK_ROOT ?? new URL("..", import.meta.url).pathname);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let vite: ViteDevServer | null = null;

export async function openPage({ reduced = true } = {}) {
  const html = readFileSync(`${ROOT}/index.html`, "utf8").replace(/<script type="module".*<\/script>/, "");
  const { window } = new JSDOM(html, { url: "http://desk.test/", pretendToBeVisual: true });
  const errors: string[] = [];
  window.addEventListener("error", (e: any) => { errors.push(String(e.error ?? e.message)); e.preventDefault(); });
  const g = globalThis as any;
  Object.assign(g, {
    window, document: window.document, HTMLElement: window.HTMLElement,
    matchMedia: () => ({ matches: reduced }),
    ResizeObserver: class { observe() {} },
    fetch: async (url: string) => ({ json: async () => JSON.parse(readFileSync(`${ROOT}/public${url}`, "utf8")) }),
  });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  vite ??= await createServer({ root: ROOT, configFile: false, appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
  vite.moduleGraph.invalidateAll();
  await vite.ssrLoadModule("/src/main.ts");

  const $ = (id: string) => window.document.getElementById(id)!;
  const click = (el: Element) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  return {
    $, click, errors,
    text: (id: string) => $(id).textContent!.replace(/\s+/g, " ").trim(),
    chip: (name: string) => click([...$("qchips").children].find((b) => b.textContent === name)!),
    press: (group: string, data: string) => click($(group).querySelector(`[${data}]`)!),
    /** Type into "Ask your own" without waiting for the result. */
    type(value: string) {
      if (($("ownForm") as HTMLElement).hidden) click($("ownBtn"));
      ($("ownInput") as HTMLInputElement).value = value;
      $("ownInput").dispatchEvent(new window.Event("input", { bubbles: true }));
    },
    close: () => window.close(),
  };
}
export const closeServer = () => vite?.close();
