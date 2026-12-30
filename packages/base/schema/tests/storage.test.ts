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

import * as nodeFs from "node:fs";
import { createStorage } from "unstorage";
import { describe, expect, it } from "vitest";
import { mapStorageToFileSystem } from "../src/storage";

describe("mapStorageToFileSystem", () => {
  it("reads files asynchronously", async () => {
    const storage = createStorage();
    await storage.setItem("a.txt", "content");
    const fs = mapStorageToFileSystem(storage);

    await expect(fs.promises.readFile("/a.txt", "utf8")).resolves.toBe(
      "content"
    );
    expect((await fs.promises.stat("/a.txt")).isFile()).toBe(true);
  });

  it("rejects every synchronous method without changing the storage", async () => {
    const storage = createStorage();
    await storage.setItem("a.txt", "content");
    const fs = mapStorageToFileSystem(storage) as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;

    const names = Object.keys(nodeFs).filter(name => name.endsWith("Sync"));
    expect(names).toContain("existsSync");
    for (const name of names) {
      expect(() => fs[name]!("/a.txt", "changed")).toThrow(
        `"${name}" is not supported`
      );
    }

    await new Promise(resolve => {
      setTimeout(resolve, 10);
    });
    await expect(storage.getItem("a.txt")).resolves.toBe("content");
  });
});
