/* -------------------------------------------------------------------

                  🗲 Storm Software - Power Plant

 This code was released as part of the Power Plant project. Power Plant
 is maintained by Storm Software under the Apache-2.0 license, and is
 free for commercial and private use. For more information, please visit
 our licensing page at https://stormsoftware.com/licenses/projects/power-plant.

 Website:                  https://stormsoftware.com
 Repository:               https://github.com/storm-software/power-plant
 Documentation:            https://docs.stormsoftware.com/projects/power-plant
 Contact:                  https://stormsoftware.com/contact

 SPDX-License-Identifier:  Apache-2.0

 ------------------------------------------------------------------- */

import { plugin as tsdown } from "@powerlines/plugin-tsdown";
import { defineConfig } from "powerlines/config";

const config = defineConfig({
  input: [
    "src/index.ts",
    "src/codegen.ts",
    "src/zod.ts",
    "src/valibot.ts",
    "src/deepkit.ts",
    "src/storage/index.ts"
  ],
  output: {
    format: ["cjs", "esm"],
    minify: false
  },
  resolve: {
    external: [
      "@deepkit/type-spec",
      "@deepkit/type",
      "@deepkit/core",
      "@standard-schema/spec",
      "@stryke/*",
      "@valibot/to-json-schema",
      "zod",
      "valibot",
      "effect",
      "effect/JsonSchema",
      "effect/Schema",
      "defu",
      "esbuild",
      "jiti",
      "typescript",
      "unstorage",
      "untyped"
    ],
    noExternal: ["@deepkit/type-compiler"]
  },
  plugins: [tsdown()]
});

export default config;
