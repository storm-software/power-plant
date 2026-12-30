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

import { useExecution } from "@power-plant/core";
import { mapStorageToFileSystem } from "@power-plant/schema/storage";
import { extractFileReference } from "@stryke/convert/extract-file-reference";
import { findFileExtensionSafe } from "@stryke/path/find";
import { load } from "@stryke/resolve/load";
import { isURLReference } from "@stryke/resolve/type-checks";
import type { URLResolveOptions } from "@stryke/resolve/types";
import { posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Storage, StorageValue } from "unstorage";
import type { Options } from "./types";

/**
 * Finds the storage to read a local file from, or `undefined` if it should be read from disk.
 */
async function findStorage(
  path: string,
  options: Options
): Promise<Storage<StorageValue> | undefined> {
  if (options.inputStorage) {
    return options.inputStorage;
  }

  const { cwd, storage } = useExecution();

  // The default storage is the working directory on disk.
  const { base } = (storage.getMount(path).driver.options ?? {}) as {
    base?: string;
  };

  return base !== cwd && (await storage.hasItem(path)) ? storage : undefined;
}

/**
 * Reads the specification from an Unstorage driver, the file system, or a remote reference.
 *
 * @see https://unstorage.unjs.io/drivers
 * @see https://github.com/unjs/unstorage
 *
 * @param options - The options for the input.
 * @returns The specification.
 */
export async function input<TSpec>(options: Options): Promise<TSpec> {
  const { inputPath, allowedExtensions } = options;

  const fileReference = extractFileReference(
    inputPath instanceof URL ? inputPath.href : inputPath
  );
  if (!fileReference?.file) {
    throw new Error(
      "Invalid input path provided. Please provide a file path, a URL, or a file reference."
    );
  }

  const file = fileReference.file.startsWith("file:")
    ? fileURLToPath(fileReference.file)
    : fileReference.file;

  const extension = findFileExtensionSafe(file);
  if (
    allowedExtensions?.length &&
    extension &&
    !allowedExtensions
      .map(allowed => allowed.toLowerCase().replace(/^\./, "")) // remove leading dot
      .includes(extension)
  ) {
    throw new Error(`Invalid extension provided in input path: ${extension}`);
  }

  const { cwd } = useExecution();

  if (isURLReference(file)) {
    const { fetch, headers } = options as URLResolveOptions;

    return load<TSpec>(fileReference, { cwd, fetch, headers });
  }

  const path = posix.resolve("/", file.replace(/\\/g, "/"));
  const storage = await findStorage(path, options);
  if (!storage) {
    return load<TSpec>({ ...fileReference, file: resolve(cwd, file) }, { cwd });
  }

  return load<TSpec>(
    { ...fileReference, file: path },
    { cwd, fs: mapStorageToFileSystem(storage) }
  );
}
