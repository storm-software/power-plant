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

import { create, fromBinary } from "@bufbuild/protobuf";
import {
  CodeGeneratorRequestSchema,
  FileDescriptorSetSchema
} from "@bufbuild/protobuf/wkt";
import { extractSchemaWithSource } from "@power-plant/schema";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { protobufSchema } from "../src";

const fixtures = fileURLToPath(
  new URL("../../../inputs/protobuf-input/tests/fixtures", import.meta.url)
);

function compileFixture() {
  const directory = mkdtempSync(join(tmpdir(), "protobuf-schema-test-"));
  try {
    const output = join(directory, "descriptors.binpb");
    execFileSync("protoc", [
      `--proto_path=${fixtures}`,
      "--include_imports",
      `--descriptor_set_out=${output}`,
      "library/v1/library.proto"
    ]);

    return create(CodeGeneratorRequestSchema, {
      fileToGenerate: ["library/v1/library.proto"],
      protoFile: fromBinary(FileDescriptorSetSchema, readFileSync(output)).file
    });
  } finally {
    rmSync(directory, { recursive: true });
  }
}

describe("protobufSchema", () => {
  it("accepts compiled definitions", () => {
    const result = protobufSchema.safeParse(compileFixture());

    expect(result.error).toBeUndefined();
    expect(
      result.data?.protoFile
        .at(-1)
        ?.messageType.find(message => message.name === "Book")
        ?.nestedType.map(message => message.name)
    ).toEqual(["Chapter", "CopiesEntry"]);
  });

  it("rejects a malformed file", () => {
    const spec = compileFixture();
    spec.protoFile[0]!.messageType = [{ name: "Broken" }] as never;

    expect(protobufSchema.safeParse(spec).error?.issues[0]?.path).toEqual([
      "protoFile",
      0,
      "messageType",
      0,
      "field"
    ]);
  });

  it("converts the recursive message to JSON Schema", async () => {
    const { schema } = await extractSchemaWithSource(protobufSchema);

    expect(schema).toMatchObject({
      type: "object",
      required: ["fileToGenerate", "protoFile"]
    });
    expect(JSON.stringify(schema)).toContain('"$ref"');
  });
});
