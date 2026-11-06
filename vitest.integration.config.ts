import { defineConfig } from "vitest/config";
import "dotenv/config";
export default defineConfig({
  test: { include: ["tests/integration/**/*.test.ts"], fileParallelism: false },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"),
    },
  },
});
