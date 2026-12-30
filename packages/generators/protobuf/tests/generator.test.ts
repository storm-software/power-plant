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

import {
  clone,
  create,
  equals,
  fromBinary,
  toBinary
} from "@bufbuild/protobuf";
import type { GenMessage } from "@bufbuild/protobuf/codegenv2";
import { CodeGeneratorRequestSchema } from "@bufbuild/protobuf/wkt";
import type { GeneratedDocument } from "@power-plant/core";
import { execute } from "@power-plant/core";
import protobufInput from "@power-plant/protobuf-input";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Options } from "../src";
import generator, { generateModules } from "../src";

type Documents = Record<string, GeneratedDocument>;

const fixtures = fileURLToPath(
  new URL("../../../inputs/protobuf-input/tests/fixtures", import.meta.url)
);
const generated = fileURLToPath(new URL("./__generated__", import.meta.url));

let spec!: ProtobufSchema;
let directory!: string;

async function generate(options: Options = {}): Promise<Documents> {
  return execute<ProtobufSchema, any, Documents>(
    {
      ...generator,
      input: protobufInput,
      output: (output, _options, documents) => {
        spec = output;

        return documents;
      }
    } as never,
    {
      cwd: fixtures,
      settings: { skipStorage: true },
      inputPath: "library",
      ...options
    }
  );
}

async function write(documents: Documents): Promise<string[]> {
  return Promise.all(
    Object.values(documents).map(async document => {
      const path = join(directory, document.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, document.chunks![0]!.content!);

      return path;
    })
  );
}

beforeAll(async () => {
  await mkdir(generated, { recursive: true });
  directory = await mkdtemp(join(generated, "protobuf-"));
});

afterAll(async () => {
  await rm(directory, { recursive: true });
});

describe("protobuf generator", () => {
  it("generates TypeScript that compiles and encodes messages", async () => {
    const documents = await generate();
    expect(
      Object.values(documents).map(({ path, language }) => [path, language])
    ).toEqual([
      ["library/v1/common_pb.ts", "typescript"],
      ["library/v1/library_pb.ts", "typescript"]
    ]);

    const files = await write(documents);
    const program = ts.createProgram(files, {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: []
    });
    expect(
      ts
        .getPreEmitDiagnostics(program)
        .map(({ messageText }) =>
          ts.flattenDiagnosticMessageText(messageText, "\n")
        )
    ).toEqual([]);

    const { BookSchema } = (await import(files[1]!)) as {
      BookSchema: GenMessage<any>;
    };
    const book = create(BookSchema, {
      id: "1",
      subtitle: "",
      copies: { main: 2 },
      owner: { case: "branch", value: 7n }
    });
    const decoded = fromBinary(BookSchema, toBinary(BookSchema, book));

    expect(equals(BookSchema, decoded, book)).toBe(true);
    expect(decoded).toMatchObject({
      subtitle: "",
      copies: { main: 2 },
      owner: { case: "branch", value: 7n }
    });
  });

  it("passes options to the plugin without changing the specification", async () => {
    await generate();
    const copy = clone(CodeGeneratorRequestSchema, spec);
    const documents = await generateModules(spec, {
      target: ["js", "dts"],
      importExtension: "js",
      jsonTypes: true
    });

    expect(Object.keys(documents).sort()).toEqual([
      "library/v1/common_pb.d.ts",
      "library/v1/common_pb.js",
      "library/v1/library_pb.d.ts",
      "library/v1/library_pb.js"
    ]);
    expect(
      documents["library/v1/library_pb.js"]?.chunks?.[0]?.content
    ).toContain('from "./common_pb.js"');
    expect(
      documents["library/v1/library_pb.d.ts"]?.chunks?.[0]?.content
    ).toContain("BookJson");
    expect(equals(CodeGeneratorRequestSchema, spec, copy)).toBe(true);
  });

  it("reports the error of the plugin", async () => {
    await expect(generate({ target: "invalid" as never })).rejects.toThrow(
      /protoc-gen-es failed: .*target=invalid/
    );
  });

  it("generates other languages with protoc", async () => {
    const documents = await generate({
      target: false,
      protoc: { outputs: { python: "", pyi: "" } }
    });

    expect(
      Object.values(documents)
        .map(({ path, language }) => [path, language])
        .sort()
    ).toEqual([
      ["library/v1/common_pb2.py", "python"],
      ["library/v1/common_pb2.pyi", "python"],
      ["library/v1/library_pb2.py", "python"],
      ["library/v1/library_pb2.pyi", "python"]
    ]);
  });

  it("runs additional protoc plugins", async () => {
    const documents = await generate({
      protoc: {
        outputs: { custom: "target=dts" },
        plugins: {
          custom: fileURLToPath(
            new URL("../node_modules/.bin/protoc-gen-es", import.meta.url)
          )
        }
      }
    });

    expect(Object.keys(documents)).toContain("library/v1/library_pb.ts");
    expect(Object.keys(documents)).toContain("library/v1/library_pb.d.ts");
  });
});
