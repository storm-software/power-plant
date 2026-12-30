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

import { create, fromBinary } from "@bufbuild/protobuf";
import type { FileDescriptorProto } from "@bufbuild/protobuf/wkt";
import {
  CodeGeneratorRequestSchema,
  FileDescriptorSetSchema
} from "@bufbuild/protobuf/wkt";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import type { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type { CompileOptions } from "./types";

const execFileAsync = promisify(execFile);

const MAX_BUFFER = 1024 * 1024 * 1024;

/**
 * Removes credentials from the output of a compiler.
 */
export function redact(message: string): string {
  const token = process.env.BUF_TOKEN;

  return (token ? message.replaceAll(token, "***") : message).replace(
    /:\/\/[^/@\s]+@/g,
    "://***@"
  );
}

/**
 * Runs an executable without a shell, and fails with the text it wrote to stderr.
 */
async function run(file: string, args: string[], cwd: string): Promise<Buffer> {
  try {
    const { stdout } = await execFileAsync(file, args, {
      cwd,
      encoding: "buffer",
      maxBuffer: MAX_BUFFER
    });

    return stdout;
  } catch (error) {
    const { stderr } = error as { stderr?: Buffer };
    if (!stderr?.length) {
      throw error;
    }

    // The original error is not attached as the cause, because it contains the unredacted output.
    throw new Error(redact(stderr.toString().trim()));
  }
}

/**
 * Runs `protoc`, and explains how to install it when it is missing.
 */
export async function runProtoc(
  args: string[],
  cwd: string,
  protocPath = "protoc"
): Promise<void> {
  try {
    await run(protocPath, args, cwd);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(
        `The Protocol Buffers compiler "${protocPath}" was not found. Install it (https://protobuf.dev/installation/) or set \`protocPath\`. To read definitions without it, set \`compiler: "buf"\`.`
      );
    }

    throw error;
  }
}

/**
 * Calls a function with a temporary directory that is always removed afterwards.
 */
export async function withTempDirectory<T>(
  callback: (directory: string) => Promise<T>
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "power-plant-protobuf-"));
  try {
    return await callback(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/**
 * Finds the name `protoc` gives a file, which is its path relative to the first import path that contains it.
 */
function toProtoName(file: string, importPaths: string[]): string {
  for (const importPath of importPaths) {
    const name = relative(importPath, file);
    if (name !== ".." && !name.startsWith(`..${sep}`) && !isAbsolute(name)) {
      return name.split(sep).join("/");
    }
  }

  throw new Error(
    `The file "${file}" is not inside any of the import paths (${importPaths.join(", ")}). Add its root directory to \`importPaths\`.`
  );
}

async function compileWithProtoc(
  files: string[],
  cwd: string,
  options: CompileOptions
): Promise<ProtobufSchema> {
  const importPaths = (
    options.importPaths?.length ? options.importPaths : [cwd]
  ).map(path => resolve(cwd, path));
  const fileToGenerate = files.map(file => toProtoName(file, importPaths));

  return withTempDirectory(async directory => {
    const output = join(directory, "descriptors.binpb");
    await runProtoc(
      [
        ...importPaths.map(path => `--proto_path=${path}`),
        "--include_imports",
        "--include_source_info",
        `--descriptor_set_out=${output}`,
        ...files
      ],
      cwd,
      options.protocPath
    );

    return create(CodeGeneratorRequestSchema, {
      fileToGenerate,
      protoFile: fromBinary(FileDescriptorSetSchema, await readFile(output))
        .file
    });
  });
}

/**
 * Compiles a Buf input, such as a directory, a registry module, or the URL of a Git repository or an archive.
 *
 * @param input - The Buf input to compile.
 * @param cwd - The directory Buf runs in.
 * @param files - The absolute paths of the files to request. Every file of the input is requested when omitted.
 * @returns The compiled definitions.
 */
export async function compileWithBuf(
  input: string,
  cwd: string,
  files: string[] = []
): Promise<ProtobufSchema> {
  const buf = createRequire(import.meta.url).resolve("@bufbuild/buf/bin/buf");
  const build = async (...flags: string[]): Promise<FileDescriptorProto[]> => {
    const output = await run(
      process.execPath,
      [
        buf,
        "build",
        "--as-file-descriptor-set",
        "--output=-#format=binpb",
        ...flags,
        ...files.map(file => `--path=${file}`),
        "--",
        input
      ],
      cwd
    );

    return fromBinary(FileDescriptorSetSchema, output).file;
  };

  // A descriptor set does not say which files are imports, so the requested files come from a second build without them.
  const [protoFile, requested] = await Promise.all([
    build(),
    build("--exclude-imports", "--exclude-source-info")
  ]);

  return create(CodeGeneratorRequestSchema, {
    fileToGenerate: requested.map(file => file.name),
    protoFile
  });
}

/**
 * Compiles local `.proto` files.
 *
 * @param files - The absolute paths of the files to compile.
 * @param cwd - The directory that relative import paths are resolved from.
 * @param options - The compiler options.
 * @returns The compiled definitions.
 */
export async function compile(
  files: string[],
  cwd: string,
  options: CompileOptions = {}
): Promise<ProtobufSchema> {
  if (options.compiler !== "buf") {
    return compileWithProtoc(files, cwd, options);
  }

  if (options.importPaths?.length) {
    throw new Error(
      'The `importPaths` option only applies to `protoc`. With `compiler: "buf"`, list the directories as modules in `buf.yaml`.'
    );
  }

  return compileWithBuf(cwd, cwd, files);
}
