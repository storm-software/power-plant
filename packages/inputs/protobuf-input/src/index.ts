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

import { defineInput } from "@power-plant/core";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import schema from "@power-plant/protobuf-schema";
import packageJson from "../package.json";
import { input } from "./input";
import type { Options } from "./types";

export { compile, runProtoc, withTempDirectory } from "./compile";
export { input } from "./input";
export type { CompileOptions, Compiler, Options, ServerOptions } from "./types";

export default defineInput<ProtobufSchema, Options>({
  meta: {
    name: "protobuf-input",
    description:
      "An input extension that compiles Protocol Buffers definitions from files, Buf modules, Git repositories, archives, or gRPC server reflection.",
    usage:
      "Reads the sources configured via inputPath, or the gRPC server configured via server, and returns the compiled definitions.",
    version: packageJson.version,
    tags: ["protobuf", "protoc", "buf", "grpc"],
    links: [
      {
        href: "https://protobuf.dev/installation/",
        description: "Protocol Buffers Compiler Installation"
      },
      {
        href: "https://buf.build/docs/reference/inputs/",
        description: "Buf Inputs"
      },
      {
        href: "https://grpc.io/docs/guides/reflection/",
        description: "gRPC Reflection"
      }
    ]
  },
  schema,
  input
});
