import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { sourceResolve } from "../../vitest.shared.ts";

export default defineConfig({
  ...sourceResolve,
  plugins: [react(), tailwindcss()],
  // The local server permits fonts served from its own origin.
  build: { assetsInlineLimit: 0 },
  preview: { host: "127.0.0.1" },
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": "http://127.0.0.1:7317",
      "/ws": { target: "ws://127.0.0.1:7317", ws: true },
    },
  },
});
