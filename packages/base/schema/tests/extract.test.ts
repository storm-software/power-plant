import { JsonSchema, Schema } from "effect";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";
import * as zm from "zod/mini";
import {
  bundleReferences,
  extract,
  extractHash,
  extractResolvedVariant,
  extractSchema,
  extractSchemaWithSource,
  extractSource,
  extractTSType,
  extractVariant
} from "../src/extract";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const tsTypeFixtures = join(packageRoot, "tests/fixtures/extract-ts-type");
const extractTsOptions = { cwd: packageRoot };

describe("schema/src/extract.ts", () => {
  it("bundleReferences rewrites internal document references", () => {
    const bundled = bundleReferences({
      $id: "https://example.dev/root.json",
      $defs: {
        User: {
          $id: "#/defs/user",
          type: "object",
          properties: {
            name: { type: "string" }
          }
        }
      },
      properties: {
        user: { $ref: "#/defs/user" }
      },
      type: "object"
    } as any) as any;

    expect(bundled.properties.user.$ref).toContain("#");
  });

  it("bundleReferences keeps JSON Pointer references on their target", () => {
    const schema = {
      type: "object",
      properties: { user: { $ref: "#/$defs/User" } },
      $defs: {
        User: { type: "object", properties: { name: { type: "string" } } },
        Other: { type: "string" }
      }
    } as any;

    expect(bundleReferences(schema)).toEqual(schema);
  });

  it("extractHash creates deterministic hashes for the same input", () => {
    const schema = { type: "string" } as any;

    const hashOne = extractHash("json-schema", schema);
    const hashTwo = extractHash("json-schema", schema);

    expect(hashOne).toBe(hashTwo);
    expect(hashOne.length).toBeGreaterThan(0);
  });

  it("extractResolvedVariant and extractVariant classify inputs", () => {
    expect(extractResolvedVariant({ type: "string" } as any)).toBe(
      "json-schema"
    );
    expect(extractVariant("./schema.ts#default")).toBe("file-reference");
    expect(
      extractVariant({
        schema: "./schema.ts#default"
      } as any)
    ).toBe("file-reference");
  });

  it("extractSource wraps schema with source metadata", () => {
    const source = extractSource("json-schema", { type: "number" } as any);

    expect(source.variant).toBe("json-schema");
    expect(source.schema).toEqual({ type: "number" });
    expect(source.hash.length).toBeGreaterThan(0);
  });

  it("extractSchema bundles direct JSON Schema input", async () => {
    await expect(
      extractSchema({ type: "object", properties: {} } as any)
    ).resolves.toEqual({ type: "object", properties: {} });
  });

  it("extractSchemaWithSource and extract return normalized schema payloads", async () => {
    const withSource = await extractSchemaWithSource(
      { type: "string" } as any,
      {
        skipCache: true
      }
    );
    expect(withSource.variant).toBe("json-schema");
    expect(withSource.schema).toEqual({ type: "string" });
    expect(withSource.source.variant).toBe("json-schema");

    const extracted = await extract({ type: "string" } as any);
    expect(extracted.variant).toBe("json-schema");
    expect(extracted.schema).toEqual({ type: "string" });
    expect(extracted.hash.length).toBeGreaterThan(0);
  });

  describe.each([
    ["zod", z],
    ["zod/mini", zm]
  ])("%s schemas", (_, { array, bigint, custom, number, object, string }) => {
    it("extracts the input JSON Schema", async () => {
      const result = await extractSchemaWithSource(
        object({ name: string(), tags: array(string()) }) as any
      );

      expect(result.variant).toBe("standard-schema");
      expect(result.schema).toMatchObject({
        type: "object",
        properties: {
          name: { type: "string" },
          tags: { type: "array", items: { type: "string" } }
        },
        required: ["name", "tags"]
      });
      expect(result.schema).not.toHaveProperty("def");
    });

    it("accepts any value for types that JSON Schema can not express", async () => {
      const result = await extractSchemaWithSource(
        object({ id: bigint(), node: custom() }) as any
      );

      expect(result.schema).toMatchObject({ properties: { id: {}, node: {} } });
    });

    it("hashes by schema structure", () => {
      const hash = (schema: unknown) =>
        extractHash("standard-schema", schema as any);

      expect(hash(object({ a: string() }))).toBe(hash(object({ a: string() })));
      expect(hash(object({ a: string() }))).not.toBe(
        hash(object({ a: number() }))
      );
    });
  });

  describe("effect schemas", () => {
    class User extends Schema.Class<User>("User")({ name: Schema.String }) {}

    it("extracts the encoded JSON Schema from structs", async () => {
      const input = Schema.Struct({
        id: Schema.NumberFromString,
        tags: Schema.optionalKey(Schema.Array(Schema.String))
      });
      const result = await extractSchemaWithSource(input);

      expect(result.variant).toBe("effect");
      expect(result.source.variant).toBe("effect");
      expect(result.source.schema).toBe(input);
      expect(result.schema).toMatchObject({
        type: "object",
        properties: {
          id: { type: "string" },
          tags: { type: "array", items: { type: "string" } }
        },
        required: ["id"]
      });
    });

    it("supports wrapped, class, and recursive schemas", async () => {
      interface Tree {
        readonly children: readonly Tree[];
      }
      const Tree = Schema.Struct({
        children: Schema.Array(Schema.suspend((): Schema.Codec<Tree> => Tree))
      }).annotate({ identifier: "Tree" });

      const user = (await extract({ schema: User } as any)).schema as any;
      const userKey = user.$ref.replace("#/$defs/", "");
      expect(user.$defs[userKey].properties).toEqual({
        name: { type: "string" }
      });

      const tree = (await extract(Tree)).schema as any;
      expect(tree.$ref).toBe("#/$defs/Tree");
      expect(tree.$defs.Tree.properties.children.items.$ref).toBe(
        "#/$defs/Tree"
      );
    });

    it("hashes by schema structure", () => {
      const hash = (schema: any) => extractHash("effect", schema);

      expect(hash(Schema.Struct({ a: Schema.String }))).toBe(
        hash(Schema.Struct({ a: Schema.String }))
      );
      expect(hash(Schema.Struct({ a: Schema.String }))).not.toBe(
        hash(Schema.Struct({ a: Schema.Boolean }))
      );
    });

    it("resolves file references to exported schemas", async () => {
      const result = await extract(
        `${tsTypeFixtures}/effect.ts#Account`,
        extractTsOptions
      );

      expect((result as any).source.variant).toBe("effect");
      expect(result.schema).toMatchObject({
        type: "object",
        properties: { email: { type: "string" } }
      });
    }, 30_000);
  });

  describe("effect JsonSchema", () => {
    const document = Schema.toJsonSchemaDocument(
      Schema.Struct({
        user: Schema.Struct({
          age: Schema.Finite.check(Schema.isGreaterThan(0))
        }).annotate({ identifier: "User" })
      })
    );
    const expected = {
      type: "object",
      properties: { user: { $ref: "#/$defs/User" } },
      $defs: {
        User: {
          type: "object",
          properties: { age: { type: "number", exclusiveMinimum: 0 } }
        }
      }
    };
    const openapi = JsonSchema.toMultiDocumentOpenApi3_1({
      dialect: "draft-2020-12",
      schemas: [document.schema],
      definitions: document.definitions
    });

    it.each([
      ["draft-2020-12", document],
      ["draft-07", JsonSchema.toDocumentDraft07(document)],
      ["draft-04", JsonSchema.toDocumentDraft04(document)],
      [
        "openapi-3.1",
        {
          dialect: openapi.dialect,
          schema: openapi.schemas[0],
          definitions: openapi.definitions
        }
      ],
      [
        "openapi-3.0",
        {
          dialect: "openapi-3.0",
          schema: {
            type: "object",
            properties: { user: { $ref: "#/components/schemas/User" } }
          },
          definitions: {
            User: {
              type: "object",
              properties: {
                age: { type: "number", minimum: 0, exclusiveMinimum: true }
              }
            }
          }
        }
      ]
    ] as const)("keeps the definitions of %s documents", async (_, input) => {
      for (const config of [input, { schema: input }]) {
        const result = await extract(config as any);
        expect(result.variant).toBe("json-schema");
        expect(result.schema).toMatchObject(expected);
      }
      await expect(extractSchema(input as any)).resolves.toMatchObject(
        expected
      );
    });

    it("accepts plain JsonSchema objects", async () => {
      const schemas: JsonSchema.JsonSchema[] = [
        document.schema,
        { anyOf: [{ type: "string" }, { type: "null" }] },
        { type: "string", enum: ["a", "b"] },
        { type: "array", items: { type: "number" } },
        { $ref: "#/$defs/A", $defs: { A: { type: "string" } } }
      ];

      for (const schema of schemas) {
        const result = await extract(schema as any);
        expect(result.variant).toBe("json-schema");
        expect(result.schema).toEqual(schema);
      }
    });
  });

  describe("extractTSType", () => {
    it("rejects input that is not a file reference", async () => {
      await expect(extractTSType({} as any)).rejects.toThrow(
        /Failed to extract a file reference/
      );
    });

    it("generates JSON Schema for a named export from a fixture module", async () => {
      const schema = await extractTSType(
        `${tsTypeFixtures}/simple.ts#User`,
        extractTsOptions
      );

      expect(schema).toMatchObject({
        type: "object",
        properties: {
          id: expect.objectContaining({ type: "string" }),
          name: expect.objectContaining({ type: "string" }),
          age: expect.objectContaining({ type: "number" })
        },
        required: expect.arrayContaining(["id", "name"])
      });
      expect(schema).not.toEqual({ type: "object" });
    });

    it("accepts a FileReference object with file and export", async () => {
      const schema = await extractTSType(
        {
          file: `${tsTypeFixtures}/simple.ts`,
          export: "UserName"
        },
        extractTsOptions
      );

      expect(schema).toMatchObject({ type: "string" });
    });

    it("bundles imported types across the module graph", async () => {
      const schema = await extractTSType(
        `${tsTypeFixtures}/with-import.ts#ImportedUser`,
        extractTsOptions
      );

      expect(schema).toMatchObject({
        type: "object",
        properties: {
          id: expect.objectContaining({ type: "string" }),
          label: expect.objectContaining({ type: "string" })
        },
        required: expect.arrayContaining(["id", "label"])
      });
    });

    it("wraps generator failures with file path and export name", async () => {
      await expect(
        extractTSType(
          `${tsTypeFixtures}/simple.ts#NotARealExport`,
          extractTsOptions
        )
      ).rejects.toThrow(
        /Failed to generate a JSON schema for.*simple\.ts.*using the type "NotARealExport"/
      );
    });

    it("invokes logger.debug when schema generation succeeds", async () => {
      const debug = vi.fn();
      await extractTSType(`${tsTypeFixtures}/simple.ts#User`, {
        ...extractTsOptions,
        logger: {
          debug,
          info: vi.fn(),
          warn: vi.fn(),
          error: vi.fn()
        }
      });

      expect(debug).toHaveBeenCalledWith(
        expect.stringMatching(
          /Generating JSON schema for bundled.*simple\.ts.*using the type "User"/
        )
      );
    });

    it("ignores extract-only options that are invalid for esbuild.build", async () => {
      const schema = await extractTSType(`${tsTypeFixtures}/simple.ts#User`, {
        ...extractTsOptions,
        // These must not be forwarded to esbuild.build() (cwd especially).
        logger: {
          debug: vi.fn(),
          info: vi.fn(),
          warn: vi.fn(),
          error: vi.fn()
        },
        reflection: "default",
        exclude: ["**/node_modules/**"],
        // Powerlines resolveOptions often sets packages:"external" — must not
        // apply when the schema module itself is the entry point.
        packages: "external",
        external: ["*"],
        alias: { "@shell-shock/core": "/nonexistent" },
        inject: ["./inject-shim.js"]
      } as any);

      expect(schema).toMatchObject({
        type: "object",
        properties: {
          id: expect.objectContaining({ type: "string" })
        }
      });
    });

    it("resolves package entry points using options.cwd / tsconfig dir", async () => {
      // Simulate Nx running from a parent dir while the package lives under cwd.
      const previousCwd = process.cwd();
      process.chdir(packageRoot);

      try {
        const schema = await extractTSType(`${tsTypeFixtures}/simple.ts#User`, {
          cwd: packageRoot,
          tsconfig: `${packageRoot}/tsconfig.json`
        });

        expect(schema).toMatchObject({
          type: "object",
          properties: {
            id: expect.objectContaining({ type: "string" })
          }
        });
      } finally {
        process.chdir(previousCwd);
      }
    });
  });

  describe("extractSchemaWithSource empty object", () => {
    it("treats literal {} as an any JSON schema", async () => {
      const extracted = await extractSchemaWithSource({});

      expect(extracted.variant).toBe("json-schema");
      expect(extracted.schema).toEqual({
        type: [
          "string",
          "number",
          "integer",
          "boolean",
          "null",
          "array",
          "object"
        ]
      });
    });

    it("does not treat file-reference objects as empty", async () => {
      const extracted = await extractSchemaWithSource(
        {
          file: `${tsTypeFixtures}/simple.ts`,
          export: "User"
        },
        extractTsOptions
      );

      expect(extracted.schema).toMatchObject({
        type: "object",
        properties: {
          id: expect.objectContaining({ type: "string" })
        }
      });
    });
  });
});
