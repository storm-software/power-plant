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

import type {
  GeneratorConfigObject,
  GeneratorFunctionResult,
  MetaConfig
} from "@power-plant/core";
import { defineGenerator } from "@power-plant/core";
import { isFunction } from "@stryke/type-checks/is-function";
import { isSetString } from "@stryke/type-checks/is-set-string";
import packageJson from "../package.json";
import type { Build } from "./render";
import { render } from "./render";

export { render } from "./render";
export type { Build } from "./render";

export interface Options {
  /**
   * Path of the generated TypeScript file.
   *
   * @defaultValue `"generated.ts"`
   */
  outputFile?: string;
}

export type EffectGeneratorConfig<
  TSpec,
  TReturns = void,
  TInputOptions extends object = Options,
  TOutputOptions extends object = Options,
  TFormatterOptions extends object = Options
> = Omit<
  GeneratorConfigObject<
    TSpec,
    Options,
    TReturns,
    TInputOptions,
    TOutputOptions,
    TFormatterOptions
  >,
  "generator"
> & {
  /**
   * The function that describes the module to generate.
   */
  build: Build<TSpec>;
};

const defaultMeta = {
  name: "effect",
  title: "Effect",
  description:
    "A generator that uses Effect Codegen to generate TypeScript source code from a specification.",
  version: packageJson.version,
  tags: ["effect", "codegen"],
  links: [
    {
      href: "https://effect.website/docs/v4/api/effect/Codegen",
      description: "Effect Codegen Documentation"
    }
  ]
} satisfies MetaConfig;

async function generate<TSpec>(
  spec: TSpec,
  { outputFile = "generated.ts" }: Options,
  build: Build<TSpec>
): Promise<GeneratorFunctionResult<TSpec, Options>> {
  if (!isFunction(build)) {
    throw new TypeError(
      "The Effect generator requires a `build` function. Functions cannot be provided through JSON configuration, so please use a JavaScript or TypeScript configuration instead."
    );
  }

  if (!isSetString(outputFile) || !outputFile.trim()) {
    throw new TypeError(
      "The Effect generator requires `outputFile` to be a non-empty path."
    );
  }

  return {
    [outputFile]: {
      path: outputFile,
      language: "typescript",
      chunks: [
        {
          content: await render(spec, build),
          meta: {
            name: "effect"
          }
        }
      ]
    }
  };
}

/**
 * Creates a generator that prints the TypeScript module described by `build`.
 *
 * @see https://effect.website/docs/v4/api/effect/Codegen
 *
 * @param config - The generator configuration, with a `build` function in place of `generator`.
 * @returns A generator configuration that can be passed to `execute`.
 */
export function createEffectGenerator<
  TSpec,
  TReturns = void,
  TInputOptions extends object = Options,
  TOutputOptions extends object = Options,
  TFormatterOptions extends object = Options
>(
  config: EffectGeneratorConfig<
    TSpec,
    TReturns,
    TInputOptions,
    TOutputOptions,
    TFormatterOptions
  >
): GeneratorConfigObject<
  TSpec,
  Options,
  TReturns,
  TInputOptions,
  TOutputOptions,
  TFormatterOptions
>;
/**
 * Creates a generator with an input, output, or formatter that has its own options.
 *
 * @remarks
 * TypeScript does not infer the option types when only the specification type is provided, as in `createEffectGenerator<Spec>(...)`. The options passed to `execute` are not checked in that case. Omit the type arguments or provide all of them to have the options checked.
 */
export function createEffectGenerator<TSpec, TReturns = void>(
  config: EffectGeneratorConfig<TSpec, TReturns, any, any, any>
): GeneratorConfigObject<TSpec, Options, TReturns, any, any, any>;
export function createEffectGenerator<TSpec, TReturns>(
  config: EffectGeneratorConfig<TSpec, TReturns, any, any, any>
): GeneratorConfigObject<TSpec, Options, TReturns, any, any, any> {
  const { build, meta, ...rest } = config;

  return defineGenerator<TSpec, Options, TReturns, any, any, any>({
    ...rest,
    meta: {
      ...defaultMeta,
      ...meta,
      tags: [...defaultMeta.tags, ...(meta?.tags ?? [])],
      links: [...defaultMeta.links, ...(meta?.links ?? [])]
    },
    generator: async (spec, options) => generate(spec, options, build)
  });
}

/**
 * The Effect generator, which accepts the `build` function as an execution option.
 *
 * @see https://effect.website/docs/v4/api/effect/Codegen
 */
export default defineGenerator<any, Options & { build: Build<any> }, void>({
  meta: defaultMeta,
  generator: async (spec, options) => generate(spec, options, options.build)
});
