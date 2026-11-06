import { defineConfig } from "vitest/config";
import "dotenv/config";
export default defineConfig({
  test: {
    include: ["tests/finance/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30000,
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"),
    },
  },
});
