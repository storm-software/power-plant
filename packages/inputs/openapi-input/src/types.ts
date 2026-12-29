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

import type { OpenAPISchema } from "@power-plant/openapi-schema";
import type { LoadReference } from "@stryke/resolve/types";
import type { HttpApi, OpenApi } from "effect/http-api";

export interface Options {
  /**
   * The source of the OpenAPI document. Supports:
   * - Local JSON or YAML files, URLs, and loadable module references
   * - An `HttpApi` defined with `effect/http-api`
   * - An OpenAPI document, such as the result of `OpenApi.fromApi`
   *
   * A module reference can point to an exported `HttpApi` or OpenAPI document (for example `"./api.ts#Api"`).
   */
  inputPath:
    LoadReference | HttpApi.Constraint | OpenApi.OpenAPISpec | OpenAPISchema;

  /**
   * Options passed to `OpenApi.fromApi` when the source is an `HttpApi`.
   *
   * @see https://effect.website/docs/v4/api/effect/http-api/OpenApi
   */
  fromApi?: OpenApi.FromApiOptions;
}
