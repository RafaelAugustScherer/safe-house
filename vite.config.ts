import { defineConfig } from "vite";

export default defineConfig({
  build: { outDir: "dist", chunkSizeWarningLimit: 1500 },
  test: { include: ["src/**/*.test.ts"] },
});
