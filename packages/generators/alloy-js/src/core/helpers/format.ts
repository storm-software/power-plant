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

/**
 * Creates a Power Plant formatter that runs a source formatter over the generated documents of one language.
 *
 * @remarks
 * Source that the formatter rejects throws, which stops invalid code from reaching the output. Documents with other file extensions are left alone.
 *
 * @param language - The name of the language, used in error messages.
 * @param extensions - The file extensions to format, including the leading dot.
 * @param format - Formats the source of a single document.
 * @returns The formatter function.
 */
export function createFormatter(
  language: string,
  extensions: string[],
  format: (source: string, path: string) => string | Promise<string>
): FormatterFunction<any, any> {
  return async (_spec, _options, documents) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(documents).map(async ([key, document]) => {
          if (
            !document.chunks?.length ||
            !extensions.some(extension => document.path.endsWith(extension))
          ) {
            return [key, document] as const;
          }

          const source = document.chunks
            .map(chunk => chunk.content ?? "")
            .join("");
          try {
            return [
              key,
              {
                ...document,
                chunks: [
                  {
                    ...document.chunks[0],
                    content: await format(source, document.path)
                  }
                ]
              }
            ] as const;
          } catch (error) {
            throw new Error(
              `Generated ${language} source is invalid in ${document.path}: ${String(error)}`,
              { cause: error }
            );
          }
        })
      )
    );
}
