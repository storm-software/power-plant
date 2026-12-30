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

import type { Arrayable } from "@stryke/types/array";

export type Compiler = "protoc" | "buf";

export interface ServerOptions {
  /**
   * The URL of the gRPC server, such as `http://localhost:8080`.
   */
  baseUrl: string;

  /**
   * The fully-qualified names of the services to read.
   *
   * @defaultValue every service the server lists
   */
  services?: string[];
}

export interface CompileOptions {
  /**
   * The compiler that reads local files.
   *
   * @remarks
   * Remote sources are always read by Buf.
   *
   * @defaultValue `"protoc"`
   */
  compiler?: Compiler;

  /**
   * The directories `protoc` searches for imports. File names are relative to these directories.
   *
   * @remarks
   * Buf reads its modules from `buf.yaml` instead, so this can not be combined with `compiler: "buf"`.
   *
   * @defaultValue the execution cwd
   */
  importPaths?: string[];

  /**
   * The path of the `protoc` executable.
   *
   * @defaultValue `protoc` on the `PATH`
   */
  protocPath?: string;
}

export interface Options extends CompileOptions {
  /**
   * The definitions to read. Either this or `server` is required.
   *
   * @remarks
   * Accepts `.proto` files, directories, globs, Buf registry modules (`buf.build/acme/petapis`), and Git or archive URLs. Set the `BUF_TOKEN` environment variable to read private modules.
   */
  inputPath?: Arrayable<string>;

  /**
   * Reads the definitions from a running server that supports gRPC server reflection. Either this or `inputPath` is required.
   */
  server?: ServerOptions;
}
