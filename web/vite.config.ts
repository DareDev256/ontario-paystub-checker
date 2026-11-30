import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
export default defineConfig({
  plugins: [react()],
  build: { target: "es2022", rollupOptions: { input: { main: resolve(__dirname, "index.html"), privacy: resolve(__dirname, "privacy.html"), how: resolve(__dirname, "how-it-works.html"), clock: resolve(__dirname, "clock.html") } } },
  server: { fs: { allow: [".."] } },
});
