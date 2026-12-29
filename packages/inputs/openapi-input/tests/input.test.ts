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

import { execute } from "@power-plant/core";
import { openapiSchema } from "@power-plant/openapi-schema";
import { describe, expect, it, vi } from "vitest";
import openapiInput from "../src";
import { input } from "../src/input";
import { Api, document } from "./fixtures/api";

vi.mock("@power-plant/core", async importOriginal => ({
  ...(await importOriginal<typeof import("@power-plant/core")>()),
  useExecution: () => ({ cwd: import.meta.dirname })
}));

describe("input", () => {
  it.each([
    ["an HttpApi", Api],
    ["the result of OpenApi.fromApi", document],
    ["a reference to an HttpApi", "./fixtures/api.ts#Api"],
    ["a reference to an OpenAPI document", "./fixtures/api.ts#document"]
  ])(
    "reads %s",
    async (_, inputPath) => {
      const result = await input({ inputPath });

      expect(result).toEqual(document);
      expect(result.info).toEqual({ title: "Users API", version: "1.2.3" });
      expect(result.components?.schemas).toHaveProperty("User");
      expect(openapiSchema.safeParse(result).error).toBeUndefined();
    },
    30_000
  );

  it("reads YAML documents", async () => {
    const result = await input({ inputPath: "./fixtures/openapi.yaml" });

    expect(result.paths).toHaveProperty("/users");
    expect(openapiSchema.safeParse(result).success).toBe(true);
  });

  it("passes options to OpenApi.fromApi", async () => {
    const reference = vi.fn(() => undefined);
    await input({
      inputPath: Api,
      fromApi: { includeAnnotationKey: reference as any }
    });

    expect(reference).toHaveBeenCalled();
  });

  it("wraps failures with a descriptive error", async () => {
    await expect(input({ inputPath: "./fixtures/none.yaml" })).rejects.toThrow(
      /Failed to load the OpenAPI document from \.\/fixtures\/none\.yaml/
    );
    await expect(input({ inputPath: {} as any })).rejects.toThrow(
      /not an OpenAPI 3\.x document or an Effect HttpApi/
    );
  });

  it("passes an HttpApi through a generator execution", async () => {
    const generator = vi.fn((_spec: unknown) => ({}));
    await execute(
      {
        generator,
        input: openapiInput,
        output: () => undefined
      } as any,
      { inputPath: Api } as any
    );

    expect(generator.mock.calls[0]?.[0]).toEqual(document);
  }, 30_000);
});
