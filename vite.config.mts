import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

const { port } = JSON.parse(readFileSync("settings.json", "utf8").replace(/^\uFEFF/, "")) as { port: number };
const server = `http://127.0.0.1:${port}`;

export default defineConfig({
  plugins: [react({ jsxImportSource: "@/i18n" })],
  resolve: { alias: { "@": path.resolve("src") } },
  build: { outDir: "dist/web", emptyOutDir: true, target: "es2022", rollupOptions: { input: ["index.html", "explorer.html"] } },
  // npm run dev: the page with every change at once, on top of the program that is running.
  server: { host: "127.0.0.1", proxy: { "/api": { target: server, ws: true, changeOrigin: true, configure: (proxy) => {
    const same = (request: { setHeader: (name: string, value: string) => void }) => request.setHeader("origin", server);
    proxy.on("proxyReq", same).on("proxyReqWs", same);
  } } } },
});
