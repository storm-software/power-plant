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

import { format } from "prettier";
import javaPlugin from "prettier-plugin-java";
import { createFormatter } from "../core/helpers/format";

/**
 * A Power Plant formatter that runs [Prettier](https://github.com/jhipster/prettier-java) over the generated `.java` documents.
 *
 * @remarks
 * No Java installation is needed. Source that does not parse throws, which stops invalid Java from reaching the output.
 */
export const formatJava = createFormatter("Java", [".java"], async source =>
  format(source, { parser: "java", plugins: [javaPlugin] })
);
