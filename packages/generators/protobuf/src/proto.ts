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

import { defineGenerator, useExecution } from "@power-plant/core";
import type { Compiler } from "@power-plant/protobuf-input";
import { compile, withTempDirectory } from "@power-plant/protobuf-input";
import type { JsonSchema } from "@power-plant/schema";
import { extractSchemaWithSource } from "@power-plant/schema";
import { readFile, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import packageJson from "../package.json";
import type { ExistingFile } from "./lib/existing";
import { readExistingFile } from "./lib/existing";
import { toDocument } from "./lib/plugin";
import { schemaToProto } from "./lib/schema-to-proto";

export interface Options {
  /**
   * The package of the generated file, such as `acme.v1`.
   */
  package?: string;

  /**
   * The name of the root message.
   *
   * @defaultValue the title of the schema
   */
  message?: string;

  /**
   * The path of the generated file, relative to the output directory.
   *
   * @remarks
   * Field numbers are read from this file when it exists, so keep it in version control.
   *
   * @defaultValue `"schema.proto"`
   */
  outputFile?: string;

  /**
   * The compiler that reads the existing file.
   *
   * @defaultValue `"protoc"`
   */
  compiler?: Compiler;

  /**
   * The path of the `protoc` executable.
   *
   * @defaultValue `protoc` on the `PATH`
   */
  protocPath?: string;
}

/**
 * Reads the file that is about to be replaced, from the location the output writes to.
 */
async function readOutputFile(
  outputFile: string,
  options: object
): Promise<string | undefined> {
  const { outputPath, outputStorage } = options as {
    outputPath?: string;
    outputStorage?: { getItem: (key: string) => Promise<unknown> };
  };

  if (outputPath && !outputStorage) {
    return readFile(join(outputPath, outputFile), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
          return undefined;
        }

        throw error;
      }
    );
  }

  const content = await (outputStorage ?? useExecution().storage).getItem(
    outputFile
  );

  return content === null || content === undefined
    ? undefined
    : String(content);
}

async function compileExisting(
  content: string,
  { outputFile = "schema.proto", compiler, protocPath }: Options
): Promise<ExistingFile> {
  const name = basename(outputFile);
  const spec = await withTempDirectory(async directory => {
    const file = join(directory, name);
    await writeFile(file, content);

    return compile([file], directory, { compiler, protocPath });
  }).catch((error: unknown) => {
    throw new Error(
      `The existing file "${outputFile}" could not be compiled, so its field numbers can not be kept:\n${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error }
    );
  });

  const file = spec.protoFile.find(({ name: fileName }) => fileName === name)!;
  if (
    file.service.length > 0 ||
    file.extension.length > 0 ||
    file.dependency.length > 0
  ) {
    throw new Error(
      `The existing file "${outputFile}" contains services, extensions, or imports, which would be lost. Move them to another file.`
    );
  }

  return readExistingFile(file);
}

/**
 * The `.proto` generator.
 *
 * Writes a `.proto` file from a schema, and keeps the field numbers of the file it replaces.
 *
 * @see https://protobuf.dev/programming-guides/proto3/
 */
export default defineGenerator<JsonSchema, Options, void>({
  meta: {
    name: "protobuf-proto",
    title: "Protocol Buffers Definition",
    description:
      "A generator that writes a Protocol Buffers definition (`.proto`) from a schema, with stable field numbers.",
    version: packageJson.version,
    tags: ["protobuf", "proto"],
    links: [
      {
        href: "https://protobuf.dev/programming-guides/proto3/",
        description: "Protocol Buffers Language Guide"
      }
    ]
  },
  generator: async (spec, options) => {
    const { outputFile = "schema.proto", message, package: name } = options;
    if (!outputFile.endsWith(".proto") || isAbsolute(outputFile)) {
      throw new Error(
        `The \`outputFile\` option has to be a relative path that ends in \`.proto\`, but it is "${outputFile}".`
      );
    }

    if (name !== undefined && !/^[a-z_]\w*(?:\.[a-z_]\w*)*$/i.test(name)) {
      throw new Error(`The package name "${name}" is not valid.`);
    }

    // The specification can also be a Zod, Valibot, or Effect schema.
    const [{ schema }, content] = await Promise.all([
      extractSchemaWithSource(spec),
      readOutputFile(outputFile, options)
    ]);

    return {
      [outputFile]: toDocument(
        outputFile,
        schemaToProto(schema, {
          package: name,
          message,
          existing: content?.trim()
            ? await compileExisting(content, options)
            : undefined
        }),
        "protobuf-proto"
      )
    };
  }
});
