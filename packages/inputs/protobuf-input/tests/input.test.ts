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

import { clone, toJson } from "@bufbuild/protobuf";
import { CodeGeneratorRequestSchema } from "@bufbuild/protobuf/wkt";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import { protobufSchema } from "@power-plant/protobuf-schema";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { input } from "../src/input";

const fixtures = fileURLToPath(new URL("./fixtures", import.meta.url));
const library = "library/v1/library.proto";
const common = "library/v1/common.proto";
const execution = vi.hoisted(() => ({ cwd: "" }));

vi.mock("@power-plant/core", async importOriginal => ({
  ...(await importOriginal<typeof import("@power-plant/core")>()),
  useExecution: () => execution
}));

/**
 * Removes the details that differ between compilers without a change in meaning.
 */
function normalize(spec: ProtobufSchema) {
  const copy = clone(CodeGeneratorRequestSchema, spec);
  copy.protoFile = copy.protoFile
    // Each compiler bundles its own version of the well-known types.
    .filter(file => !file.name.startsWith("google/protobuf/"))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const file of copy.protoFile) {
    file.sourceCodeInfo = undefined;
  }

  return toJson(CodeGeneratorRequestSchema, copy);
}

beforeEach(() => {
  execution.cwd = fixtures;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("local files", () => {
  it("requests only the given file and includes its imports", async () => {
    const spec = await input({ inputPath: library });

    expect(protobufSchema.safeParse(spec).error).toBeUndefined();
    expect(spec.fileToGenerate).toEqual([library]);
    expect(spec.protoFile.map(file => file.name)).toEqual([
      "google/protobuf/timestamp.proto",
      common,
      library
    ]);
    expect(spec.protoFile.at(-1)?.sourceCodeInfo?.location).not.toHaveLength(0);
  });

  it.each([
    ["a directory", "library"],
    ["a glob", "library/**/*.proto"],
    ["a file URL", pathToFileURL(join(fixtures, "library")).href],
    ["overlapping sources", ["library", library]]
  ])("expands %s", async (_name, inputPath) => {
    const spec = await input({ inputPath });

    expect(spec.fileToGenerate).toEqual([common, library]);
  });

  it("produces the same definitions with protoc and Buf", async () => {
    const [protoc, buf] = await Promise.all([
      input({ inputPath: library }),
      input({ inputPath: library, compiler: "buf" })
    ]);

    expect(buf.fileToGenerate).toEqual([library]);
    expect(normalize(buf)).toEqual(normalize(protoc));
  });

  it("names files relative to the import paths", async () => {
    execution.cwd = tmpdir();
    const spec = await input({
      inputPath: join(fixtures, library),
      importPaths: [fixtures]
    });

    expect(spec.fileToGenerate).toEqual([library]);
  });

  it("skips node_modules", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "protobuf-input-test-"));
    try {
      await cp(join(fixtures, "library"), join(cwd, "library"), {
        recursive: true
      });
      await mkdir(join(cwd, "node_modules"));
      await writeFile(join(cwd, "node_modules/broken.proto"), "broken");
      execution.cwd = cwd;

      const [directory, glob] = await Promise.all([
        input({ inputPath: "." }),
        input({ inputPath: "**/*.proto" })
      ]);

      expect(directory.fileToGenerate).toEqual([common, library]);
      expect(glob.fileToGenerate).toEqual([common, library]);
    } finally {
      await rm(cwd, { recursive: true });
    }
  });
});

describe("errors", () => {
  it.each(["protoc", "buf"] as const)(
    "keeps the position of a syntax error from %s",
    async compiler => {
      await expect(
        input({ inputPath: "invalid.proto", compiler })
      ).rejects.toThrow(/invalid\.proto:4:\d+/);
    }
  );

  it.each([
    ["protoc", "does/not/exist.proto"],
    ["buf", "missing-import.proto:3:1:imported file does not exist"]
  ] as const)("reports a missing import with %s", async (compiler, message) => {
    await expect(
      input({ inputPath: "missing-import.proto", compiler })
    ).rejects.toThrow(message);
  });

  it("fails when nothing matches", async () => {
    await expect(
      input({ inputPath: [library, "nothing/*.proto"] })
    ).rejects.toThrow('No `.proto` files were found for "nothing/*.proto"');
  });

  it("explains how to continue without protoc", async () => {
    await expect(
      input({ inputPath: library, protocPath: "missing-protoc" })
    ).rejects.toThrow(
      /https:\/\/protobuf\.dev\/installation\/.*compiler: "buf"/
    );
  });

  it("requires exactly one source", async () => {
    const message = "exactly one of `inputPath` and `server`";

    await expect(input({})).rejects.toThrow(message);
    await expect(
      input({ inputPath: library, server: { baseUrl: "http://localhost" } })
    ).rejects.toThrow(message);
  });

  it("rejects import paths with Buf", async () => {
    await expect(
      input({ inputPath: library, compiler: "buf", importPaths: ["."] })
    ).rejects.toThrow("only applies to `protoc`");
  });

  it("removes the temporary directory after a failure", async () => {
    const directory = await mkdtemp(join(tmpdir(), "protobuf-input-test-"));
    try {
      vi.stubEnv("TMPDIR", directory);
      await expect(input({ inputPath: "invalid.proto" })).rejects.toThrow();
      await input({ inputPath: library });

      expect(await readdir(directory)).toEqual([]);
    } finally {
      await rm(directory, { recursive: true });
    }
  });

  it("does not reveal credentials", async () => {
    vi.stubEnv("BUF_TOKEN", "secret-token");
    const error = await input({
      inputPath: "http://user:password@127.0.0.1:1/secret-token.tar.gz"
    }).catch((error_: Error) => error_);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain("127.0.0.1:1");
    expect(String(error)).not.toMatch(/password|secret-token/);
  });
});

// Set POWER_PLANT_TEST_NETWORK=1 to run the test that needs the Buf registry.
describe.runIf(process.env.POWER_PLANT_TEST_NETWORK)("remote sources", () => {
  it("requests only the files of a registry module", async () => {
    const spec = await input({ inputPath: "buf.build/connectrpc/eliza" });

    expect(spec.fileToGenerate).toEqual(["connectrpc/eliza/v1/eliza.proto"]);
  }, 60_000);
});
