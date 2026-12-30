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

import type { FileDescriptorProto } from "@bufbuild/protobuf/wkt";
import { execute } from "@power-plant/core";
import { compile } from "@power-plant/protobuf-input";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import type { Options } from "../src/proto";
import generator from "../src/proto";

let cwd!: string;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "protobuf-proto-test-"));
});

afterEach(async () => {
  await rm(cwd, { recursive: true });
});

/**
 * Writes the file, and compiles it with protoc.
 */
async function write(
  schema: unknown,
  options: Options & { outputPath?: string } = {}
): Promise<{ source: string; file: FileDescriptorProto }> {
  await execute(
    { ...generator, input: { input: () => schema } } as never,
    { cwd, message: "User", package: "acme.v1", ...options } as never
  );
  const path = join(options.outputPath ?? cwd, "schema.proto");
  const { protoFile } = await compile([path], options.outputPath ?? cwd);

  return { source: await readFile(path, "utf8"), file: protoFile.at(-1)! };
}

const numbersOf = (file: FileDescriptorProto, name = "User") =>
  Object.fromEntries(
    file.messageType
      .find(message => message.name === name)!
      .field.map(field => [field.name, field.number])
  );

const object = (properties: Record<string, unknown>, rest: object = {}) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  ...rest
});

describe("conversion", () => {
  it("converts a Zod schema", async () => {
    const Address = z
      .object({ street: z.string() })
      .meta({ id: "Address", description: "Where someone lives." });
    const { source } = await write(
      z.object({
        id: z.string().meta({ "x-protobuf-number": 4 }),
        displayName: z.string().optional().describe("The name to show."),
        age: z.int32().nullable(),
        score: z.number(),
        active: z.boolean(),
        "last-seen": z.int(),
        status: z.enum(["active", "on-hold"]),
        tags: z.array(z.string()),
        limits: z.record(z.string(), z.number()),
        home: Address,
        previous: z.array(Address).optional(),
        settings: z.object({ theme: z.string() }),
        contact: z.union([
          z.object({ kind: z.literal("email"), address: z.string() }),
          z.object({ kind: z.literal("phone"), number: z.string() })
        ])
      })
    );

    expect(source).toMatchInlineSnapshot(`
      "syntax = "proto3";

      package acme.v1;

      message User {
        enum Status {
          STATUS_UNSPECIFIED = 0;
          STATUS_ACTIVE = 1;
          STATUS_ON_HOLD = 2;
        }

        message Settings {
          string theme = 1;
        }

        message ContactEmail {
          string kind = 1;
          string address = 2;
        }

        message ContactPhone {
          string kind = 1;
          string number = 2;
        }

        // The name to show.
        optional string display_name = 1;
        optional int32 age = 2;
        double score = 3;
        string id = 4;
        bool active = 5;
        int64 last_seen = 6 [json_name = "last-seen"];
        Status status = 7;
        repeated string tags = 8;
        map<string, double> limits = 9;
        .acme.v1.Address home = 10;
        repeated .acme.v1.Address previous = 11;
        Settings settings = 12;
        oneof contact {
          ContactEmail contact_email = 13;
          ContactPhone contact_phone = 14;
        }
      }

      // Where someone lives.
      message Address {
        string street = 1;
      }
      "
    `);
  });

  it("uses formats to choose scalar types", async () => {
    const { source } = await write(
      object({
        a: { type: "integer", format: "uint64" },
        b: { type: "integer", format: "sfixed32" },
        c: { type: "number", format: "float" },
        d: { type: "string", format: "byte" },
        e: { type: "integer", minimum: 0, maximum: 4294967295 },
        f: {
          type: "array",
          maxItems: 125,
          items: {
            type: "array",
            prefixItems: [{ type: "integer" }, { type: "string" }],
            minItems: 2,
            maxItems: 2
          }
        }
      })
    );

    expect(source).toContain(
      [
        "  uint64 a = 1;",
        "  sfixed32 b = 2;",
        "  float c = 3;",
        "  bytes d = 4;",
        "  uint32 e = 5;",
        "  map<int64, string> f = 6;"
      ].join("\n")
    );
  });

  it("supports recursive schemas", async () => {
    const Node = z.object({
      name: z.string(),
      get children() {
        return z.array(Node);
      }
    });
    const { source } = await write(Node, { message: "Node" });

    expect(source).toContain("repeated .acme.v1.Node children = 2;");
  });

  it("uses the title as the default message name", async () => {
    const { source } = await write(
      object({ id: { type: "string" } }, { title: "user profile" }),
      { message: undefined, package: undefined }
    );

    expect(source).toBe(
      'syntax = "proto3";\n\nmessage UserProfile {\n  string id = 1;\n}\n'
    );
  });

  it.each([
    [
      "tuples",
      { type: "array", prefixItems: [{ type: "string" }, { type: "number" }] }
    ],
    ["mixed unions", { anyOf: [{ type: "string" }, { type: "number" }] }],
    ["type unions", { type: ["string", "number"] }],
    [
      "nested arrays",
      { type: "array", items: { type: "array", items: { type: "string" } } }
    ],
    [
      "nested records",
      {
        type: "object",
        additionalProperties: {
          type: "object",
          additionalProperties: { type: "string" }
        }
      }
    ],
    [
      "message keys",
      {
        type: "array",
        maxItems: 125,
        items: {
          type: "array",
          prefixItems: [object({ id: { type: "string" } }), { type: "string" }],
          minItems: 2,
          maxItems: 2
        }
      }
    ],
    ["nullable arrays", { type: ["array", "null"], items: { type: "string" } }],
    ["unnamed variants", { anyOf: [object({}), object({})] }]
  ])("fails with the path for %s", async (_name, field) => {
    await expect(write(object({ field }))).rejects.toThrow(
      /Can not convert the schema at "#\/properties\/field/
    );
  });

  it("fails when two properties have the same field name", async () => {
    await expect(
      write(object({ userId: { type: "string" }, user_id: { type: "string" } }))
    ).rejects.toThrow('more than one field is named "user_id"');
  });
});

describe("field numbers", () => {
  const string = { type: "string" };

  it("keeps numbers when fields are added, moved, removed, and restored", async () => {
    await write(object({ a: string, b: string, c: string }));

    const added = await write(
      object({ d: string, c: string, b: string, a: string })
    );
    expect(numbersOf(added.file)).toEqual({ a: 1, b: 2, c: 3, d: 4 });

    const removed = await write(object({ d: string, a: string }));
    expect(numbersOf(removed.file)).toEqual({ a: 1, d: 4 });
    expect(removed.source).toContain(
      '  reserved 2 to 3;\n  reserved "b", "c";'
    );

    // The numbers of removed fields stay reserved, so a restored field gets a new one.
    const restored = await write(object({ b: string, d: string, a: string }));
    expect(numbersOf(restored.file)).toEqual({ a: 1, d: 4, b: 5 });
    expect(restored.source).toContain('  reserved 2 to 3;\n  reserved "c";');

    const unchanged = await write(object({ b: string, d: string, a: string }));
    expect(unchanged.source).toBe(restored.source);
  });

  it("keeps the numbers of enums and nested messages", async () => {
    const schema = (values: string[], properties: string[]) =>
      object({
        status: { type: "string", enum: values },
        nested: object(Object.fromEntries(properties.map(key => [key, string])))
      });
    await write(schema(["a", "b"], ["x", "y"]));
    const { source } = await write(schema(["c", "b"], ["z", "y"]));

    expect(source).toContain(
      [
        "  enum Status {",
        "    reserved 1;",
        '    reserved "STATUS_A";',
        "    STATUS_UNSPECIFIED = 0;",
        "    STATUS_B = 2;",
        "    STATUS_C = 3;",
        "  }"
      ].join("\n")
    );
    expect(source).toContain("    string y = 2;\n    string z = 3;");
  });

  it("reads the existing file from the output path", async () => {
    const outputPath = await mkdtemp(join(cwd, "output-"));
    await write(object({ a: string, b: string }), { outputPath });
    const { file } = await write(object({ b: string }), { outputPath });

    expect(numbersOf(file)).toEqual({ b: 2 });
  });

  it("prefers explicit numbers", async () => {
    await write(object({ a: string, b: string }));
    const { file, source } = await write(
      object({ a: { ...string, "x-protobuf-number": 9 }, b: string })
    );

    expect(numbersOf(file)).toEqual({ a: 9, b: 2 });
    expect(source).toContain("reserved 1;");
  });

  it("does not use the range of the implementation", async () => {
    await writeFile(
      join(cwd, "schema.proto"),
      'syntax = "proto3";\npackage acme.v1;\nmessage User { string a = 18999; }'
    );
    const { file } = await write(object({ a: string, b: string }));

    expect(numbersOf(file)).toEqual({ a: 18999, b: 20000 });
  });

  it("keeps open-ended reservations", async () => {
    await writeFile(
      join(cwd, "schema.proto"),
      'syntax = "proto3";\npackage acme.v1;\nmessage User { reserved 100 to max; string a = 1; }'
    );
    const { source } = await write(object({ a: string, b: string }));

    expect(source).toContain("reserved 100 to max;");
    expect(source).toContain("string b = 2;");
  });

  it.each([
    ["duplicate", { a: 1, b: 1 }, "both use the number 1"],
    ["reserved range", { a: 19500 }, "can not use the number 19500"],
    ["zero", { a: 0 }, "can not use the number 0"]
  ])("rejects a %s number", async (_name, numbers, message) => {
    await expect(
      write(
        object(
          Object.fromEntries(
            Object.entries(numbers).map(([name, number]) => [
              name,
              { ...string, "x-protobuf-number": number }
            ])
          )
        )
      )
    ).rejects.toThrow(message);
  });

  it("rejects a number that the existing file reserves", async () => {
    await write(object({ a: string, b: string }));
    await write(object({ a: string }));

    await expect(
      write(object({ a: string, c: { ...string, "x-protobuf-number": 2 } }))
    ).rejects.toThrow("because the existing file reserves it");
  });

  it.each([
    ["scalar", { type: "boolean" }],
    ["array", { type: "array", items: string }],
    ["record", { type: "object", additionalProperties: string }],
    ["message", object({ id: string })]
  ])("rejects a change of type to a(n) %s", async (_name, type) => {
    await write(object({ a: string }));
    const before = await readFile(join(cwd, "schema.proto"), "utf8");

    await expect(write(object({ a: type }))).rejects.toThrow(
      'field 1 of "User" is "string" in the existing file'
    );
    expect(await readFile(join(cwd, "schema.proto"), "utf8")).toBe(before);
  });

  it.each([
    ["does not compile", "message User {", "could not be compiled"],
    [
      "has another root message",
      'syntax = "proto3"; message Account { string a = 1; }',
      'does not define the message "User"'
    ],
    [
      "has a service",
      'syntax = "proto3"; message User {} service Users { rpc Get(User) returns (User); }',
      "would be lost"
    ]
  ])("stops when the existing file %s", async (_name, content, message) => {
    await writeFile(join(cwd, "schema.proto"), content);

    await expect(write(object({ a: string }))).rejects.toThrow(message);
    expect(await readFile(join(cwd, "schema.proto"), "utf8")).toBe(content);
  });
});
