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

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GeneratedDocument } from "../src";
import { execute } from "../src";
import { createInput } from "../src/lib/input";
import { createOutput } from "../src/lib/output";

let cwd: string;
const settings = { skipStorage: true };
const generator = () => ({ "a.txt": { path: "a.txt", chunks: [] } });
const output = (
  _spec: unknown,
  _options: object,
  documents: Record<string, GeneratedDocument>
) => Object.keys(documents);

async function writePackage(name: string, source: string) {
  const path = join(cwd, "node_modules", name);
  await mkdir(path, { recursive: true });
  await writeFile(
    join(path, "package.json"),
    JSON.stringify({ name, type: "module", exports: "./index.js" })
  );
  await writeFile(join(path, "index.js"), source);
}

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), "power-plant-core-"));
  await writePackage(
    "@fixture/output",
    `export default { output: (spec, options, documents) => ["default", ...Object.keys(documents)] };
     export const named = () => "named";`
  );
  await writePackage(
    "@fixture/formatter",
    `export default { format: () => ({ "formatted.txt": { path: "formatted.txt" } }) };`
  );
  await writePackage(
    "@power-plant/unstorage-input",
    `export default { input: options => options.inputPath };`
  );
  await writePackage(
    "@power-plant/unstorage-output",
    `export default { output: (spec, options, documents) => ({ spec, paths: Object.keys(documents) }) };`
  );
  await writeFile(
    join(cwd, "value.ts"),
    'export const value: string = "local";'
  );
  await writeFile(
    join(cwd, "output.ts"),
    'import { value } from "./value";\nexport default () => value;'
  );
  await writeFile(
    join(cwd, "schema.ts"),
    `export interface User { fromType: string }
     export const user = { type: "object", properties: { fromValue: { type: "string" } } };`
  );
  await writeFile(
    join(cwd, "generator.ts"),
    "export default (): object => ({});"
  );
  await writePackage(
    "@fixture/generator",
    `export default {
       input: { input: () => ({}) },
       generator: () => ({ "loaded.txt": { path: "loaded.txt" } }),
       output: (spec, options, documents) => Object.keys(documents)
     };`
  );
});

afterAll(async () => rm(cwd, { recursive: true, force: true }));

describe("loading packages by name", () => {
  it.each([
    ["@fixture/output", ["default", "a.txt"]],
    ["@fixture/output#named", "named"],
    [{ file: "@fixture/output", export: "named" }, "named"],
    ["./output.ts", "local"]
  ])("loads the output %j", async (reference, expected) => {
    await expect(
      execute(
        { input: { input: () => ({}) }, generator, output: reference as any },
        { cwd, settings }
      )
    ).resolves.toEqual(expected);
  });

  it("loads local scripts when generator options are provided", async () => {
    await expect(
      execute<any, any, any>(
        {
          input: { input: () => ({}) },
          generator: "./generator.ts",
          output: "./output.ts" as any
        },
        { cwd, settings, outputPath: "generated", outputFile: "a.ts" } as any
      )
    ).resolves.toBe("local");
  });

  it("loads formatters", async () => {
    await expect(
      execute(
        {
          input: { input: () => ({}) },
          generator,
          output,
          format: "@fixture/formatter"
        },
        { cwd, settings }
      )
    ).resolves.toEqual(["formatted.txt"]);
  });

  it("loads generators", async () => {
    await expect(
      execute("@fixture/generator", { cwd, settings })
    ).resolves.toEqual(["loaded.txt"]);
  });

  it.each([
    ["output", { output: "@fixture/missing" }, "@fixture/missing"],
    ["export", { output: "@fixture/output#missing" }, 'export "missing"'],
    ["file", { output: "./missing.ts" }, "./missing.ts"],
    ["formatter", { output, format: "@fixture/missing" }, "@fixture/missing"]
  ])("reports a missing %s", async (_, config, message) => {
    await expect(
      execute(
        { input: { input: () => ({}) }, generator, ...(config as object) },
        { cwd, settings }
      )
    ).rejects.toThrow(message);
  });

  it("loads the default input and output", async () => {
    await expect(
      execute<any, any, any>({ generator }, {
        cwd,
        settings,
        inputPath: "a.json"
      } as any)
    ).resolves.toEqual({ spec: "a.json", paths: ["a.txt"] });
  });

  it("keeps a string specification that is not a package", async () => {
    await expect(
      execute(
        { input: "hello", generator, output: spec => spec },
        { cwd, settings }
      )
    ).resolves.toBe("hello");
  });
});

describe("loading the schema of an input or output", () => {
  const base = { schema: { type: "object", properties: {} } } as any;

  it.each([
    ["value", "schema.ts#user", "fromValue"],
    ["type", "schema.ts#User", "fromType"]
  ])("loads a %s", async (_, file, property) => {
    const schema = join(cwd, file) as any;
    const expected = { properties: { [property]: { type: "string" } } };

    await expect(
      createInput(base, { input: () => ({}), schema }, { cwd })
    ).resolves.toMatchObject({ schema: { schema: expected } });
    await expect(
      createOutput(base, { output, schema }, { cwd })
    ).resolves.toMatchObject({ schema: { schema: expected } });
  });

  it("reports a missing schema", async () => {
    const schema = join(cwd, "missing.ts") as any;

    await expect(
      createInput(base, { input: () => ({}), schema }, { cwd })
    ).rejects.toThrow("missing.ts");
    await expect(
      createOutput(base, { output, schema }, { cwd })
    ).rejects.toThrow("missing.ts");
  });
});
