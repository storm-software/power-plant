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

import { getBuffer } from "@dprint/terraform";
import { createDprintFormat } from "../core/helpers/dprint";
import { createFormatter } from "../core/helpers/format";

const format = createDprintFormat(getBuffer);

/**
 * A Power Plant formatter that applies the `terraform fmt` style to the generated `.tf`, `.tfvars`, `.tofu` and `.hcl` documents.
 *
 * @remarks
 * The formatter is compiled to WebAssembly, so no Terraform installation is needed. Source that does not parse throws, which stops invalid HCL from reaching the output.
 */
export const formatHCL = createFormatter(
  "HCL",
  [".tf", ".tfvars", ".tofu", ".hcl"],
  // The style is the same for every HCL file, but the plugin only accepts some extensions.
  source => format(source, "main.tf")
);
