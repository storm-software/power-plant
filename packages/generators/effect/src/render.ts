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

import type { MaybePromise } from "@stryke/types/base";
import * as Codegen from "effect/Codegen";

/**
 * Describes the TypeScript module to generate from a specification.
 *
 * @remarks
 * Raw strings passed to the module are treated as source text. Use `Codegen.literal` for values and `Codegen.propertyKey` for property names that come from the specification.
 *
 * @param spec - The specification to generate code for.
 * @param module - The empty module builder to add declarations to.
 * @param codegen - The `effect/Codegen` namespace the module was created from.
 */
export type Build<TSpec> = (
  spec: TSpec,
  module: Codegen.Module,
  codegen: typeof Codegen
) => MaybePromise<void>;

/**
 * Builds a new module from the specification and prints it as TypeScript.
 *
 * @param spec - The specification to generate code for.
 * @param build - The function that describes the module.
 * @returns A promise that resolves to the printed source code.
 */
export async function render<TSpec>(
  spec: TSpec,
  build: Build<TSpec>
): Promise<string> {
  const module = new Codegen.Module();
  await build(spec, module, Codegen);

  return module.print();
}
