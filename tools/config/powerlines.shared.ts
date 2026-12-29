/* -------------------------------------------------------------------

                  🗲 Storm Software - Shell Shock

 This code was released as part of the Shell Shock project. Shell Shock
 is maintained by Storm Software under the Apache-2.0 license, and is
 free for commercial and private use. For more information, please visit
 our licensing page at https://stormsoftware.com/licenses/projects/shell-shock.

 Website:                  https://stormsoftware.com
 Repository:               https://github.com/storm-software/shell-shock
 Documentation:            https://docs.stormsoftware.com/projects/shell-shock
 Contact:                  https://stormsoftware.com/contact

 SPDX-License-Identifier:  Apache-2.0

 ------------------------------------------------------------------- */

import type { UserConfig } from "powerlines";
import { defineConfig as definePowerlinesConfig } from "powerlines/config";

export type PowerlinesOptions = Partial<UserConfig> & Pick<UserConfig, "name">;

/**
 * Makes default imports in the CJS output respect the `__esModule` flag.
 *
 * @remarks
 * Every package here sets `"type": "module"`, so Rolldown calls its `__toESM` helper in Node mode, where a default import is always the whole `module.exports` object. Without Node mode it is `module.exports.default` when the dependency was compiled from ESM, and `module.exports` otherwise. Rolldown has no option for this, so the check is removed from the helper.
 *
 * @see https://rolldown.rs/in-depth/bundling-cjs
 */
export const cjsDefaultInterop = {
  name: "power-plant:cjs-default-interop",
  renderChunk(code: string, _chunk: unknown, options: { format: string }) {
    if (options.format !== "cjs" || !code.includes("var __toESM =")) {
      return null;
    }

    // Powerlines registers this plugin twice, so an already patched helper is fine
    const result = code.replace("__copyProps(isNodeMode || ", "__copyProps(");
    if (!result.includes("__copyProps(!mod || !mod.__esModule")) {
      throw new Error(
        "Rolldown's `__toESM` helper has changed. Update `cjsDefaultInterop` in tools/config/powerlines.shared.ts."
      );
    }

    return result;
  }
};

export const DEFAULT_OPTIONS: Omit<Partial<UserConfig>, "name"> = {
  skipCache: true,
  platform: "node",
  resolve: {
    skipNodeModulesBundle: true
  },
  output: {
    format: ["cjs", "esm"],
    minify: false
  }
};

function withDefaults(
  options: PowerlinesOptions & { tsdown?: { plugins?: unknown[] } }
) {
  return {
    ...DEFAULT_OPTIONS,
    ...options,
    // Merged so that packages setting their own `tsdown` options keep the plugin
    tsdown: {
      ...options.tsdown,
      plugins: [cjsDefaultInterop, ...(options.tsdown?.plugins ?? [])]
    }
  };
}

export function defineConfig(
  options: PowerlinesOptions | PowerlinesOptions[]
): UserConfig | UserConfig[] {
  return Array.isArray(options)
    ? definePowerlinesConfig(options.map(withDefaults))
    : definePowerlinesConfig(withDefaults(options));
}

export default defineConfig(DEFAULT_OPTIONS);
