import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Relative base + hash routes: the built site works from any path (GitHub Pages
// serves it under /<repo>/) with no server-side rewrites.
export default defineConfig({
  base: "./",
  plugins: [react()],
  test: {
    environment: "node",
  },
});
