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

import { protoCamelCase } from "@bufbuild/protobuf/reflect";
import type { JsonSchema } from "@power-plant/schema";
import type { ExistingFile } from "./existing";
import type { Range } from "./numbers";
import { assignNumbers, collectReserved } from "./numbers";

const NUMBER_KEYWORD = "x-protobuf-number";
const MAX_FIELD_NUMBER = 536_870_911;
const MAX_ENUM_NUMBER = 2_147_483_647;

/** Reserved for the Protocol Buffers implementation. */
const FORBIDDEN_FIELD_NUMBERS: Range[] = [{ start: 19_000, end: 20_000 }];

const INTEGER_FORMATS: Record<string, string> = {
  int8: "int32",
  int16: "int32",
  int32: "int32",
  int64: "int64",
  uint8: "uint32",
  uint16: "uint32",
  uint32: "uint32",
  uint64: "uint64",
  sint32: "sint32",
  sint64: "sint64",
  fixed32: "fixed32",
  fixed64: "fixed64",
  sfixed32: "sfixed32",
  sfixed64: "sfixed64"
};

const NUMBER_FORMATS: Record<string, string> = {
  ...INTEGER_FORMATS,
  float: "float",
  float32: "float",
  double: "double",
  float64: "double"
};

const MAP_KEY_TYPES = new Set([
  "string",
  "bool",
  ...Object.values(INTEGER_FORMATS)
]);

type Node = Record<string, any>;

interface Resolved {
  schema: Node;
  nullable: boolean;

  /**
   * The definition the schema comes from, when it is a reference.
   */
  ref?: string;
  explicit?: number;
  description?: string;
  deprecated?: boolean;
  path: string;
}

/**
 * A type as it is written in the file, and in the form used to compare it with the existing file.
 */
interface FieldType {
  text: string;
  key: string;
  presence: boolean;
}

interface Field {
  name: string;
  label: string;
  type: FieldType;
  explicit?: number;
  jsonName?: string;
  description?: string;
  deprecated?: boolean;
  oneof?: string;
  path: string;
}

export interface SchemaToProtoOptions {
  package?: string;
  message?: string;
  existing?: ExistingFile;
}

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNull = (node: Node) => node.type === "null" || node.const === null;

const isMapSchema = (node: Node) =>
  node.type === "array" &&
  node.items?.type === "array" &&
  node.items.prefixItems?.length === 2;

function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/\W+/g, "_")
    .toLowerCase();
}

function toPascalCase(name: string): string {
  return toSnakeCase(name)
    .split("_")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

function toComment(description: string | undefined, indent: string): string[] {
  return (description?.trim() ? description.trim().split(/\r?\n/) : []).map(
    line => `${indent}// ${line}`.trimEnd()
  );
}

function toReserved(
  { ranges, names }: { ranges: Range[]; names: string[] },
  max: number,
  indent: string
): string[] {
  const numbers = ranges.map(({ start, end }) =>
    end > max
      ? `${start} to max`
      : end - start === 1
        ? String(start)
        : `${start} to ${end - 1}`
  );

  return [
    ...(numbers.length > 0 ? [`${indent}reserved ${numbers.join(", ")};`] : []),
    ...(names.length > 0
      ? [`${indent}reserved ${names.map(name => `"${name}"`).join(", ")};`]
      : [])
  ];
}

/**
 * Converts a JSON Schema to the source of a `.proto` file.
 *
 * @param root - The schema of the root message.
 * @param options - The names to use, and the existing file to keep the numbers of.
 * @returns The source of the file.
 */
export function schemaToProto(
  root: JsonSchema,
  options: SchemaToProtoOptions = {}
): string {
  const { existing } = options;
  const packagePrefix = options.package ? `.${options.package}.` : ".";

  const fail = (path: string, message: string): never => {
    throw new Error(`Can not convert the schema at "${path}": ${message}`);
  };

  const assertIdentifier = (name: string, path: string) => {
    if (!/^[A-Z_]\w*$/i.test(name)) {
      fail(path, `"${name}" is not a valid Protocol Buffers name.`);
    }
  };

  const lookup = (ref: string, path: string): Node => {
    let node: unknown = root;
    if (ref !== "#") {
      if (!ref.startsWith("#/")) {
        fail(path, `the reference "${ref}" does not point into the schema.`);
      }

      for (const segment of ref.slice(2).split("/")) {
        node = (node as Node | undefined)?.[
          decodeURIComponent(segment)
            .replaceAll("~1", "/")
            .replaceAll("~0", "~")
        ];
      }
    }

    return isNode(node)
      ? node
      : fail(path, `the reference "${ref}" does not exist.`);
  };

  /**
   * Follows references and removes `null` from a schema.
   */
  const resolve = (input: unknown, path: string): Resolved => {
    const result: Resolved = { schema: {}, nullable: false, path };
    const seen = new Set<string>();
    let node = input;
    for (;;) {
      if (!isNode(node)) {
        return fail(path, "a value of any type is not supported.");
      }

      // These describe the field, unlike the ones of a definition that is shared between fields.
      if (!result.ref) {
        result.explicit ??= node[NUMBER_KEYWORD];
        result.description ??= node.description;
        result.deprecated ??= Boolean(node.deprecated) || undefined;
      }

      if (typeof node.$ref === "string") {
        if (seen.has(node.$ref)) {
          return fail(path, `the reference "${node.$ref}" is circular.`);
        }

        seen.add(node.$ref);
        result.ref = node.$ref;
        node = lookup(node.$ref, path);
        continue;
      }

      if (node.allOf) {
        if (node.allOf.length !== 1 || node.properties) {
          return fail(path, "intersections (`allOf`) are not supported.");
        }

        node = node.allOf[0];
        continue;
      }

      const variants: Node[] | undefined = node.anyOf ?? node.oneOf;
      if (variants) {
        const remaining = variants.filter(variant => !isNull(variant));
        result.nullable ||= remaining.length < variants.length;
        if (remaining.length === 1) {
          node = remaining[0];
          continue;
        }

        const values = remaining.flatMap(
          variant => variant.enum ?? [variant.const]
        );
        result.schema =
          values.length > 0 && values.every(value => typeof value === "string")
            ? { type: "string", enum: values }
            : { anyOf: remaining };

        return result;
      }

      result.schema = { ...node };
      if (Array.isArray(node.type)) {
        const types = (node.type as string[]).filter(type => type !== "null");
        result.nullable ||= types.length < node.type.length;
        result.schema.type = types.length === 1 ? types[0] : types;
      }

      if (Array.isArray(node.enum)) {
        result.schema.enum = node.enum.filter(
          (value: unknown) => value !== null
        );
        result.nullable ||= result.schema.enum.length < node.enum.length;
      }

      return result;
    }
  };

  const isEnum = ({ schema }: Resolved) =>
    Array.isArray(schema.enum) &&
    schema.enum.length > 0 &&
    schema.enum.every(value => typeof value === "string");

  const isObject = ({ schema }: Resolved) =>
    schema.type === "object" || (!schema.type && isNode(schema.properties));

  /**
   * Finds the value schema of a record, which is an object without known properties.
   */
  const getRecordValue = (resolved: Resolved): unknown => {
    const { schema, path } = resolved;
    if (!isObject(resolved)) {
      return undefined;
    }

    if (schema.patternProperties) {
      return fail(path, "pattern properties are not supported.");
    }

    const value = schema.additionalProperties;
    const isRecord = Object.keys(schema.properties ?? {}).length === 0;
    if (isRecord) {
      return value === false ? undefined : value;
    }

    // Unknown properties of any type are allowed by default, and are ignored in the same way.
    if (isNode(value) && Object.keys(value).length > 0) {
      return fail(
        path,
        "an object can not have both properties and a type for additional properties."
      );
    }

    return undefined;
  };

  const getScalar = ({ schema, path }: Resolved): string => {
    const literals: unknown[] =
      schema.enum ?? (schema.const === undefined ? [] : [schema.const]);
    const types = new Set<string>(
      schema.type
        ? [schema.type].flat()
        : literals.map(value =>
            Number.isInteger(value) ? "integer" : typeof value
          )
    );
    if (types.size === 0) {
      return fail(path, "a value of any type is not supported.");
    }

    if (types.size > 1) {
      return fail(
        path,
        `a union of different types (${[...types].join(", ")}) is not supported.`
      );
    }

    const [type] = types;
    const { format, minimum, maximum } = schema;
    switch (type) {
      case "string":
        return schema.contentEncoding === "base64" ||
          ["byte", "binary", "base64"].includes(format)
          ? "bytes"
          : "string";
      case "boolean":
        return "bool";
      case "integer":
        return (
          INTEGER_FORMATS[format] ??
          (minimum === -2_147_483_648 && maximum === 2_147_483_647
            ? "int32"
            : minimum === 0 && maximum === 4_294_967_295
              ? "uint32"
              : "int64")
        );
      case "number":
        return NUMBER_FORMATS[format] ?? "double";
      case undefined:
      default:
        return fail(path, `the type "${type}" is not supported here.`);
    }
  };

  // Definitions become top-level types when a field refers to them.
  const definitions = new Map<string, string>();
  const definitionNames = new Set<string>();
  const pending: (() => string[])[] = [];

  const define = (ref: string, name: string, resolved: Resolved) => {
    assertIdentifier(name, resolved.path);
    if (definitionNames.has(name)) {
      fail(resolved.path, `more than one definition is named "${name}".`);
    }

    definitions.set(ref, name);
    definitionNames.add(name);
    pending.push(() => printType(name, "", resolved, "", ref));
  };

  /**
   * Prints a message or enum, along with the types nested in it.
   */
  function printType(
    name: string,
    parent: string,
    resolved: Resolved,
    indent: string,
    location: string
  ): string[] {
    return isEnum(resolved)
      ? printEnum(name, parent, resolved, indent, location)
      : printMessage(name, parent, resolved, indent, location);
  }

  function printEnum(
    name: string,
    parent: string,
    { schema }: Resolved,
    indent: string,
    location: string
  ): string[] {
    const previous = existing?.enums.get(`${parent}${name}`);
    const prefix = `${toSnakeCase(name).toUpperCase()}_`;
    const names = [...new Set<string>(schema.enum)].map(
      value => `${prefix}${toSnakeCase(value).toUpperCase()}`
    );
    if (new Set(names).size < names.length) {
      fail(location, "more than one enum value has the same name.");
    }

    names.forEach(value => assertIdentifier(value, location));

    // The first value has to be zero, and is what a reader sees when the field is not set.
    const unspecified = `${prefix}UNSPECIFIED`;
    const hasZero = names.some(value => previous?.numbers.get(value) === 0);
    if (!hasZero && !names.includes(unspecified)) {
      names.unshift(unspecified);
    }

    const numbers = assignNumbers({
      entries: names.map(value => ({
        name: value,
        explicit: !hasZero && value === unspecified ? 0 : undefined
      })),
      previous,
      min: 0,
      end: MAX_ENUM_NUMBER + 1,
      fail: message => fail(location, message)
    });

    return [
      ...toComment(schema.description, indent),
      `${indent}enum ${name} {`,
      ...toReserved(
        collectReserved(numbers, previous),
        MAX_ENUM_NUMBER,
        `${indent}  `
      ),
      ...[...numbers]
        .sort(([, a], [, b]) =>
          a === 0 || b === 0 ? Math.abs(a) - Math.abs(b) : a - b
        )
        .map(([value, number]) => `${indent}  ${value} = ${number};`),
      `${indent}}`
    ];
  }

  function printMessage(
    name: string,
    parent: string,
    { schema }: Resolved,
    indent: string,
    location: string
  ): string[] {
    const fullName = `${parent}${name}`;
    const inner = `${indent}  `;
    const nested: string[][] = [];
    const nestedNames = new Set<string>();
    const fields: Field[] = [];
    const symbols = new Set<string>();

    const addSymbol = (symbol: string, path: string) => {
      assertIdentifier(symbol, path);
      if (symbols.has(symbol)) {
        fail(path, `more than one field is named "${symbol}".`);
      }

      symbols.add(symbol);
    };

    const addNestedName = (nestedName: string, path: string) => {
      assertIdentifier(nestedName, path);
      if (nestedNames.has(nestedName)) {
        fail(path, `more than one nested type is named "${nestedName}".`);
      }

      nestedNames.add(nestedName);
    };

    /**
     * Converts the type of a single value, and defines the message or enum it needs.
     */
    const convert = (resolved: Resolved, typeName: string): FieldType => {
      const { path, ref } = resolved;
      if (resolved.schema.anyOf) {
        return fail(
          path,
          "a union is only supported as the type of a property, and all of its variants have to be objects."
        );
      }

      if (resolved.schema.type === "array") {
        return fail(
          path,
          "an array can not be nested in another array or a record."
        );
      }

      if (getRecordValue(resolved) !== undefined) {
        return fail(
          path,
          "a record can not be nested in an array, a union, or another record."
        );
      }

      const isMessage = isObject(resolved);
      if (!isMessage && !isEnum(resolved)) {
        const scalar = getScalar(resolved);

        return { text: scalar, key: scalar, presence: false };
      }

      const kind = isMessage ? "message" : "enum";
      if (ref) {
        if (!definitions.has(ref)) {
          define(ref, toPascalCase(ref.split("/").at(-1)!), resolved);
        }

        const definition = definitions.get(ref)!;

        return {
          text: `${packagePrefix}${definition}`,
          key: `${kind} ${definition}`,
          presence: isMessage
        };
      }

      addNestedName(typeName, path);
      // The description is printed on the field.
      const { description: _, ...typeSchema } = resolved.schema;
      nested.push(
        printType(
          typeName,
          `${fullName}.`,
          { ...resolved, schema: typeSchema },
          inner,
          path
        )
      );

      return {
        text: typeName,
        key: `${kind} ${fullName}.${typeName}`,
        presence: isMessage
      };
    };

    const convertItem = (
      input: unknown,
      typeName: string,
      path: string
    ): FieldType => {
      const item = resolve(input, path);
      if (item.nullable) {
        fail(path, "a value in an array or a record can not be null.");
      }

      return convert(item, typeName);
    };

    const addUnion = (property: string, resolved: Resolved) => {
      const { path, schema: union, explicit } = resolved;
      if (explicit !== undefined) {
        fail(
          path,
          `a union does not have a number. Set \`${NUMBER_KEYWORD}\` on its variants instead.`
        );
      }

      const oneof = toSnakeCase(property);
      addSymbol(oneof, path);
      const variants = (union.anyOf as unknown[]).map((variant, index) =>
        resolve(variant, `${path}/anyOf/${index}`)
      );
      for (const variant of variants) {
        if (!isObject(variant)) {
          fail(path, "a union of different types is not supported.");
        }

        const discriminator = Object.values<unknown>(
          variant.schema.properties ?? {}
        ).find(value => isNode(value) && typeof value.const === "string") as
          Node | undefined;
        const variantName: string | undefined =
          variant.ref?.split("/").at(-1) ??
          variant.schema.title ??
          discriminator?.const;
        if (!variantName) {
          return fail(
            variant.path,
            "the variant needs a name. Set a `title`, or a property with a constant string."
          );
        }

        const name = `${oneof}_${toSnakeCase(variantName)}`;
        addSymbol(name, variant.path);
        fields.push({
          name,
          label: "",
          type: convert(variant, toPascalCase(name)),
          explicit: variant.explicit,
          description: variant.description,
          deprecated: variant.deprecated,
          oneof,
          path: variant.path
        });
      }
    };

    const required = new Set<string>(schema.required);
    for (const [property, input] of Object.entries(schema.properties ?? {})) {
      const path = `${location}/properties/${property.replaceAll("~", "~0").replaceAll("/", "~1")}`;
      const resolved = resolve(input, path);
      if (resolved.schema.anyOf) {
        addUnion(property, resolved);
        continue;
      }

      const fieldName = toSnakeCase(property);
      const typeName = toPascalCase(property);
      addSymbol(fieldName, path);
      let label = "";
      let type: FieldType;
      const recordValue = getRecordValue(resolved);
      const isMap = isMapSchema(resolved.schema);
      if (isMap || recordValue !== undefined) {
        let key = "string";
        if (isMap) {
          const keySchema = resolve(
            resolved.schema.items.prefixItems[0],
            `${path}/items/prefixItems/0`
          );
          key =
            keySchema.nullable || keySchema.schema.anyOf || isObject(keySchema)
              ? "message"
              : getScalar(keySchema);
          if (!MAP_KEY_TYPES.has(key)) {
            fail(
              path,
              "the key of a map has to be a string, integer, or boolean."
            );
          }
        }

        const value = convertItem(
          isMap ? resolved.schema.items.prefixItems[1] : recordValue,
          typeName,
          isMap ? `${path}/items/prefixItems/1` : `${path}/additionalProperties`
        );
        // The compiler defines a message with this name for the entries.
        addNestedName(`${protoCamelCase(`_${fieldName}`)}Entry`, path);
        type = {
          text: `map<${key}, ${value.text}>`,
          key: `map<${key}, ${value.key}>`,
          presence: true
        };
      } else if (resolved.schema.type === "array") {
        if (resolved.schema.prefixItems) {
          fail(path, "tuples are not supported.");
        }

        const item = convertItem(
          resolved.schema.items,
          typeName,
          `${path}/items`
        );
        label = "repeated ";
        type = { text: item.text, key: `repeated ${item.key}`, presence: true };
      } else {
        type = convert(resolved, typeName);
        if (!type.presence && (resolved.nullable || !required.has(property))) {
          label = "optional ";
        }
      }

      if (
        resolved.nullable &&
        (label === "repeated " || type.text.startsWith("map<"))
      ) {
        fail(
          path,
          "an array or a record can not be null. Make it optional instead."
        );
      }

      fields.push({
        name: fieldName,
        label,
        type,
        explicit: resolved.explicit,
        jsonName: protoCamelCase(fieldName) === property ? undefined : property,
        description: resolved.description,
        deprecated: resolved.deprecated,
        path
      });
    }

    const previous = existing?.messages.get(fullName);
    const numbers = assignNumbers({
      entries: fields,
      previous,
      min: 1,
      end: MAX_FIELD_NUMBER + 1,
      forbidden: FORBIDDEN_FIELD_NUMBERS,
      fail: message => fail(location, message)
    });

    for (const field of fields) {
      const number = numbers.get(field.name)!;
      const previousType = previous?.types.get(number);
      if (previousType !== undefined && previousType !== field.type.key) {
        fail(
          field.path,
          `field ${number} of "${fullName}" is "${previousType}" in the existing file, and can not change to "${field.type.key}". Rename the property to give it a new number.`
        );
      }
    }

    fields.sort((a, b) => numbers.get(a.name)! - numbers.get(b.name)!);
    const printField = (field: Field, fieldIndent: string): string[] => {
      const fieldOptions = [
        ...(field.jsonName === undefined
          ? []
          : [`json_name = ${JSON.stringify(field.jsonName)}`]),
        ...(field.deprecated ? ["deprecated = true"] : [])
      ];

      return [
        ...toComment(field.description, fieldIndent),
        `${fieldIndent}${field.label}${field.type.text} ${field.name} = ${numbers.get(field.name)}${
          fieldOptions.length > 0 ? ` [${fieldOptions.join(", ")}]` : ""
        };`
      ];
    };

    const printedOneofs = new Set<string>();
    const body = fields.flatMap(field => {
      if (!field.oneof) {
        return printField(field, inner);
      }

      if (printedOneofs.has(field.oneof)) {
        return [];
      }

      printedOneofs.add(field.oneof);

      return [
        `${inner}oneof ${field.oneof} {`,
        ...fields
          .filter(member => member.oneof === field.oneof)
          .flatMap(member => printField(member, `${inner}  `)),
        `${inner}}`
      ];
    });

    const reserved = toReserved(
      collectReserved(numbers, previous),
      MAX_FIELD_NUMBER,
      inner
    );
    const sections = [...nested, reserved, body].filter(
      section => section.length > 0
    );

    return [
      ...toComment(schema.description, indent),
      `${indent}message ${name} {`,
      ...sections.flatMap((section, index) =>
        index === 0 ? section : ["", ...section]
      ),
      `${indent}}`
    ];
  }

  const resolvedRoot = resolve(root, "#");
  if (
    !isObject(resolvedRoot) ||
    resolvedRoot.nullable ||
    getRecordValue(resolvedRoot) !== undefined
  ) {
    fail("#", "the root has to be an object with properties.");
  }

  const rootName =
    options.message ??
    toPascalCase(
      resolvedRoot.schema.title ?? resolvedRoot.ref?.split("/").at(-1) ?? ""
    );
  if (!rootName) {
    fail("#", "set the `message` option, or a `title` on the schema.");
  }

  if (existing && !existing.messages.has(rootName)) {
    throw new Error(
      `The existing file does not define the message "${rootName}", so its field numbers can not be kept. Rename the message in the file, or set another \`outputFile\`.`
    );
  }

  define(resolvedRoot.ref ?? "#", rootName, resolvedRoot);

  const blocks: string[] = [];
  for (let print = pending.shift(); print; print = pending.shift()) {
    blocks.push(print().join("\n"));
  }

  return `${[
    'syntax = "proto3";',
    ...(options.package ? [`package ${options.package};`] : []),
    ...blocks
  ].join("\n\n")}\n`;
}
