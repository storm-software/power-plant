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

import { create } from "@bufbuild/protobuf";
import type { FileDescriptorProto } from "@bufbuild/protobuf/wkt";
import { CodeGeneratorRequestSchema } from "@bufbuild/protobuf/wkt";
import { useExecution } from "@power-plant/core";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import { toArray } from "@stryke/convert/to-array";
import { glob, stat } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, compileWithBuf, redact } from "./compile";
import { readReflection } from "./reflection";
import type { Options } from "./types";

const URL_PATTERN = /^(?:[a-z][a-z\d+.-]*:\/\/|git@)/i;
const ARCHIVE_PATTERN = /\.(?:git|tar|tar\.gz|tgz|tar\.zst|zip)(?:#.*)?$/i;
const REGISTRY_PATTERN =
  /^[\w-]+(?:\.[\w-]+)+\/[\w.-]+\/[\w.-]+(?::[\w./-]+)?$/;

async function statSafe(path: string) {
  return stat(path).catch(() => undefined);
}

/**
 * Determines whether a source has to be fetched or unpacked by Buf.
 */
async function isBufSource(source: string, cwd: string): Promise<boolean> {
  if (source.startsWith("file:")) {
    return false;
  }

  if (URL_PATTERN.test(source) || ARCHIVE_PATTERN.test(source)) {
    return true;
  }

  // A registry module looks like a relative path, so local files come first.
  return (
    REGISTRY_PATTERN.test(source) &&
    !source.endsWith(".proto") &&
    !(await statSafe(resolve(cwd, source)))
  );
}

/**
 * Expands a file, directory, or glob to the absolute paths of its `.proto` files.
 */
async function expand(source: string, cwd: string): Promise<string[]> {
  const path = resolve(
    cwd,
    source.startsWith("file:") ? fileURLToPath(source) : source
  );
  const info = await statSafe(path);
  if (info?.isFile()) {
    return [path];
  }

  const base = info ? path : cwd;
  const files: string[] = [];
  for await (const entry of glob(info ? "**/*.proto" : source, { cwd: base })) {
    const file = resolve(base, entry);
    if (
      file.endsWith(".proto") &&
      !relative(base, file).split(sep).includes("node_modules")
    ) {
      files.push(file);
    }
  }

  if (files.length === 0) {
    throw new Error(`No \`.proto\` files were found for "${source}".`);
  }

  return files.sort();
}

/**
 * Combines definitions that were compiled separately.
 */
function merge(specs: ProtobufSchema[]): ProtobufSchema {
  if (specs.length === 1) {
    return specs[0]!;
  }

  const requested = new Set<string>();
  const files = new Map<string, FileDescriptorProto>();
  for (const spec of specs) {
    for (const name of spec.fileToGenerate) {
      if (requested.has(name)) {
        throw new Error(`More than one source contains the file "${name}".`);
      }

      requested.add(name);
      // A requested file replaces a copy that another source only imports.
      files.set(
        name,
        spec.protoFile.find(file => file.name === name)!
      );
    }

    for (const file of spec.protoFile) {
      if (!files.has(file.name)) {
        files.set(file.name, file);
      }
    }
  }

  // Combining the sources can break the order, so place each file after the files it imports again.
  const protoFile = new Set<FileDescriptorProto>();
  const add = (name: string) => {
    const file = files.get(name);
    if (file) {
      files.delete(name);
      file.dependency.forEach(add);
      protoFile.add(file);
    }
  };
  [...files.keys()].forEach(add);

  return create(CodeGeneratorRequestSchema, {
    fileToGenerate: [...requested],
    protoFile: [...protoFile]
  });
}

async function read(
  sources: string[],
  cwd: string,
  options: Options
): Promise<ProtobufSchema> {
  const local: string[] = [];
  const remote: string[] = [];
  for (const source of sources) {
    ((await isBufSource(source, cwd)) ? remote : local).push(source);
  }

  const files = (
    await Promise.all(local.map(async source => expand(source, cwd)))
  ).flat();

  return merge(
    await Promise.all([
      ...(files.length > 0 ? [compile([...new Set(files)], cwd, options)] : []),
      ...[...new Set(remote)].map(async source => compileWithBuf(source, cwd))
    ])
  );
}

/**
 * Reads and compiles Protocol Buffers definitions.
 *
 * @param options - The options for the input. Exactly one of `inputPath` and `server` is required.
 * @returns The compiled definitions.
 */
export async function input(options: Options): Promise<ProtobufSchema> {
  const { inputPath, server } = options;
  const sources = toArray(inputPath ?? []).filter(Boolean);
  if (sources.length > 0 === Boolean(server)) {
    throw new Error(
      "The Protocol Buffers input requires exactly one of `inputPath` and `server`."
    );
  }

  try {
    return server
      ? await readReflection(server)
      : await read(sources, useExecution().cwd, options);
  } catch (error) {
    throw new Error(
      `Failed to load Protocol Buffers definitions from ${redact(
        server?.baseUrl ?? sources.join(", ")
      )}:\n${redact(error instanceof Error ? error.message : String(error))}`
    );
  }
}
