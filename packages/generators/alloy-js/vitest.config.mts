import { transformAsync } from "@babel/core";
import { nxCopyAssetsPlugin } from "@nx/vite/plugins/nx-copy-assets.plugin";
import { nxViteTsPaths } from "@nx/vite/plugins/nx-tsconfig-paths.plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: "../../../node_modules/.vite/packages/generators/alloy-js",
  plugins: [
    {
      name: "alloy-js",
      enforce: "pre" as const,
      async transform(code: string, id: string) {
        if (!id.endsWith(".tsx")) {
          return null;
        }

        const result = await transformAsync(code, {
          filename: id,
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          presets: ["@babel/preset-typescript", "@alloy-js/babel-preset"]
        });

        return result?.code ? { code: result.code, map: result.map } : null;
      }
    },
    nxViteTsPaths(),
    nxCopyAssetsPlugin(["*.md"])
  ],
  test: {
    name: "alloy-js",
    watch: false,
    globals: true,
    environment: "node",
    include: ["{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    reporters: ["default"],
    coverage: {
      reportsDirectory: "../../../coverage/packages/generators/alloy-js",
      provider: "v8" as const
    }
  }
}));
