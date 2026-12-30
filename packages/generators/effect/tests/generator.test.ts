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

import type { GeneratedDocument } from "@power-plant/core";
import {
  defineFormatter,
  defineInput,
  defineOutput,
  execute
} from "@power-plant/core";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import packageJson from "../package.json";
import type { Build } from "../src";
import effectGenerator, { createEffectGenerator } from "../src";

interface Spec {
  greeting: string;
}

type Documents = Record<string, GeneratedDocument>;

const settings = { skipStorage: true };
const input = { input: () => ({ greeting: "Hello" }) };
const content = 'export const greeting = "Hello"\n';

const build: Build<Spec> = (spec, module, Codegen) => {
  const name = module.declare("greeting");
  module.define(
    name,
    [Codegen.code`export const ${name} = ${Codegen.literal(spec.greeting)}`],
    []
  );
};

const createOutput = () =>
  vi.fn((_spec: any, _options: object, documents: Documents) => documents);

describe("createEffectGenerator", () => {
  it("formats and outputs the document once", async () => {
    const output = createOutput();
    const generator = createEffectGenerator<Spec, Documents>({
      input,
      build,
      output,
      format: (_spec, _options, documents) =>
        Object.fromEntries(
          Object.entries(documents).map(([path, document]) => [
            path,
            {
              ...document,
              chunks: document.chunks?.map(chunk => ({
                ...chunk,
                content: `${chunk.content}// formatted\n`
              }))
            }
          ])
        )
    });

    const result = execute(generator, {
      settings,
      outputFile: "generated/greeting.ts"
    });
    expectTypeOf(result).toEqualTypeOf<Promise<Documents>>();

    await expect(result).resolves.toEqual({
      "generated/greeting.ts": {
        path: "generated/greeting.ts",
        language: "typescript",
        chunks: [
          { content: `${content}// formatted\n`, meta: { name: "effect" } }
        ]
      }
    });
    expect(output).toHaveBeenCalledOnce();
  });

  it("accepts an input, output, and formatter that have their own options", async () => {
    const fileInput = defineInput<any, { source: string }>({
      input: (options: { source: string }) => ({ greeting: options.source })
    });
    const directoryOutput = defineOutput<any, { directory?: string }, string>({
      output: (_spec, { directory }, documents) =>
        `${directory}/${Object.keys(documents).join()}`
    });
    const formatter = defineFormatter<any, { prefix?: string }>({
      format: (_spec, { prefix }, documents) =>
        Object.fromEntries(
          Object.entries(documents).map(([key, value]) => [prefix + key, value])
        )
    });
    const options = { settings, source: "Hi", directory: "out", prefix: "_" };
    const inferred = createEffectGenerator({
      input: fileInput,
      output: directoryOutput,
      format: formatter,
      build
    });
    const explicit = createEffectGenerator<Spec, string>({
      input: fileInput,
      output: directoryOutput,
      format: formatter,
      build(spec, module, Codegen) {
        expectTypeOf(spec).toEqualTypeOf<Spec>();
        return build(spec, module, Codegen);
      }
    });

    await expect(execute(inferred, options)).resolves.toBe("out/_generated.ts");
    await expect(execute(explicit, options)).resolves.toBe("out/_generated.ts");

    // @ts-expect-error The input requires `source`.
    await execute(inferred, { settings, directory: "out" });
  });

  it("infers the specification from the input when the output accepts any", () => {
    createEffectGenerator({
      input,
      output: defineOutput<any, { directory?: string }>({ output: () => {} }),
      build(spec) {
        expectTypeOf(spec).toEqualTypeOf<Spec>();
      }
    });
  });

  it("writes to generated.ts by default", async () => {
    const generator = createEffectGenerator({
      input,
      build,
      output: createOutput()
    });

    await expect(execute(generator, { settings })).resolves.toHaveProperty([
      "generated.ts",
      "path"
    ]);
  });

  it("merges metadata", () => {
    const { meta } = createEffectGenerator<Spec>({
      build,
      meta: { name: "greeting", tags: ["custom"] }
    });

    expect(meta).toMatchObject({
      name: "greeting",
      version: packageJson.version,
      tags: ["effect", "codegen", "custom"],
      links: [{ href: "https://effect.website/docs/v4/api/effect/Codegen" }]
    });
  });

  it("rejects blank paths before building", async () => {
    const output = createOutput();
    const spy = vi.fn(build);
    const generator = createEffectGenerator({ input, build: spy, output });

    await expect(
      execute(generator, { settings, outputFile: " " })
    ).rejects.toThrow("`outputFile`");
    expect(spy).not.toHaveBeenCalled();
    expect(output).not.toHaveBeenCalled();
  });

  it("does not output when the build fails", async () => {
    const output = createOutput();
    const error = new Error("Build failed");
    const generator = createEffectGenerator({
      input,
      output,
      build: async () => Promise.reject(error)
    });

    await expect(execute(generator, { settings })).rejects.toBe(error);
    expect(output).not.toHaveBeenCalled();
  });
});

describe("default generator", () => {
  it("accepts the callback as an option", async () => {
    const output = createOutput();
    await execute(
      { ...effectGenerator, input, output },
      { settings, build, outputFile: "greeting.ts" }
    );

    expect(output).toHaveBeenCalledOnce();
    expect(output.mock.calls[0]![2]["greeting.ts"]!.chunks).toEqual([
      { content, meta: { name: "effect" } }
    ]);
  });

  it("reports a missing callback", async () => {
    await expect(
      execute({ ...effectGenerator, input, output: createOutput() }, {
        settings
      } as any)
    ).rejects.toThrow("requires a `build` function");
  });
});
