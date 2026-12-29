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

import { extractFileReference } from "@stryke/convert/extract-file-reference";
import { load as loadFile } from "@stryke/resolve/load";
import { isFileReference, isURLReference } from "@stryke/resolve/type-checks";
import type { InferLoadOptions, LoadReference } from "@stryke/resolve/types";
import { createJiti } from "jiti";

/**
 * Loads the value a reference points to.
 *
 * @remarks
 * Packages and local scripts are imported directly, because `@stryke/resolve` can not evaluate a module that is referenced by its package name or a relative path. Remote references and data files are passed on to it.
 *
 * @param reference - The reference to load.
 * @param options - The options used to resolve the reference.
 * @returns A promise that resolves to the referenced export.
 */
export async function load<T>(
  reference: LoadReference,
  options: InferLoadOptions<LoadReference> = {}
): Promise<T> {
  if (
    reference instanceof URL ||
    isURLReference(isFileReference(reference) ? reference.file : reference)
  ) {
    return loadFile<T>(reference, options);
  }

  const fileReference = extractFileReference(reference);
  if (
    !fileReference?.file ||
    /\.(?:json[c5]?|ya?ml|toml)$/i.test(fileReference.file)
  ) {
    return loadFile<T>(reference, options);
  }

  const name = fileReference.export ?? "default";
  const module = await createJiti(options.cwd ?? process.cwd()).import<
    Record<string, T>
  >(fileReference.file);
  if (module[name] === undefined) {
    throw new Error(
      `The module "${fileReference.file}" does not have a "${name}" export.`
    );
  }

  return module[name];
}
