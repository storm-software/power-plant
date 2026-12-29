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
import type { OpenAPISchema } from "@power-plant/openapi-schema";
import schema from "@power-plant/openapi-schema";
import packageJson from "../package.json";
import { input } from "./input";
import type { Options } from "./types";

export { input } from "./input";
export type { Options } from "./types";

export default defineInput<OpenAPISchema, Options>({
  meta: {
    name: "openapi-input",
    description:
      "An input extension that reads the specification from an OpenAPI document or an API defined with Effect's HttpApi module.",
    usage:
      "Reads the OpenAPI document from a file path, remote URL, module export, or Effect HttpApi configured via inputPath.",
    version: packageJson.version,
    tags: ["openapi"],
    links: [
      {
        href: "https://www.openapis.org/",
        description: "OpenAPI Specification"
      },
      {
        href: "https://effect.website/docs/v4/api/effect/http-api/OpenApi",
        description: "Effect - OpenApi"
      }
    ]
  },
  schema,
  input
});
