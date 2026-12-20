import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const project = fileURLToPath(new URL("../", import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [react(), {
    name: "shared-tab-loading",
    transformIndexHtml() {
      const source = readFileSync(new URL("../index.html", import.meta.url), "utf8");
      const css = source.match(/<style>([\s\S]*?\.rl-stage[\s\S]*?)<\/style>/)?.[1];
      if (!css) throw new Error("Estilos da tela de carregamento ausentes");
      return [{ tag: "style", children: css, injectTo: "head-prepend" }];
    },
  }],
  server: { host: "localhost", port: 5190, strictPort: true, fs: { allow: [project] } },
  css: { postcss: project },
  build: { outDir: "../dist-dashboard", emptyOutDir: true },
});
