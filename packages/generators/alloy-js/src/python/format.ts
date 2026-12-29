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

import { format } from "@wasm-fmt/ruff_fmt";
import { createFormatter } from "../core/helpers/format";

/**
 * A Power Plant formatter that runs [Ruff](https://docs.astral.sh/ruff/formatter/) over the generated `.py` and `.pyi` documents.
 *
 * @remarks
 * Ruff is compiled to WebAssembly, so no Python installation is needed. Source that does not parse throws, which stops invalid Python from reaching the output.
 */
export const formatPython = createFormatter(
  "Python",
  [".py", ".pyi"],
  (source, path) => format(source, path)
);
