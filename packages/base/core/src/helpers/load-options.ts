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

import type { InferLoadOptions, LoadReference } from "@stryke/resolve/types";

/**
 * Picks the options that are used to load a reference.
 *
 * @remarks
 * `load` passes the options that it does not know on to `esbuild`, which rejects options such as `storage` or `outputPath`.
 *
 * @param options - The options provided to the generator.
 * @returns The options to pass to `load`.
 */
export function getLoadOptions(
  options: object
): InferLoadOptions<LoadReference> {
  const { cwd, fetch, headers } =
    options as InferLoadOptions<`https://${string}`>;

  return { cwd, fetch, headers };
}
