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

import type { Type } from "@deepkit/type";
import { isType, reflect, stringifyType } from "@deepkit/type";
import type { StandardJSONSchemaV1 } from "@standard-schema/spec";
import { extractFileReference } from "@stryke/convert/extract-file-reference";
import { resolveSafe } from "@stryke/fs/resolve";
import { murmurhash } from "@stryke/hash";
import { deepClone } from "@stryke/helpers/deep-clone";
import { omit } from "@stryke/helpers/omit";
import { isStandardJsonSchema } from "@stryke/json";
import { appendPath } from "@stryke/path/append";
import {
  findFileDotExtensionSafe,
  findFileExtensionSafe,
  findFilePath
} from "@stryke/path/find";
import { joinPaths } from "@stryke/path/join";
import { VALID_OBJECT_SOURCE_EXTENSIONS } from "@stryke/resolve/constants";
import { loadSafe } from "@stryke/resolve/load";
import type { InferLoadOptions, LoadReference } from "@stryke/resolve/types";
import { list } from "@stryke/string-format/list";
import { isBoolean, isObject, isSetString } from "@stryke/type-checks";
import { isSetObject } from "@stryke/type-checks/is-set-object";
import type { FileReferenceInput, FileSystemInterface } from "@stryke/types";
import {
  extractJsonSchema as extractJsonSchemaZod,
  isZod3Type,
  isZod4Type
} from "@stryke/zod";
import { toJsonSchema } from "@valibot/to-json-schema";
import defu from "defu";
import type { Plugin } from "esbuild";
import { build } from "esbuild";
import { createJiti } from "jiti";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { isAbsolute, resolve } from "node:path";
import ts, { DiagnosticCategory } from "typescript";
import type * as z3 from "zod/v3";
import { toJSONSchema as convertZod4SchemaToJsonSchema } from "zod/v4/core";
import { JSON_SCHEMA_TYPES } from "./constants";
import {
  Cache,
  DeclarationTransformer,
  ReflectionTransformer
} from "./deepkit";
import { reflectionToJsonSchema } from "./reflection";
import { mapStorageToFileSystem } from "./storage";
import {
  isEffectJsonSchemaDocument,
  isEffectSchema,
  isFileReference,
  isJsonSchema,
  isJsonSchemaObject,
  isSchema,
  isSchemaOf,
  isSchemaWithSource,
  isUntypedConfig,
  isUntypedConfigStrict,
  isUntypedSchema,
  isUntypedSchemaStrict,
  isValibotSchema
} from "./type-checks";
import type {
  BaseExtractOptions,
  EffectJsonSchemaDocument,
  EffectSchema,
  ExtractedSchemaEnvelope,
  InferExtractOptions,
  JsonSchema,
  SchemaConfig,
  SchemaConfigVariant,
  SchemaEnvelopeOf,
  SchemaSource,
  SchemaSourceConfig,
  SchemaSourceVariant,
  UntypedConfigObject,
  UntypedSchema,
  ValibotSchema
} from "./types";

const SCHEMA_BUNDLE_BASE_URI = "https://power-plant.invalid/";

function isWrappedSchemaConfig<TSpec = any>(
  input: SchemaConfig<TSpec>
): input is { schema: SchemaConfig<TSpec> } {
  if (!isSetObject(input) || !("schema" in input)) {
    return false;
  }

  if ("hash" in input || "variant" in input || "source" in input) {
    return false;
  }

  return true;
}

function unwrapSchemaConfig<TSpec = any>(
  input: SchemaConfig<TSpec>
): SchemaConfig<TSpec> {
  // An Effect JSON Schema document also has a `schema` property, but unwrapping it would drop its definitions.
  const config =
    !isEffectJsonSchemaDocument(input) && isWrappedSchemaConfig(input)
      ? (input.schema as SchemaConfig<TSpec>)
      : input;

  return isEffectJsonSchemaDocument(config)
    ? (convertEffectDocumentToJsonSchema(config) as SchemaConfig<TSpec>)
    : config;
}

function normalizeUri(uri: string): string {
  return uri.endsWith("#") ? uri.slice(0, -1) : uri;
}

function stripUriFragment(uri: string): string {
  const hashIndex = uri.indexOf("#");

  return hashIndex >= 0 ? uri.slice(0, hashIndex) : uri;
}

function escapeJsonPointerToken(token: string): string {
  return token.replaceAll("~", "~0").replaceAll("/", "~1");
}

function toJsonPointer(path: string[]): string {
  if (path.length === 0) {
    return "";
  }

  return `/${path.map(segment => escapeJsonPointerToken(segment)).join("/")}`;
}

function resolveUri(reference: string, baseUri: string): string {
  try {
    return normalizeUri(new URL(reference, baseUri).toString());
  } catch {
    return normalizeUri(reference);
  }
}

function collectReferenceTargets(
  value: unknown,
  path: string[],
  baseUri: string,
  uriToPointer: Map<string, string>,
  dynamicUriToFragment: Map<string, string>
): void {
  if (!isSetObject(value)) {
    return;
  }

  const schema = value as Record<string, unknown>;
  const pointer = toJsonPointer(path);

  const currentBaseUri = isSetString(schema.$id)
    ? resolveUri(schema.$id, baseUri)
    : baseUri;

  const currentDocumentUri = stripUriFragment(currentBaseUri);

  // Only the document root and `$id` nodes establish a base URI.
  if (path.length === 0 || isSetString(schema.$id)) {
    uriToPointer.set(currentBaseUri, pointer);
    if (!uriToPointer.has(currentDocumentUri)) {
      uriToPointer.set(currentDocumentUri, pointer);
    }
  }

  if (isSetString(schema.$anchor)) {
    uriToPointer.set(`${currentDocumentUri}#${schema.$anchor}`, pointer);
  }

  if (isSetString(schema.$dynamicAnchor)) {
    const dynamicTarget = `${currentDocumentUri}#${schema.$dynamicAnchor}`;
    uriToPointer.set(dynamicTarget, pointer);
    dynamicUriToFragment.set(dynamicTarget, `#${schema.$dynamicAnchor}`);
  }

  for (const [key, child] of Object.entries(schema)) {
    if (Array.isArray(child)) {
      child.forEach((entry, index) => {
        collectReferenceTargets(
          entry,
          [...path, key, String(index)],
          currentBaseUri,
          uriToPointer,
          dynamicUriToFragment
        );
      });
      continue;
    }

    collectReferenceTargets(
      child,
      [...path, key],
      currentBaseUri,
      uriToPointer,
      dynamicUriToFragment
    );
  }
}

function resolveReferencePointer(
  uri: string,
  uriToPointer: Map<string, string>
): string | undefined {
  const exactPointer = uriToPointer.get(uri);
  if (exactPointer !== undefined) {
    return exactPointer;
  }

  const documentUri = stripUriFragment(uri);
  const documentPointer = uriToPointer.get(documentUri);
  const fragment = uri.slice(documentUri.length + 1);

  // A JSON Pointer fragment is relative to the document that contains it.
  return documentPointer !== undefined && fragment.startsWith("/")
    ? `${documentPointer}${fragment}`
    : documentPointer;
}

function rewriteReferenceTargets(
  value: unknown,
  path: string[],
  baseUri: string,
  uriToPointer: Map<string, string>,
  dynamicUriToFragment: Map<string, string>
): void {
  if (!isSetObject(value)) {
    return;
  }

  const schema = value as Record<string, unknown>;

  const currentBaseUri = isSetString(schema.$id)
    ? resolveUri(schema.$id, baseUri)
    : baseUri;

  if (isSetString(schema.$ref)) {
    const resolvedRefUri = resolveUri(schema.$ref, currentBaseUri);
    const pointer = resolveReferencePointer(resolvedRefUri, uriToPointer);

    if (pointer !== undefined) {
      schema.$ref = pointer.length > 0 ? `#${pointer}` : "#";
    }
  }

  if (isSetString(schema.$dynamicRef)) {
    const resolvedDynamicRefUri = resolveUri(
      schema.$dynamicRef,
      currentBaseUri
    );
    const dynamicFragment = dynamicUriToFragment.get(resolvedDynamicRefUri);

    if (dynamicFragment) {
      schema.$dynamicRef = dynamicFragment;
    } else {
      const pointer = resolveReferencePointer(
        resolvedDynamicRefUri,
        uriToPointer
      );

      if (pointer !== undefined) {
        schema.$dynamicRef = pointer.length > 0 ? `#${pointer}` : "#";
      }
    }
  }

  for (const [key, child] of Object.entries(schema)) {
    if (Array.isArray(child)) {
      child.forEach((entry, index) => {
        rewriteReferenceTargets(
          entry,
          [...path, key, String(index)],
          currentBaseUri,
          uriToPointer,
          dynamicUriToFragment
        );
      });
      continue;
    }

    rewriteReferenceTargets(
      child,
      [...path, key],
      currentBaseUri,
      uriToPointer,
      dynamicUriToFragment
    );
  }
}

/**
 * Bundles all external references in a JSON Schema into a single schema document by collecting all reference targets and rewriting the references to point to the bundled definitions. This ensures that the resulting schema is self-contained and can be used independently without relying on external documents.
 *
 * @param schema - The JSON Schema to bundle references for.
 * @returns A new JSON Schema with all references bundled and rewritten to point to the bundled definitions.
 */
export function bundleReferences(schema: JsonSchema): JsonSchema {
  if (!isSetObject(schema)) {
    return schema;
  }

  const bundledSchema = deepClone(schema) as Record<string, unknown>;
  const baseUri = isSetString(bundledSchema.$id)
    ? resolveUri(bundledSchema.$id, SCHEMA_BUNDLE_BASE_URI)
    : SCHEMA_BUNDLE_BASE_URI;

  const uriToPointer = new Map<string, string>();
  const dynamicUriToFragment = new Map<string, string>();

  collectReferenceTargets(
    bundledSchema,
    [],
    baseUri,
    uriToPointer,
    dynamicUriToFragment
  );

  rewriteReferenceTargets(
    bundledSchema,
    [],
    baseUri,
    uriToPointer,
    dynamicUriToFragment
  );

  return bundledSchema;
}

function convertNestedUntypedSchema(value: unknown): unknown {
  if (isUntypedSchema(value)) {
    return convertUntypedSchemaToJsonSchema(value);
  }

  if (isSetObject(value)) {
    if (isUntypedConfig(value)) {
      return convertUntypedConfigToJsonSchema(value);
    }

    const nested = value as Record<string, unknown>;
    if ("$schema" in nested && isUntypedSchema(nested.$schema)) {
      return convertUntypedSchemaToJsonSchema(nested.$schema);
    }
  }

  return value;
}

function convertNestedUntypedSchemaArray(value: unknown): unknown {
  if (!Array.isArray(value)) {
    return value;
  }

  return value.map(item => convertNestedUntypedSchema(item));
}

function convertValibotSchemaToJsonSchema(schema: unknown): JsonSchema {
  return toJsonSchema(schema as never, {
    target: "draft-2020-12"
  }) as JsonSchema;
}

function convertEffectSchemaToJsonSchema(schema: EffectSchema): JsonSchema {
  // `effect` is an optional peer that is slow to load, so only load it when an Effect schema is provided.
  const { toStandardJSONSchemaV1 } = createRequire(import.meta.url)(
    "effect/Schema"
  ) as typeof import("effect/Schema");

  return toStandardJSONSchemaV1(schema)["~standard"].jsonSchema.input({
    target: "draft-2020-12"
  }) as JsonSchema;
}

/**
 * Rewrites the boolean `exclusiveMinimum` and `exclusiveMaximum` keywords of draft-04 to their numeric draft-07 form.
 */
function convertDraft04Bounds<T>(schema: T): T {
  return JSON.parse(JSON.stringify(schema), (_, value) => {
    if (isSetObject(value)) {
      const node = value as Record<string, unknown>;
      for (const [exclusive, inclusive] of [
        ["exclusiveMinimum", "minimum"],
        ["exclusiveMaximum", "maximum"]
      ] as const) {
        if (node[exclusive] === true) {
          node[exclusive] = node[inclusive];
          delete node[inclusive];
        } else if (node[exclusive] === false) {
          delete node[exclusive];
        }
      }
    }

    return value;
  }) as T;
}

function convertEffectDocumentToJsonSchema(
  document: EffectJsonSchemaDocument
): JsonSchema {
  let { schema, definitions } = document;

  if (document.dialect !== "draft-2020-12") {
    const { fromSchemaDraft07, fromSchemaOpenApi3_0, fromSchemaOpenApi3_1 } =
      createRequire(import.meta.url)(
        "effect/JsonSchema"
      ) as typeof import("effect/JsonSchema");

    if (document.dialect.startsWith("openapi")) {
      const convert = (value: typeof schema) =>
        (document.dialect === "openapi-3.0"
          ? fromSchemaOpenApi3_0(value)
          : fromSchemaOpenApi3_1(value)
        ).schema;

      schema = convert(schema);
      definitions = Object.fromEntries(
        Object.entries(definitions).map(([key, value]) => [key, convert(value)])
      );
    } else {
      const root = { ...schema, definitions };
      ({ schema, definitions } = fromSchemaDraft07(
        document.dialect === "draft-04" ? convertDraft04Bounds(root) : root
      ));
    }
  }

  return {
    ...schema,
    ...(Object.keys(definitions).length > 0 ? { $defs: definitions } : {})
  } as JsonSchema;
}

function convertUntypedSchemaToJsonSchema(
  schema: UntypedSchema | Record<string, unknown>
): JsonSchema {
  const source = schema as Record<string, unknown>;
  const jsonSchema: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(source)) {
    if (
      key === "tsType" ||
      key === "markdownType" ||
      key === "tags" ||
      key === "args" ||
      key === "resolve"
    ) {
      continue;
    }

    if (key === "id" && isSetString(value)) {
      jsonSchema.$id = value;
      continue;
    }

    if (
      key === "properties" ||
      key === "patternProperties" ||
      key === "dependentSchemas" ||
      key === "$defs" ||
      key === "definitions"
    ) {
      if (!isSetObject(value)) {
        jsonSchema[key] = value;
        continue;
      }

      jsonSchema[key] = Object.fromEntries(
        Object.entries(value).map(([propertyKey, propertyValue]) => [
          propertyKey,
          convertNestedUntypedSchema(propertyValue)
        ])
      );
      continue;
    }

    if (
      key === "items" ||
      key === "contains" ||
      key === "if" ||
      key === "then" ||
      key === "else" ||
      key === "not" ||
      key === "propertyNames" ||
      key === "additionalProperties" ||
      key === "unevaluatedProperties"
    ) {
      jsonSchema[key] = convertNestedUntypedSchema(value);
      continue;
    }

    if (key === "oneOf" || key === "anyOf" || key === "allOf") {
      jsonSchema[key] = convertNestedUntypedSchemaArray(value);
      continue;
    }

    jsonSchema[key] = value;
  }

  return jsonSchema;
}

function convertUntypedConfigToJsonSchema(
  input: UntypedConfigObject
): JsonSchema {
  const inputObject = input as Record<string, unknown>;
  const base = isUntypedSchema(inputObject.$schema)
    ? convertUntypedSchemaToJsonSchema(inputObject.$schema)
    : {};
  const properties: Record<string, JsonSchema> = {};

  for (const [key, value] of Object.entries(inputObject)) {
    if (key.startsWith("$")) {
      continue;
    }

    if (!isSetObject(value)) {
      continue;
    }

    if (isUntypedConfig(value)) {
      properties[key] = convertUntypedConfigToJsonSchema(value);
      continue;
    }

    const nested = value as Record<string, unknown>;
    if ("$schema" in nested && isUntypedSchema(nested.$schema)) {
      properties[key] = convertUntypedSchemaToJsonSchema(nested.$schema);
      continue;
    }

    if (isUntypedSchema(value)) {
      properties[key] = convertUntypedSchemaToJsonSchema(value);
    }
  }

  if (!isJsonSchemaObject(base)) {
    throw new Error(
      `Failed to convert untyped input to JSON Schema. The base schema must be a valid JSON Schema object.`
    );
  }

  const baseProperties = isSetObject(base.properties) ? base.properties : {};
  const mergedProperties = {
    ...baseProperties,
    ...properties
  };

  return {
    ...base,
    type: base.type ?? "object",
    ...(Object.keys(mergedProperties).length > 0
      ? { properties: mergedProperties }
      : {})
  };
}

/**
 * Creates a hash string for a given schema definition input.
 */
export function extractHash(
  variant: SchemaConfigVariant,
  input: SchemaConfig
): string {
  const unwrappedConfig = unwrapSchemaConfig(input);
  if (isSchemaWithSource(input) || isSchema(input)) {
    return murmurhash({ variant, input: unwrappedConfig });
  }

  if (isSetString(unwrappedConfig)) {
    return murmurhash({ variant, input: unwrappedConfig });
  } else if (isBoolean(unwrappedConfig)) {
    return murmurhash({ variant, input: unwrappedConfig });
  } else if (isEffectSchema(unwrappedConfig)) {
    return murmurhash({
      variant,
      input: convertEffectSchemaToJsonSchema(unwrappedConfig)
    });
  } else if (isSetObject(unwrappedConfig)) {
    if (isZod3Type(unwrappedConfig)) {
      return murmurhash({ variant, input: unwrappedConfig._def });
    } else if (isZod4Type(unwrappedConfig)) {
      // The `~standard` property is the same for every Zod schema, so it can not identify one.
      return murmurhash({ variant, input: extractJsonSchema(unwrappedConfig) });
    } else if (isType(unwrappedConfig)) {
      return murmurhash({ variant, input: stringifyType(unwrappedConfig) });
    } else if (isStandardJsonSchema(unwrappedConfig)) {
      return murmurhash({ variant, input: unwrappedConfig["~standard"] });
    } else if (isJsonSchema(unwrappedConfig)) {
      return murmurhash({ variant, input: unwrappedConfig });
    } else if (isValibotSchema(unwrappedConfig)) {
      return murmurhash({
        variant,
        input: convertValibotSchemaToJsonSchema(unwrappedConfig)
      });
    } else if (isUntypedConfig(unwrappedConfig)) {
      return murmurhash({
        variant,
        input: convertUntypedConfigToJsonSchema(unwrappedConfig)
      });
    } else if (isUntypedSchema(unwrappedConfig)) {
      return murmurhash({
        variant,
        input: convertUntypedSchemaToJsonSchema(unwrappedConfig)
      });
    }
  }

  throw new Error(
    `Failed to create an input hash for the provided schema definition input. The input must be a Zod schema, a Standard JSON Schema, a JSON Schema object, a Valibot BaseSchema, an Effect Schema, or a reflected Deepkit Type object.`
  );
}

/**
 * Converts a reflected Deepkit {@link Type} into a JSON Schema (draft-2020-12) representation.
 */
export function extractReflection(reflection: Type): JsonSchema | undefined {
  if (!isType(reflection)) {
    return undefined;
  }

  return reflectionToJsonSchema(reflection);
}

/**
 * Extracts a JSON Schema from Zod, Standard Schema, Valibot, Effect, untyped, or JSON Schema inputs.
 *
 * @param schema - The schema input to extract a JSON Schema from.
 * @returns The extracted JSON Schema, or `undefined` if the input is not a supported schema type.
 */
export function extractJsonSchema(schema: unknown): JsonSchema | undefined {
  if (isEffectSchema(schema)) {
    return convertEffectSchemaToJsonSchema(schema);
  }
  if (isEffectJsonSchemaDocument(schema)) {
    return convertEffectDocumentToJsonSchema(schema);
  }

  if (isSetObject(schema)) {
    if (isZod3Type(schema)) {
      return extractJsonSchemaZod(schema, {
        target: "draft-2020-12"
      }) as JsonSchema;
    }
    // Zod Mini schemas have no `~standard.jsonSchema`, and resemble untyped and JSON schemas.
    if (isZod4Type(schema)) {
      return convertZod4SchemaToJsonSchema(schema, {
        target: "draft-2020-12",
        io: "input",
        unrepresentable: "any"
      }) as JsonSchema;
    }
    if (isUntypedConfigStrict(schema)) {
      return convertUntypedConfigToJsonSchema(schema);
    }
    if (isUntypedSchemaStrict(schema)) {
      return convertUntypedSchemaToJsonSchema(schema);
    }
    if (isStandardJsonSchema(schema)) {
      return schema["~standard"].jsonSchema.input({
        target: "draft-2020-12"
      });
    }
    if (isValibotSchema(schema)) {
      return convertValibotSchemaToJsonSchema(schema);
    }
    if (isJsonSchema(schema)) {
      return schema;
    }
  }

  return undefined;
}

/**
 * Resolves the concrete source variant for a schema source input.
 *
 * @param input - The schema source input to inspect.
 * @returns The resolved schema source variant.
 * @throws Will throw an error when the input cannot be mapped to a supported source variant.
 */
export function extractResolvedVariant(
  input: SchemaSourceConfig
): SchemaSourceVariant {
  if (isEffectSchema(input)) {
    return "effect";
  }
  if (isEffectJsonSchemaDocument(input)) {
    return "json-schema";
  }

  if (isSetObject(input)) {
    if (isZod3Type(input)) {
      return "zod3";
    } else if (isZod4Type(input)) {
      return "standard-schema";
    } else if (isType(input)) {
      return "reflection";
    } else if (isUntypedConfigStrict(input) || isUntypedSchemaStrict(input)) {
      return "untyped";
    } else if (isStandardJsonSchema(input)) {
      return "standard-schema";
    } else if (isJsonSchema(input)) {
      return "json-schema";
    } else if (isValibotSchema(input)) {
      return "valibot";
    }
  }

  throw new Error(
    `Failed to determine the variant of the provided schema definition input. The input must be a Zod schema, a Standard JSON Schema, a JSON Schema object, a Valibot BaseSchema, an Effect Schema, a reflected Deepkit Type object, or an Untyped schema.`
  );
}

/**
 * Determines the top-level input variant for schema extraction.
 *
 * @param input - The schema input to classify.
 * @returns The resolved schema input variant.
 */
export function extractVariant(input: SchemaConfig): SchemaConfigVariant {
  const unwrappedConfig = unwrapSchemaConfig(input);

  if (isSchemaWithSource(unwrappedConfig) || isSchema(unwrappedConfig)) {
    return unwrappedConfig.variant;
  }

  if (isSetString(unwrappedConfig) || isFileReference(unwrappedConfig)) {
    return "file-reference";
  }

  return extractResolvedVariant(unwrappedConfig as SchemaSourceConfig);
}

/**
 * Extracts and normalizes a JSON Schema from a concrete schema source input.
 *
 * @param input - The schema source input to extract from.
 * @param variant - Optional source variant override. When omitted, the variant is inferred from the input.
 * @returns A promise that resolves to a bundled JSON Schema.
 * @throws Will throw an error if no valid JSON Schema can be extracted from the input.
 */
export async function extractSchema(
  input: SchemaSourceConfig,
  variant?: SchemaConfigVariant
): Promise<JsonSchema> {
  if (isSchemaWithSource(input)) {
    return input.schema;
  }

  const resolvedVariant = variant ?? extractResolvedVariant(input);

  let schema: JsonSchema | undefined;
  if (
    resolvedVariant === "zod3" ||
    resolvedVariant === "json-schema" ||
    resolvedVariant === "standard-schema" ||
    resolvedVariant === "untyped" ||
    resolvedVariant === "valibot" ||
    resolvedVariant === "effect"
  ) {
    schema = extractJsonSchema(input);
  } else if (resolvedVariant === "reflection") {
    schema = extractReflection(input as Type);
  }

  if (schema) {
    return bundleReferences(schema);
  }

  throw new Error(
    `Failed to extract a valid schema from the provided input. The input must be a Zod schema, a Standard JSON Schema, a JSON Schema object, a Valibot BaseSchema, an Effect Schema, an untyped schema, or a reflected Deepkit Type object.`
  );
}

/**
 * Builds source metadata for a schema input using a known source variant.
 *
 * @param variant - The schema source variant associated with the input.
 * @param input - The schema source input to wrap.
 * @returns The normalized schema source payload, including the source hash and variant.
 * @throws Will throw an error if the provided variant is unsupported.
 */
export function extractSource(
  variant: SchemaSourceVariant,
  input: SchemaSourceConfig
): SchemaSource {
  if (variant === "zod3") {
    return {
      hash: extractHash(variant, input),
      variant: "zod3",
      schema: input as z3.ZodTypeAny
    };
  } else if (variant === "untyped") {
    return {
      hash: extractHash(variant, input),
      variant: "untyped",
      schema: input as UntypedConfigObject | UntypedSchema
    };
  } else if (variant === "standard-schema") {
    return {
      hash: extractHash(variant, input),
      variant: "standard-schema",
      schema: input as StandardJSONSchemaV1
    };
  } else if (variant === "json-schema") {
    return {
      hash: extractHash(variant, input),
      variant: "json-schema",
      schema: input as JsonSchema
    };
  } else if (variant === "valibot") {
    return {
      hash: extractHash(variant, input),
      variant: "valibot",
      schema: input as ValibotSchema
    };
  } else if (variant === "effect") {
    return {
      hash: extractHash(variant, input),
      variant: "effect",
      schema: input as EffectSchema
    };
  } else if (variant === "reflection") {
    return {
      hash: extractHash(variant, input),
      variant: "reflection",
      schema: input as Type
    };
  }

  throw new Error(
    `Failed to extract source information from the provided input. The input must be a Zod schema, a Standard JSON Schema, a JSON Schema object, an untyped schema, or a reflected Deepkit Type object.`
  );
}

const deepkitCache = new Cache();

function rewriteTypeOnlyImports(source: string): string {
  return source
    .replaceAll(/\bimport\s+type\s+/g, "import ")
    .replaceAll(/\bexport\s+type\s+\*\s+from/g, "export * from")
    .replaceAll(/\bexport\s+type\s+\{/g, "export {");
}

function resolveReflectionConfig(options: BaseExtractOptions) {
  return {
    reflection: options.reflection ?? "default",
    exclude: options.exclude
  };
}

function getCompilerOptions(options: BaseExtractOptions): ts.CompilerOptions {
  const cwd = options.cwd || process.cwd();
  const tsconfigPath = options.tsconfig
    ? appendPath(options.tsconfig, cwd)
    : joinPaths(cwd, "tsconfig.json");

  try {
    const raw = ts.sys.readFile(tsconfigPath);
    if (raw) {
      const parsed = ts.parseConfigFileTextToJson(tsconfigPath, raw);
      if (parsed.config) {
        const result = ts.parseJsonConfigFileContent(
          parsed.config,
          ts.sys,
          findFilePath(tsconfigPath) || cwd,
          {},
          tsconfigPath
        );

        return {
          ...result.options,
          noEmit: true,
          experimentalDecorators: true,
          emitDecoratorMetadata: true
        };
      }
    }
  } catch {
    // Fall through to defaults when tsconfig is missing or invalid.
  }

  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strictNullChecks: true,
    experimentalDecorators: true,
    emitDecoratorMetadata: true,
    skipLibCheck: true,
    esModuleInterop: true,
    noEmit: true
  };
}

function transpileWithDeepkit(
  code: string,
  fileName: string,
  options: BaseExtractOptions
): ts.TranspileOutput {
  const reflectionConfig = resolveReflectionConfig(options);
  deepkitCache.tick();

  return ts.transpileModule(code, {
    compilerOptions: getCompilerOptions(options),
    fileName,
    transformers: {
      before: [
        context =>
          new ReflectionTransformer(context, deepkitCache).withReflection(
            reflectionConfig
          )
      ],
      after: [
        context =>
          new DeclarationTransformer(context, deepkitCache).withReflection(
            reflectionConfig
          )
      ]
    }
  });
}

async function readSourceFile(
  path: string,
  fs?: FileSystemInterface
): Promise<string | undefined> {
  try {
    if (fs?.promises?.readFile) {
      return await fs.promises.readFile(path, "utf8");
    }

    return await readFile(path, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Creates an [esbuild](https://esbuild.github.io) plugin that uses the Deepkit Type reflection to transpile TypeScript code into JSON Schema.
 *
 * @see https://deepkit.io/en/documentation/runtime-types/reflection
 * @see https://www.typescriptlang.org/docs/handbook/2/types-from-types.html
 * @see https://github.com/esbuild/esbuild
 * @see https://github.com/esbuild/esbuild/blob/main/docs/plugins.md
 *
 * @param options - The options for the plugin.
 * @returns The esbuild plugin.
 */
export function createDeepkitPlugin(
  options: BaseExtractOptions & { fs?: FileSystemInterface }
): Plugin {
  return {
    name: "power-plant:deepkit",
    setup(pluginBuild) {
      pluginBuild.onLoad({ filter: /\.(m|c)?tsx?$/ }, async args => {
        if (args.pluginData?.isReflected) {
          const contents = await readSourceFile(args.path, options.fs);
          if (!contents) {
            return null;
          }

          return {
            contents,
            loader: "ts",
            pluginData: { isReflected: true }
          };
        }

        const raw = await readSourceFile(args.path, options.fs);
        if (!raw) {
          return null;
        }

        const result = transpileWithDeepkit(
          rewriteTypeOnlyImports(raw),
          args.path,
          options
        );

        if (result.diagnostics?.length) {
          const errors = result.diagnostics.filter(
            diagnostic => diagnostic.category === DiagnosticCategory.Error
          );
          if (errors.length > 0) {
            const errorMessage = `Deepkit Type reflection transpilation errors: ${
              args.path
            } \n ${errors
              .map(
                diagnostic =>
                  `-${diagnostic.file ? `${diagnostic.file.fileName}:` : ""} ${
                    typeof diagnostic.messageText === "string"
                      ? diagnostic.messageText
                      : diagnostic.messageText.messageText
                  } (at ${diagnostic.start}:${diagnostic.length})`
              )
              .join("\n")}`;
            options.logger?.error?.(errorMessage);
            throw new Error(errorMessage);
          }
        }

        return {
          contents: result.outputText,
          loader: "ts",
          pluginData: { isReflected: true }
        };
      });
    }
  };
}

/**
 * Resolves a type definition to a JSON Schema. Bundles the TypeScript module
 * graph with esbuild using `@deepkit/type-compiler` reflection transformers,
 * then converts the reflected Deepkit {@link Type} via {@link reflectionToJsonSchema}.
 *
 * @param input - The type definition to compile. This can be either a string or a {@link FileReference} object.
 * @param options - Optional overrides for reflection and file resolution.
 * @returns A promise that resolves to the generated JSON Schema.
 * @see https://deepkit.io/en/documentation/runtime-types/reflection
 */
export async function extractTSType(
  input: FileReferenceInput,
  options: InferLoadOptions<typeof input> & BaseExtractOptions = {}
): Promise<JsonSchema> {
  const fileReference = extractFileReference(input);
  if (!fileReference) {
    throw new Error(
      `Failed to extract a file reference from the provided input. The input must be a string or an object with a "file" property that specifies the file path and optional export name.`
    );
  }

  const exportName = fileReference.export ?? "default";
  // Prefer project cwd / tsconfig dir over process.cwd(). Nx runs from the
  // workspace root, while package specs like `@scope/pkg/export` often only
  // resolve from the project `node_modules` (pnpm isolation).
  const cwd =
    options.cwd ||
    (options.tsconfig ? findFilePath(options.tsconfig) : undefined) ||
    process.cwd();
  const resolvePaths = [cwd].filter(Boolean);

  // Resolve with real disk first — storage/VFS adapters often cannot see
  // node_modules package exports. Fall back to options.fs for virtual files.
  let resolvedPath = await resolveSafe(fileReference.file, {
    paths: resolvePaths
  });
  resolvedPath ??= await resolveSafe(fileReference.file, {
    fs: options.fs,
    paths: resolvePaths
  });
  const filePath = resolvedPath || fileReference.file;

  const esbuildOverrides = omit(options as Record<string, unknown>, [
    "cwd",
    "fs",
    "logger",
    "storage",
    "tsconfig",
    "reflection",
    "exclude",
    // The schema module is the entry point and must be bundled with its imports,
    // so the module resolution options of the calling build do not apply.
    "packages",
    "external",
    "alias",
    "inject"
  ]);

  try {
    options.logger?.debug?.(
      `Generating JSON schema for bundled "${filePath}" using the type "${exportName}"`
    );

    const result = await build(
      defu(
        {
          platform: "node",
          format: "esm",
          logLevel: "silent",
          entryPoints: [filePath],
          write: false,
          sourcemap: false,
          splitting: false,
          keepNames: true
        },
        esbuildOverrides,
        {
          treeShaking: true,
          bundle: true,
          metafile: false,
          minify: true,
          legalComments: "none" as const,
          target: "es2022",
          absWorkingDir: cwd,
          plugins: [
            createDeepkitPlugin(
              options as BaseExtractOptions & { fs?: FileSystemInterface }
            )
          ]
        }
      )
    );

    if (result.errors.length > 0) {
      throw new Error(result.errors.map(error => error.text).join(", "));
    }

    const bundled = result.outputFiles?.filter(Boolean)[0]?.text;
    if (!isSetString(bundled)) {
      throw new Error(
        `No output files generated for "${filePath}". Please check the configuration and try again.`
      );
    }

    const evaluationFilePath = isAbsolute(filePath)
      ? filePath
      : resolve(cwd, filePath);
    const evaluated = (await createJiti(cwd).evalModule(bundled, {
      filename: evaluationFilePath,
      ext: findFileDotExtensionSafe(filePath) || ".ts"
    })) as Record<string, unknown>;

    let resolved = evaluated[exportName] ?? evaluated[`__Ω${exportName}`];
    if (resolved === undefined) {
      throw new Error(
        `The export "${exportName}" could not be resolved in the "${filePath}" module. ${
          Object.keys(evaluated).length === 0
            ? `After bundling, no exports were found in the module.`
            : `After bundling, the available exports were: ${Object.keys(
                evaluated
              ).join(", ")}.`
        }`
      );
    }

    try {
      const type = reflect(resolved);
      if (isType(type)) {
        resolved = type;
      }
    } catch {
      // If reflection fails, assume the resolved output is already usable.
    }

    if (isType(resolved)) {
      const schema = extractReflection(resolved);
      if (!schema) {
        throw new Error(
          `Failed to convert the reflected Deepkit type for "${exportName}" to JSON Schema.`
        );
      }

      return schema;
    }

    const schema = extractJsonSchema(resolved);
    if (!schema) {
      throw new Error(
        `The export "${exportName}" could not be converted to a JSON Schema.`
      );
    }

    return schema;
  } catch (error) {
    throw new Error(
      `Failed to generate a JSON schema for "${fileReference.file}"${
        resolvedPath && resolvedPath !== fileReference.file
          ? ` (resolved: ${resolvedPath})`
          : ""
      } using the type "${exportName}". Error: ${(error as Error).message}${
        (error as Error).stack ? `\n${(error as Error).stack}` : ""
      }`
    );
  }
}

/**
 * Extracts a JSON Schema from a given schema definition input, which can be a Zod schema, a Valibot schema, an Effect Schema, any Standard JSON Schema type, a plain JSON Schema object, an untyped schema, a Deepkit Type object, or a {@link FileReferenceInput} to an exported TypeScript type definition or any of the previous options. If the input is a {@link FileReferenceInput} (e.g. a file path with an export), the source code will be bundled with [esbuild](https://esbuild.github.io) using [\@deepkit/type-compiler](https://deepkit.io/en/documentation/runtime-types/getting-started) reflection to obtain the actual schema definition before extraction.
 *
 * @example
 * ```ts
 * Resolve a schema definition from a JSON schema file
 * const schema1 = await extract(context, "./schemas/my-json-schema.json");
 * // Resolve a schema definition from a TypeScript module export
 * const schema2 = await extract(context, "./schemas.ts#MySchema");
 * // Resolve a schema definition from a JSON Schema object
 * const schema3 = await extract(context, schemaObject);
 * // Resolve a schema definition from a Zod schema
 * const schema4 = await extract(context, zodSchema);
 * // Resolve a schema definition from a Valibot schema
 * const schema5 = await extract(context, valibotSchema);
 * // Resolve a schema definition from an Effect Schema
 * const schema6 = await extract(context, effectSchema);
 * // Resolve a schema definition from a reflected Deepkit Type object
 * const schema7 = await extract(context, reflectionType);
 * ```
 *
 * @see https://zod.dev/
 * @see https://valibot.dev/
 * @see https://effect.website/docs/v4/schema/introduction
 * @see https://standardschema.dev/json-schema#what-schema-libraries-support-this-spec
 * @see https://json-schema.org/
 * @see https://ajv.js.org/json-type-definition.html
 * @see https://deepkit.io/en/documentation/runtime-types/reflection
 * @see https://github.com/unjs/untyped
 * @see https://www.typescriptlang.org/docs/handbook/2/types-from-types.html
 *
 * @param input - The schema definition input to extract, which can be a Zod schema, a Valibot schema, an Effect Schema, any Standard JSON Schema type, a plain JSON Schema object, an untyped schema, or a {@link FileReferenceInput} to an exported TypeScript type definition or any of the previous options.
 * @param options - Optional overrides for the configuration used during extraction.
 * @returns A promise that resolves to the extracted and normalized schema as a JSON Schema object.
 * @throws Will throw an error if the input is not a valid schema definition or if the extraction process fails to produce a valid schema.
 */
export async function extractSchemaWithSource<TSpec = any>(
  input: SchemaConfig,
  options: InferExtractOptions<typeof input> = {}
): Promise<ExtractedSchemaEnvelope<TSpec>> {
  if (isSchemaWithSource(input)) {
    return input;
  }

  if (isSchema(input)) {
    return {
      ...input,
      source: {
        hash: extractHash("json-schema", input.schema),
        variant: "json-schema",
        schema: input.schema
      }
    } as ExtractedSchemaEnvelope<TSpec>;
  }

  const unwrapped = unwrapSchemaConfig(input);
  if (
    isObject(unwrapped) &&
    !Array.isArray(unwrapped) &&
    Object.keys(unwrapped).length === 0
  ) {
    const schema = {
      type: [...JSON_SCHEMA_TYPES]
    };
    const hash = extractHash("json-schema", schema);

    return {
      variant: "json-schema",
      hash,
      schema,
      source: {
        variant: "json-schema",
        hash,
        schema
      }
    } as ExtractedSchemaEnvelope<TSpec>;
  }

  let source: SchemaSource;
  const variant = extractVariant(unwrapped);
  const hash = extractHash(variant, unwrapped);

  if (variant === "file-reference") {
    const fileReference = extractFileReference(unwrapped as FileReferenceInput);
    if (!fileReference) {
      throw new Error(
        `Failed to extract a valid file reference from the provided input "${JSON.stringify(
          unwrapped
        )}". Please ensure that the input is correctly formatted as a file reference (e.g. "./schema.ts#MySchema") and that the file exists at the specified path.`
      );
    }

    const extension = findFileExtensionSafe(fileReference.file);
    if (extension && !VALID_OBJECT_SOURCE_EXTENSIONS.includes(extension)) {
      throw new Error(
        `The provided schema file input "${
          fileReference.file
        }" has an invalid file extension (.${
          extension
        }). Please ensure that the file has one of the following extensions: ${list(
          VALID_OBJECT_SOURCE_EXTENSIONS,
          { conjunction: "or" }
        )}.`
      );
    }

    let fs: FileSystemInterface | undefined;
    if (options.storage) {
      fs = mapStorageToFileSystem(options.storage);
    }

    const loadOptions = {
      ...omit(options, ["storage", "logger", "tsconfig"]),
      fs,
      cwd: options.cwd ?? undefined
    } as InferLoadOptions<FileReferenceInput>;

    let resolved = await loadSafe<SchemaConfig>(
      unwrapped as LoadReference,
      loadOptions
    );
    resolved ??= await extractTSType(unwrapped as FileReferenceInput, {
      ...options,
      fs
    });

    try {
      // Effect schemas can be classes, which must not be reflected as Deepkit types.
      if (!isEffectSchema(resolved)) {
        const type = reflect(resolved);
        if (isType(type)) {
          resolved = type as SchemaConfig;
        }
      }
    } catch {
      // If reflection fails, proceed with the resolved value as-is.
    }

    const resolvedConfig = unwrapSchemaConfig(resolved);
    if (isSchemaWithSource(resolvedConfig)) {
      source = resolvedConfig.source;
    } else if (isSchema(resolvedConfig)) {
      source = {
        hash: extractHash("json-schema", resolvedConfig.schema),
        variant: "json-schema",
        schema: resolvedConfig.schema
      };
    } else {
      source = extractSource(
        extractResolvedVariant(resolvedConfig as SchemaSourceConfig),
        resolvedConfig as SchemaSourceConfig
      );
    }
  } else if (
    [
      "json-schema",
      "standard-schema",
      "zod3",
      "untyped",
      "valibot",
      "effect",
      "reflection"
    ].includes(variant)
  ) {
    source = extractSource(variant, unwrapped as SchemaSourceConfig);
  } else {
    throw new Error(
      `Invalid schema definition input "${
        variant
      }". The variant must be one of "file-reference", "json-schema", "standard-schema", "zod3", "valibot", "effect", "untyped", or "reflection".`
    );
  }

  return {
    variant,
    source,
    schema: await extractSchema(source.schema, source.variant),
    hash
  } as ExtractedSchemaEnvelope<TSpec>;
}

/**
 * Extracts a JSON Schema from a given schema definition input, which can be a Zod schema, a Valibot schema, an Effect Schema, any Standard JSON Schema type, a plain JSON Schema object, an untyped schema, a Deepkit Type object, or a {@link FileReferenceInput} to an exported TypeScript type definition or any of the previous options. If the input is a {@link FileReferenceInput} (e.g. a file path with an export), the source code will be bundled with [esbuild](https://esbuild.github.io) using [\@deepkit/type-compiler](https://deepkit.io/en/documentation/runtime-types/getting-started) reflection to obtain the actual schema definition before extraction.
 *
 * @example
 * ```ts
 * Resolve a schema definition from a JSON schema file
 * const schema1 = await extract(context, "./schemas/my-json-schema.json");
 * // Resolve a schema definition from a TypeScript module export
 * const schema2 = await extract(context, "./schemas.ts#MySchema");
 * // Resolve a schema definition from a JSON Schema object
 * const schema3 = await extract(context, schemaObject);
 * // Resolve a schema definition from a Zod schema
 * const schema4 = await extract(context, zodSchema);
 * // Resolve a schema definition from a Valibot schema
 * const schema5 = await extract(context, valibotSchema);
 * // Resolve a schema definition from an Effect Schema
 * const schema6 = await extract(context, effectSchema);
 * // Resolve a schema definition from a reflected Deepkit Type object
 * const schema7 = await extract(context, reflectionType);
 * ```
 *
 * @see https://zod.dev/
 * @see https://valibot.dev/
 * @see https://effect.website/docs/v4/schema/introduction
 * @see https://standardschema.dev/json-schema#what-schema-libraries-support-this-spec
 * @see https://json-schema.org/
 * @see https://ajv.js.org/json-type-definition.html
 * @see https://deepkit.io/en/documentation/runtime-types/reflection
 * @see https://github.com/unjs/untyped
 * @see https://www.typescriptlang.org/docs/handbook/2/types-from-types.html
 *
 * @param input - The schema definition input to extract, which can be a Zod schema, a Valibot schema, an Effect Schema, any Standard JSON Schema type, a plain JSON Schema object, an untyped schema, or a {@link FileReferenceInput} to an exported TypeScript type definition or any of the previous options.
 * @param options - Optional overrides for the configuration used during extraction.
 * @returns A promise that resolves to the extracted and normalized schema as a JSON Schema object.
 * @throws Will throw an error if the input is not a valid schema definition or if the extraction process fails to produce a valid schema.
 */
export async function extract<TSpec = any>(
  input: SchemaConfig<TSpec>,
  options: InferExtractOptions<typeof input> = {}
): Promise<SchemaEnvelopeOf<TSpec>> {
  const unwrappedConfig = unwrapSchemaConfig<TSpec>(
    input
  ) as SchemaEnvelopeOf<TSpec>;

  if (
    isSchemaWithSource(unwrappedConfig) ||
    isSchemaOf<TSpec>(unwrappedConfig)
  ) {
    return unwrappedConfig;
  }

  const result = await extractSchemaWithSource<TSpec>(input, options);

  if (!result?.schema) {
    throw new Error(
      `Failed to extract a valid schema from the provided input. The input must be a Zod schema, a Valibot schema, an Effect Schema, any Standard JSON Schema type, a plain JSON Schema object, an untyped schema, or a reflected Deepkit Type object.`
    );
  }

  return result;
}
