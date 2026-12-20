import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const project = fileURLToPath(new URL("../", import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { host: "localhost", port: 5190, strictPort: true, fs: { allow: [project] } },
  css: { postcss: project },
  build: { outDir: "../dist-dashboard", emptyOutDir: true },
});
