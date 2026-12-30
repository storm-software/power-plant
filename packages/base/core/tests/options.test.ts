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

import { describe, expect, it } from "vitest";
import type { FormatterConfig, GeneratorConfigObject } from "../src";
import {
  defineFormatter,
  defineGenerator,
  defineInput,
  defineOutput,
  execute
} from "../src";

interface Spec {
  name: string;
}
interface GeneratorOptions {
  outputFile?: string;
}
interface InputOptions {
  source: string;
}
interface OutputOptions {
  directory?: string;
}
interface PrefixOptions {
  prefix?: string;
}
interface SuffixOptions {
  suffix?: string;
}

const settings = { skipStorage: true };

const input = defineInput<Spec, InputOptions>({
  input: options => ({ name: options.source })
});
// Shared packages do not know the specification, so they use `any`.
const anyInput = defineInput<any, InputOptions>({
  input: (options: InputOptions) => ({ name: options.source })
});
const output = defineOutput<any, OutputOptions, string>({
  output: (spec, options, documents) =>
    [spec.name, options.directory, ...Object.keys(documents)].join("/")
});
const formatter = defineFormatter<any, PrefixOptions>({
  format: (_spec, { prefix = "" }, documents) =>
    Object.fromEntries(
      Object.entries(documents).map(([key, value]) => [prefix + key, value])
    )
});
const suffixFormatter = defineFormatter<any, SuffixOptions>({
  format: (_spec, { suffix = "" }, documents) =>
    Object.fromEntries(
      Object.entries(documents).map(([key, value]) => [key + suffix, value])
    )
});
// TypeScript does not combine the option types of different formatters by itself.
const formatters: FormatterConfig<any, PrefixOptions & SuffixOptions>[] = [
  formatter,
  suffixFormatter
];
const generator = (_spec: Spec, { outputFile = "a.ts" }: GeneratorOptions) => ({
  [outputFile]: { path: outputFile }
});

describe("generator, input, and output options", () => {
  it.each([
    ["a typed input", defineGenerator({ input, output, generator })],
    ["a shared input", defineGenerator({ input: anyInput, output, generator })]
  ])("passes every option with %s", async (_, config) => {
    await expect(
      execute(config, {
        settings,
        source: "spec",
        directory: "out",
        outputFile: "b.ts"
      })
    ).resolves.toBe("spec/out/b.ts");
  });

  it("infers the options of an inline configuration", async () => {
    const result: string = await execute(
      { input, output, generator },
      { settings, source: "spec", directory: "out" }
    );

    expect(result).toBe("spec/out/a.ts");
  });

  it("passes the options of the formatters", async () => {
    const options = { settings, source: "spec", directory: "out", prefix: "_" };

    await expect(
      execute(
        defineGenerator({ input, output, format: formatter, generator }),
        options
      )
    ).resolves.toBe("spec/out/_a.ts");
    await expect(
      execute(
        defineGenerator({
          input,
          output,
          format: formatters,
          generator
        }),
        { ...options, suffix: "x" }
      )
    ).resolves.toBe("spec/out/_a.tsx");
  });

  it("accepts explicit option types", async () => {
    const config: GeneratorConfigObject<
      Spec,
      GeneratorOptions,
      string,
      InputOptions,
      OutputOptions
    > = { input: anyInput, output, generator };

    await expect(
      execute(config, { settings, source: "spec", directory: "out" })
    ).resolves.toBe("spec/out/a.ts");
  });

  it("uses the generator options for the input and output by default", async () => {
    const config: GeneratorConfigObject<Spec, GeneratorOptions, string> = {
      input: options => ({ name: options.outputFile ?? "" }),
      output: (spec, options) => `${spec.name}:${options.outputFile}`,
      generator
    };

    await expect(
      execute(config, { settings, outputFile: "c.ts" })
    ).resolves.toBe("c.ts:c.ts");
  });
});

/**
 * Checked by the compiler only.
 */
export function typeChecks() {
  const config = defineGenerator({ input, output, generator });

  // @ts-expect-error The input requires `source`.
  void execute(config, { directory: "out" });
  // @ts-expect-error The type of the output option is wrong.
  void execute(config, { source: "spec", directory: 1 });
  // @ts-expect-error The type of the generator option is wrong.
  void execute(config, { source: "spec", outputFile: 1 });
  // @ts-expect-error The option is not declared.
  void execute(config, { source: "spec", outputFlie: "a.ts" });

  const formatted = defineGenerator({
    input,
    output,
    format: formatters,
    generator
  });

  void execute(formatted, { source: "spec", prefix: "_", suffix: "x" });
  // @ts-expect-error The type of the first formatter option is wrong.
  void execute(formatted, { source: "spec", prefix: 1 });
  // @ts-expect-error The type of the second formatter option is wrong.
  void execute(formatted, { source: "spec", suffix: 1 });

  // The options of a generator that is loaded by name are not known.
  void execute("@fixture/generator", { source: "spec", anything: 1 });

  // The default input and output declare these options themselves.
  void execute(defineGenerator({ generator }), {
    inputPath: "spec.json",
    outputPath: "out"
  });
}
