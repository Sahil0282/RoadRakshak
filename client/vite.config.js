import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// Vite config for the React (plain JavaScript) client.
// R12 — the Next app used the "@/*" -> "./src/*" path alias in tsconfig.json.
// We reproduce it here so imports like `import x from "@/lib/scoring"` keep working
// unchanged when components are migrated in Phase 4.
// R14 — Tailwind v4 runs through the official @tailwindcss/vite plugin (the Next
// app used @tailwindcss/postcss; same engine, different build hook).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    // Deterministic dev URL every run. strictPort makes Vite FAIL LOUDLY if 5180
    // is taken instead of silently drifting to another port (which would break the
    // server's CORS allowlist). 5180 chosen to avoid the common 5173/5174 range.
    port: 5180,
    strictPort: true,
  },
});
