import { defineConfig } from "vitest/config";

export default defineConfig(() => ({
  resolve: {
    tsconfigPaths: true
  },
  root: import.meta.dirname,
  cacheDir:
    "../../../node_modules/.vite/packages/generators/content-collections",
  test: {
    name: "content-collections",
    watch: false,
    globals: true,
    environment: "node",
    include: ["{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    reporters: ["default"],
    coverage: {
      reportsDirectory:
        "../../../coverage/packages/generators/content-collections",
      provider: "v8" as const
    }
  }
}));
