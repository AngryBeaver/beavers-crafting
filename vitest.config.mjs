import { defineConfig } from "vitest/config";

// unit tests of the 5.0 core (src/core): plain TypeScript, no Foundry
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
