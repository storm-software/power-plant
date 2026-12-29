import { defineConfig } from "vitest/config";

export default defineConfig(() => ({
  resolve: {
    tsconfigPaths: true
  },
  root: import.meta.dirname,
  cacheDir: "../../../node_modules/.vite/packages/generators/graphql-codegen",
  test: {
    name: "graphql-codegen",
    watch: false,
    globals: true,
    environment: "node",
    include: ["{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    reporters: ["default"],
    coverage: {
      reportsDirectory: "../../../coverage/packages/generators/graphql-codegen",
      provider: "v8" as const
    }
  }
}));
