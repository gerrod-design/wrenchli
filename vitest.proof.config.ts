import { defineConfig } from "vitest/config";

// Standalone config for the MCP key-flow end-to-end proofs. Kept apart
// from vitest.config.ts so the app suite (and its baseline) is untouched;
// the proofs import the edge-function modules directly with mocked
// wiring, the same style as the Deno suites.
export default defineConfig({
  test: {
    include: ["proofs/**/*.test.ts"],
    environment: "node",
  },
});
