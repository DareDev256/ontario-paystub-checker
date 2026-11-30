import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["packages/*/test/**/*.test.ts", "corpus/**/*.test.ts", "web/src/**/*.test.ts"], testTimeout: 30000 } });
