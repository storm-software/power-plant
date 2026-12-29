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

import type { FormatterFunction } from "@power-plant/core";
import { format } from "@wasm-fmt/gofmt";

/**
 * A Power Plant formatter that runs `gofmt` over the generated `.go` documents.
 *
 * @remarks
 * This is Go's own formatter compiled to WebAssembly, so no Go installation is needed. Source that does not parse throws, which stops invalid Go from reaching the output.
 *
 * @param _spec - The specification used to generate the documents.
 * @param _options - The options used to generate the documents.
 * @param documents - The generated documents.
 * @returns The documents with formatted Go source.
 */
export const formatGo: FormatterFunction<any, any> = (
  _spec,
  _options,
  documents
) =>
  Object.fromEntries(
    Object.entries(documents).map(([key, document]) => {
      if (!document.path.endsWith(".go") || !document.chunks?.length) {
        return [key, document];
      }

      const source = document.chunks.map(chunk => chunk.content ?? "").join("");
      try {
        return [
          key,
          {
            ...document,
            chunks: [{ ...document.chunks[0], content: format(source) }]
          }
        ];
      } catch (error) {
        throw new Error(
          `Generated Go source is invalid in ${document.path}: ${String(error)}`,
          { cause: error }
        );
      }
    })
  );
