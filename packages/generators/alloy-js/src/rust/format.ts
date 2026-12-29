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

import { getBuffer } from "@dprint/rustfmt";
import { createDprintFormat } from "../core/helpers/dprint";
import { createFormatter } from "../core/helpers/format";

/**
 * A Power Plant formatter that runs [rustfmt](https://github.com/rust-lang/rustfmt) over the generated `.rs` documents.
 *
 * @remarks
 * This is Rust's own formatter compiled to WebAssembly, so no Rust installation is needed. Source that does not parse throws, which stops invalid Rust from reaching the output.
 */
export const formatRust = createFormatter(
  "Rust",
  [".rs"],
  // ponytail: always the default edition of `CrateDirectory`. Read it from the generated `Cargo.toml` if crates on other editions need their own style.
  createDprintFormat(getBuffer, { edition: "2021" })
);
