import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/tests/**/*.test.ts", "src/tests/**/*.test.tsx", "supabase/tests/**/*.test.ts"],
    exclude: ["src/tests/e2e/**"],
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/domain/**/*.ts", "src/engines/**/*.ts"],
      exclude: ["src/engines/contracts.ts", "**/*.d.ts"],
      thresholds: {
        lines: 95,
        functions: 95,
        statements: 95,
      },
    },
  },
});
