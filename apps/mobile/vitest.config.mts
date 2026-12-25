import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

/** Plain-logic tests only: native modules are mocked per test, and nothing renders. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
})
