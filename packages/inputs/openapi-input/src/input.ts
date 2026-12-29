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

import { useExecution } from "@power-plant/core";
import type { OpenAPISchema } from "@power-plant/openapi-schema";
import { load } from "@stryke/resolve/load";
import { isFileReference } from "@stryke/resolve/type-checks";
import type { LoadReference } from "@stryke/resolve/types";
import { isSetObject } from "@stryke/type-checks/is-set-object";
import { isSetString } from "@stryke/type-checks/is-set-string";
import { isURL } from "@stryke/type-checks/is-url";
import type { HttpApi } from "effect/http-api";
import { resolve } from "node:path";
import type { Options } from "./types";

// `HttpApi.isHttpApi` makes the same check, but using it would load the optional `effect` package for every source.
const HTTP_API_TYPE_ID = "~effect/http-api/HttpApi";

function isHttpApi(value: unknown): value is HttpApi.Top {
  return (
    (typeof value === "function" || isSetObject(value)) &&
    HTTP_API_TYPE_ID in (value)
  );
}

function isReference(value: Options["inputPath"]): value is LoadReference {
  return (
    isSetString(value) ||
    isURL(value) ||
    (isSetObject(value) && isFileReference(value))
  );
}

/**
 * Resolves paths that start with `./` or `../`, which the loader does not accept.
 */
function resolveRelative(reference: LoadReference, cwd: string): LoadReference {
  const toAbsolute = (path: string) =>
    /^\.{1,2}[/\\]/.test(path) ? resolve(cwd, path) : path;

  if (isSetString(reference)) {
    return toAbsolute(reference);
  }

  return isFileReference(reference)
    ? { ...reference, file: toAbsolute(reference.file) }
    : reference;
}

/**
 * Loads an OpenAPI document, or generates one from an Effect `HttpApi`.
 *
 * @see https://effect.website/docs/v4/api/effect/http-api/OpenApi
 *
 * @param options - The options for the input.
 * @returns The {@link OpenAPISchema} document.
 */
export async function input(options: Options): Promise<OpenAPISchema> {
  const { inputPath, fromApi } = options;
  const { cwd } = useExecution();

  try {
    const source: unknown = isReference(inputPath)
      ? await load(resolveRelative(inputPath, cwd), { cwd })
      : inputPath;

    const document: unknown = isHttpApi(source)
      ? (await import("effect/http-api/OpenApi")).fromApi(source, fromApi)
      : source;

    if (
      !isSetObject(document) ||
      !("openapi" in document) ||
      !isSetString(document.openapi)
    ) {
      throw new Error(
        "The source is not an OpenAPI 3.x document or an Effect HttpApi."
      );
    }

    return document as unknown as OpenAPISchema;
  } catch (error) {
    throw new Error(
      [
        `Failed to load the OpenAPI document${
          isReference(inputPath)
            ? ` from ${isSetString(inputPath) ? inputPath : JSON.stringify(inputPath)}`
            : ""
        }:`,
        error instanceof Error ? error.message : String(error),
        "",
        "Supported sources include:",
        "- Local JSON and YAML files",
        "- Remote document URLs",
        "- OpenAPI document objects",
        "- An `HttpApi` defined with `effect/http-api`, or a reference to a module that exports one"
      ].join("\n"),
      { cause: error }
    );
  }
}
