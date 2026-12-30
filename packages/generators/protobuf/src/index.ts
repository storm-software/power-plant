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

import { defineGenerator } from "@power-plant/core";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import schema from "@power-plant/protobuf-schema";
import packageJson from "../package.json";
import type { PluginOptions } from "./lib/plugin";
import { generateModules } from "./lib/plugin";
import type { ProtocOptions } from "./lib/protoc";
import { generateWithProtoc } from "./lib/protoc";

export { generateModules, toDocument, toDocuments } from "./lib/plugin";
export type { PluginOptions } from "./lib/plugin";
export type { ProtocOptions } from "./lib/protoc";

export interface Options extends Omit<PluginOptions, "target"> {
  /**
   * The kinds of files to generate with `protoc-gen-es`, or `false` to only generate the `protoc` outputs.
   *
   * @defaultValue `"ts"`
   */
  target?: PluginOptions["target"] | false;

  /**
   * Generates additional files with the outputs of `protoc`, such as other languages.
   *
   * @remarks
   * This needs `protoc` to be installed, even when Buf reads the input.
   */
  protoc?: ProtocOptions;

  /**
   * The path of the `protoc` executable.
   *
   * @defaultValue `protoc` on the `PATH`
   */
  protocPath?: string;
}

/**
 * The Protocol Buffers generator.
 *
 * Generates TypeScript modules with `protoc-gen-es`, and optionally other languages with `protoc`.
 *
 * @see https://github.com/bufbuild/protobuf-es
 */
export default defineGenerator<ProtobufSchema, Options, void>({
  meta: {
    name: "protobuf",
    title: "Protocol Buffers",
    description:
      "A generator that uses `protoc-gen-es` and `protoc` to compile Protocol Buffers definitions into source code.",
    version: packageJson.version,
    tags: ["protobuf", "protoc", "protoc-gen-es"],
    links: [
      {
        href: "https://protobuf.dev",
        description: "Protocol Buffers"
      },
      {
        href: "https://github.com/bufbuild/protobuf-es",
        description: "Protobuf-ES"
      }
    ]
  },
  schema,
  generator: async (spec, options) => {
    const { target, protoc, protocPath, ...plugin } = options;
    const [modules, others] = await Promise.all([
      target === false ? {} : generateModules(spec, { ...plugin, target }),
      protoc ? generateWithProtoc(spec, protoc, protocPath) : {}
    ]);

    return { ...modules, ...others };
  }
});
