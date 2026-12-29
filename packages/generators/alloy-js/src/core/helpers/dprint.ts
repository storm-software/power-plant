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

import type { Formatter } from "@dprint/formatter";
import { createFromBuffer } from "@dprint/formatter";

/**
 * Creates a source formatter from a [dprint](https://dprint.dev) WebAssembly plugin.
 *
 * @remarks
 * The plugin is loaded the first time it is used, and then reused.
 *
 * @param getPlugin - Reads the WebAssembly plugin.
 * @param config - The plugin configuration.
 * @returns A function that formats the source of a single file.
 */
export function createDprintFormat(
  getPlugin: () => Parameters<typeof createFromBuffer>[0],
  config: Record<string, unknown> = {}
): (source: string, path: string) => string {
  let formatter: Formatter | undefined;

  return (source, path) => {
    if (!formatter) {
      formatter = createFromBuffer(getPlugin());
      formatter.setConfig({}, config);
    }

    return formatter.formatText({ filePath: path, fileText: source });
  };
}
