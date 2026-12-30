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

import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import type { CodeGeneratorResponse } from "@bufbuild/protobuf/wkt";
import {
  CodeGeneratorRequestSchema,
  CodeGeneratorResponseSchema
} from "@bufbuild/protobuf/wkt";
import type { GeneratedDocument } from "@power-plant/core";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import type { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * The options of `protoc-gen-es`.
 *
 * @see https://protobufes.com/reference/plugin-options/
 */
export interface PluginOptions {
  /**
   * The kinds of files to generate.
   *
   * @defaultValue `"ts"`
   */
  target?: "ts" | "js" | "dts" | ("ts" | "js" | "dts")[];

  /**
   * The file extension used in import paths.
   *
   * @defaultValue `"none"`
   */
  importExtension?: "none" | "js" | "ts";

  /**
   * The module format of generated JavaScript.
   *
   * @defaultValue `"module"`
   */
  jsImportStyle?: "module" | "legacy_commonjs";

  /**
   * Generate a file for definitions without any types.
   */
  keepEmptyFiles?: boolean;

  /**
   * Add a `@ts-nocheck` annotation to every file.
   */
  tsNocheck?: boolean;

  /**
   * Generate types for the JSON format of messages.
   */
  jsonTypes?: boolean;

  /**
   * Generate types for validated messages.
   */
  validTypes?: ("legacy_required" | "protovalidate_required")[];

  /**
   * Generate TypeScript that only needs its types removed to run, without `enum` declarations.
   */
  erasableSyntax?: boolean;

  /**
   * Leave the plugin version out of the generated files.
   */
  elidePluginVersion?: boolean;

  /**
   * Import definitions from another location, as a map of `.proto` file patterns to import paths.
   */
  mapImports?: Record<string, string>;

  /**
   * Change import paths, as a map of import path patterns to their replacements.
   */
  rewriteImports?: Record<string, string>;
}

const LANGUAGES: Record<string, string> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".pyi": "python",
  ".java": "java",
  ".kt": "kotlin",
  ".cs": "csharp",
  ".go": "go",
  ".rs": "rust",
  ".rb": "ruby",
  ".rbs": "ruby",
  ".php": "php",
  ".cc": "cpp",
  ".h": "cpp",
  ".m": "objective-c",
  ".swift": "swift",
  ".dart": "dart",
  ".json": "json",
  ".yaml": "yaml",
  ".md": "markdown",
  ".proto": "protobuf"
};

/**
 * Creates a document, with the language determined from the file extension.
 */
export function toDocument(
  path: string,
  content: string,
  name: string
): GeneratedDocument {
  return {
    path,
    language: LANGUAGES[extname(path)],
    chunks: [{ content, meta: { name } }]
  };
}

/**
 * Converts the files of a compiler plugin response to documents.
 *
 * @param response - The response of the compiler plugin.
 * @param name - The name of the compiler plugin.
 * @returns The documents, indexed by path.
 */
export function toDocuments(
  response: CodeGeneratorResponse,
  name: string
): Record<string, GeneratedDocument> {
  return Object.fromEntries(
    response.file.map(file => [
      file.name,
      toDocument(file.name, file.content, name)
    ])
  );
}

/**
 * Serializes the plugin options to the format compiler plugins accept.
 */
export function toParameter(options: PluginOptions): string {
  const parameters: [string, unknown][] = [
    ["target", [options.target ?? "ts"].flat().join("+")],
    ["import_extension", options.importExtension],
    ["js_import_style", options.jsImportStyle],
    ["keep_empty_files", options.keepEmptyFiles],
    ["ts_nocheck", options.tsNocheck],
    ["json_types", options.jsonTypes],
    ["valid_types", options.validTypes?.join("+") || undefined],
    ["erasable_syntax", options.erasableSyntax],
    ["elide_plugin_version", options.elidePluginVersion],
    ...Object.entries(options.mapImports ?? {}).map(
      ([pattern, path]): [string, string] => [
        "map_imports",
        `${pattern}:${path}`
      ]
    ),
    ...Object.entries(options.rewriteImports ?? {}).map(
      ([pattern, path]): [string, string] => [
        "rewrite_imports",
        `${pattern}:${path}`
      ]
    )
  ];

  return parameters
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => {
      const parameter = `${key}=${String(value)}`;
      if (parameter.includes(",")) {
        throw new Error(
          `The protoc-gen-es option "${parameter}" can not contain a comma.`
        );
      }

      return parameter;
    })
    .join(",");
}

/**
 * Generates TypeScript or JavaScript modules with `protoc-gen-es`.
 *
 * @see https://github.com/bufbuild/protobuf-es
 *
 * @param spec - The compiled definitions, which are not modified.
 * @param options - The options of the plugin.
 * @returns The generated documents, indexed by path.
 */
export async function generateModules(
  spec: ProtobufSchema,
  options: PluginOptions = {}
): Promise<Record<string, GeneratedDocument>> {
  const request = toBinary(
    CodeGeneratorRequestSchema,
    create(CodeGeneratorRequestSchema, {
      fileToGenerate: spec.fileToGenerate,
      protoFile: spec.protoFile,
      sourceFileDescriptors: spec.sourceFileDescriptors,
      compilerVersion: spec.compilerVersion,
      parameter: toParameter(options)
    })
  );

  const promise = execFileAsync(
    process.execPath,
    [
      createRequire(import.meta.url).resolve(
        "@bufbuild/protoc-gen-es/bin/protoc-gen-es"
      )
    ],
    { encoding: "buffer", maxBuffer: 1024 * 1024 * 1024 }
  );
  // A plugin that exits early closes its stdin. The exit code reports that failure.
  promise.child.stdin?.on("error", () => {});
  promise.child.stdin?.end(request);

  const { stdout } = await promise.catch(
    (error: Error & { stderr?: Buffer }) => {
      throw new Error(
        `protoc-gen-es failed: ${error.stderr?.toString().trim() || error.message}`,
        { cause: error }
      );
    }
  );

  const response = fromBinary(CodeGeneratorResponseSchema, stdout);
  if (response.error) {
    throw new Error(`protoc-gen-es failed: ${response.error}`);
  }

  return toDocuments(response, "protoc-gen-es");
}
