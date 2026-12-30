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
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createStorage } from "unstorage";
import fsLite from "unstorage/drivers/fs-lite";
import memory from "unstorage/drivers/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import unstorageInput from "../src";

let cwd: string;

const read = async (options: object) =>
  execute<any, any, any>(
    {
      input: unstorageInput,
      generator: () => ({}),
      output: (spec: unknown) => spec
    },
    { cwd, settings: { skipStorage: true }, outputFile: "a.ts", ...options }
  );

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), "power-plant-input-"));
  await Promise.all([
    writeFile(join(cwd, "spec.json"), '{"from":"json"}'),
    writeFile(join(cwd, "spec.yaml"), "from: yaml"),
    writeFile(join(cwd, "spec.toml"), 'from = "toml"'),
    writeFile(join(cwd, "value.ts"), 'export const from: string = "ts";'),
    writeFile(
      join(cwd, "spec.ts"),
      'import { from } from "./value";\nexport default { from };\nexport const named = { from: "named" };'
    )
  ]);
});

afterAll(async () => rm(cwd, { recursive: true, force: true }));

describe("input", () => {
  it.each([
    ["./spec.json", "json"],
    ["spec.json", "json"],
    [{ file: "./spec.json" }, "json"],
    ["./spec.yaml", "yaml"],
    ["./spec.toml", "toml"],
    ["./spec.ts", "ts"],
    ["./spec.ts#named", "named"]
  ])("reads %j from the working directory", async (inputPath, from) => {
    await expect(read({ inputPath })).resolves.toEqual({ from });
  });

  it("reads with the default storage", async () => {
    await expect(
      read({
        inputPath: "./spec.ts",
        storage: createStorage({ driver: fsLite({ base: cwd }) })
      })
    ).resolves.toEqual({ from: "ts" });
  });

  it("reads absolute paths and file URLs", async () => {
    const path = join(cwd, "spec.json");
    const url = pathToFileURL(path);

    for (const inputPath of [path, url, url.href]) {
      await expect(read({ inputPath })).resolves.toEqual({ from: "json" });
    }
  });

  it("reads remote URLs", async () => {
    const server = createServer((request, response) => {
      response.end(
        request.url === "/spec.ts"
          ? 'export const named = { from: "script" as string };'
          : '{"from":"http"}'
      );
    });
    await new Promise<void>(resolve => {
      server.listen(0, "127.0.0.1", resolve);
    });

    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/spec.json`;

      for (const inputPath of [url, new URL(url)]) {
        await expect(read({ inputPath })).resolves.toEqual({ from: "http" });
      }

      await expect(
        read({ inputPath: new URL("/spec.ts#named", url).href })
      ).resolves.toEqual({ from: "script" });
    } finally {
      server.close();
    }
  });

  it.each(["inputStorage", "storage"])("reads from %s", async option => {
    const storage = createStorage({ driver: memory() });
    await storage.setItem("spec.json", '{"from":"storage"}');
    await storage.setItem("nested/spec.yaml", "from: storage");
    await storage.setItem(
      "spec.ts",
      'import { from } from "./value";\nexport default { from };'
    );
    await storage.setItem("value.ts", 'export const from: string = "storage";');

    for (const inputPath of ["./spec.json", "nested/spec.yaml", "spec.ts"]) {
      await expect(read({ inputPath, [option]: storage })).resolves.toEqual({
        from: "storage"
      });
    }
  });

  it("does not fall back to disk when a file is missing from inputStorage", async () => {
    await expect(
      read({
        inputPath: "spec.json",
        inputStorage: createStorage({ driver: memory() })
      })
    ).rejects.toThrow("/spec.json");
  });

  it("reports missing files and disallowed extensions", async () => {
    await expect(read({ inputPath: "./missing.json" })).rejects.toThrow(
      "missing.json"
    );
    await expect(
      read({ inputPath: "./spec.json", allowedExtensions: [".yaml"] })
    ).rejects.toThrow("Invalid extension");
  });
});
