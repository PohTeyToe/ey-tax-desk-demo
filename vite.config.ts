import { defineConfig } from "vite";
import { fillNumbers } from "./pipeline/numbers.ts";
export default defineConfig({
  build: { target: "es2022" },
  plugins: [{ name: "numbers", transformIndexHtml: { order: "pre", handler: fillNumbers } }],
});
