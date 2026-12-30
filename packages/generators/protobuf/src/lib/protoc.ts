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

import { create, toBinary } from "@bufbuild/protobuf";
import { FileDescriptorSetSchema } from "@bufbuild/protobuf/wkt";
import type { GeneratedDocument } from "@power-plant/core";
import { useExecution } from "@power-plant/core";
import { runProtoc, withTempDirectory } from "@power-plant/protobuf-input";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { toDocument } from "./plugin";

export interface ProtocOptions {
  /**
   * The outputs to generate, as a map of output names to their options.
   *
   * @remarks
   * The name is the part before `_out` in the `protoc` flag, so `{ python: "" }` is the same as `--python_out`.
   */
  outputs: Record<string, string>;

  /**
   * The executables of additional compiler plugins, as a map of output names to paths.
   */
  plugins?: Record<string, string>;
}

/**
 * Generates files with the outputs of `protoc` and its plugins.
 *
 * @param spec - The compiled definitions.
 * @param options - The outputs and plugins to run.
 * @param protocPath - The path of the `protoc` executable.
 * @returns The generated documents, indexed by path.
 */
export async function generateWithProtoc(
  spec: ProtobufSchema,
  options: ProtocOptions,
  protocPath?: string
): Promise<Record<string, GeneratedDocument>> {
  const { cwd, logger } = useExecution();
  const outputs = Object.entries(options.outputs);
  const plugins = Object.entries(options.plugins ?? {});
  for (const [name] of [...outputs, ...plugins]) {
    if (!/^[\w-]+$/.test(name)) {
      throw new Error(`The protoc output name "${name}" is not valid.`);
    }
  }

  if (outputs.length === 0 || spec.fileToGenerate.length === 0) {
    return {};
  }

  return withTempDirectory(async directory => {
    const descriptors = join(directory, "descriptors.binpb");
    const output = join(directory, "output");
    await mkdir(output);
    await writeFile(
      descriptors,
      toBinary(
        FileDescriptorSetSchema,
        create(FileDescriptorSetSchema, { file: spec.protoFile })
      )
    );

    await runProtoc(
      [
        `--descriptor_set_in=${descriptors}`,
        ...plugins.map(
          ([name, path]) => `--plugin=protoc-gen-${name}=${resolve(cwd, path)}`
        ),
        ...outputs.flatMap(([name, parameter]) => [
          `--${name}_out=${output}`,
          ...(parameter ? [`--${name}_opt=${parameter}`] : [])
        ]),
        ...spec.fileToGenerate
      ],
      cwd,
      protocPath
    );

    const documents: Record<string, GeneratedDocument> = {};
    for (const entry of await readdir(output, {
      recursive: true,
      withFileTypes: true
    })) {
      if (!entry.isFile()) {
        continue;
      }

      const file = join(entry.parentPath, entry.name);
      const path = relative(output, file).split(sep).join("/");
      try {
        documents[path] = toDocument(
          path,
          new TextDecoder("utf-8", { fatal: true }).decode(
            await readFile(file)
          ),
          "protoc"
        );
      } catch (error) {
        if (!(error instanceof TypeError)) {
          throw error;
        }

        logger.warn(
          `Skipped "${path}", because only text files can be generated.`
        );
      }
    }

    return documents;
  });
}
