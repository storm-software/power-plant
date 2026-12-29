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

import type { JsonSchema } from "@power-plant/schema";
import { extractJsonSchema } from "@power-plant/schema";
import { isSetObject } from "@stryke/type-checks/is-set-object";
import type { GraphQL, GraphQLGroup } from "effect/graphql";
import type {
  FieldNode,
  FragmentDefinitionNode,
  SelectionSetNode,
  TypeNode,
  ValueNode
} from "graphql";
import { buildSchema, Kind, parse, validate } from "graphql";

const OPERATION_TYPE_ID = "~effect/graphql/GraphQL";
const GROUP_TYPE_ID = "~effect/graphql/GraphQLGroup";

/** Used when an operation does not reveal the type of a value. */
const UNKNOWN_SCALAR = "JSON";
const BUILT_IN_SCALARS = ["ID", "String", "Int", "Float", "Boolean"];
const ROOT_TYPES = {
  query: "Query",
  mutation: "Mutation",
  subscription: "Subscription"
} as const;

/** One or more GraphQL operations defined with `effect/graphql`. */
export type EffectOperations =
  | GraphQL.Any
  | GraphQLGroup.Any
  | ReadonlyArray<GraphQL.Any | GraphQLGroup.Any>;

type JsonNode = Record<string, any>;

interface TypeRef {
  name?: string;
  of?: TypeRef;
  /** Left undefined when an operation does not reveal the nullability. */
  nullable?: boolean;
}

interface Field {
  type: TypeRef;
  args: Map<string, TypeRef>;
}

interface Definition {
  kind: "type" | "input" | "enum" | "scalar";
  fields: Map<string, Field>;
  values: Set<string>;
  /** The types selected through fragments, which make this type abstract. */
  members: Set<string>;
}

/**
 * Returns the operations in an Effect GraphQL operation, group, or list of either.
 *
 * @param value - The value to inspect.
 * @returns The operations, or `undefined` if the value is not made of Effect GraphQL operations.
 */
export function toEffectOperations(value: unknown): GraphQL.Any[] | undefined {
  if (Array.isArray(value)) {
    const operations = value.map(item => toEffectOperations(item));

    return operations.length > 0 && operations.every(item => item !== undefined)
      ? operations.flat()
      : undefined;
  }

  if (isSetObject(value)) {
    if (OPERATION_TYPE_ID in value) {
      return [value as unknown as GraphQL.Any];
    }
    if (GROUP_TYPE_ID in value) {
      return [...(value as unknown as GraphQLGroup.Any).operations];
    }
  }

  return undefined;
}

const isName = (value: unknown): value is string =>
  typeof value === "string" &&
  /^(?!__)[A-Z_]\w*$/i.test(value) &&
  !["true", "false", "null"].includes(value);

const pascal = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

const isNull = (node: JsonNode) => node.type === "null";

const print = (type: TypeRef): string =>
  `${type.of ? `[${print(type.of)}]` : type.name}${type.nullable === false ? "!" : ""}`;

function fromTypeNode(node: TypeNode): TypeRef {
  if (node.kind === Kind.NON_NULL_TYPE) {
    return { ...fromTypeNode(node.type), nullable: false };
  }

  return node.kind === Kind.LIST_TYPE
    ? { of: fromTypeNode(node.type), nullable: true }
    : { name: node.name.value, nullable: true };
}

/**
 * Collects the types that a set of operations use.
 *
 * @param operations - The operations to read.
 * @param hints - Type names found in the documents, by field. Names found late in one pass are used from the start of the next.
 * @param strict - Whether to throw when operations contradict each other. Only the last pass can, because a name that is still missing looks like a contradiction.
 */
function collect(
  operations: GraphQL.Any[],
  hints: Map<string, Set<string>>,
  strict: boolean
) {
  const definitions = new Map<string, Definition>();
  const roots = new Map<GraphQL.Kind, string>();

  // The names of JSON Schema nodes that were reached through a `$ref`.
  const nodeNames = new WeakMap<JsonNode, string>();
  const visitedInputs = new WeakSet<JsonNode>();

  const define = (name: string, kind: Definition["kind"]): Definition => {
    const existing = definitions.get(name);
    if (strict && existing && existing.kind !== kind) {
      throw new Error(
        `The GraphQL type "${name}" is used as both ${existing.kind} and ${kind}.`
      );
    }

    const definition = existing ?? {
      kind,
      fields: new Map(),
      values: new Set(),
      members: new Set()
    };
    definitions.set(name, definition);

    return definition;
  };

  const unknown = (): TypeRef => {
    define(UNKNOWN_SCALAR, "scalar");

    return { name: UNKNOWN_SCALAR };
  };

  const addHint = (key: string, name: string) => {
    hints.set(key, (hints.get(key) ?? new Set()).add(name));
  };

  const nameFor = (key: string, fallback: string): string => {
    const names = [...(hints.get(key) ?? [])];

    return names.length === 1 ? names[0]! : fallback;
  };

  const mergeNames = (a: string, b: string, path: string): string => {
    if (a === b || b === UNKNOWN_SCALAR) {
      return a;
    }
    if (a === UNKNOWN_SCALAR) {
      return b;
    }

    const names = [a, b];
    if (names.includes("Int") && names.includes("Float")) {
      return "Float";
    }
    if (
      names.includes("ID") &&
      (names.includes("String") || names.includes("Int"))
    ) {
      return "ID";
    }

    // A literal such as `"2026-01-01"` can be passed to a custom scalar.
    const scalarName = names.find(
      name => definitions.get(name)?.kind === "scalar"
    );
    if (scalarName && names.some(name => BUILT_IN_SCALARS.includes(name))) {
      return scalarName;
    }

    const enumName = names.find(name => definitions.get(name)?.kind === "enum");
    if (enumName && names.includes("String")) {
      return enumName;
    }
    if (!strict) {
      return a;
    }

    throw new Error(
      `The operations disagree on the type of "${path}": found both "${a}" and "${b}".`
    );
  };

  const mergeTypes = (a: TypeRef, b: TypeRef, path: string): TypeRef => {
    const nullable =
      a.nullable === undefined || b.nullable === undefined
        ? (a.nullable ?? b.nullable)
        : a.nullable || b.nullable;

    if (a.of && b.of) {
      return { of: mergeTypes(a.of, b.of, path), nullable };
    }
    if (a.name && b.name) {
      return { name: mergeNames(a.name, b.name, path), nullable };
    }
    if (a.name === UNKNOWN_SCALAR || b.name === UNKNOWN_SCALAR) {
      return { ...(a.of ? a : b), nullable };
    }
    if (!strict) {
      return a;
    }

    throw new Error(`The operations disagree on whether "${path}" is a list.`);
  };

  /** Merges arguments or input fields. Any that are sometimes left out must be nullable. */
  const mergeInputs = (
    target: Map<string, TypeRef>,
    source: Map<string, TypeRef>,
    path: string
  ) => {
    for (const name of new Set([...target.keys(), ...source.keys()])) {
      const a = target.get(name);
      const b = source.get(name);
      target.set(
        name,
        a && b
          ? mergeTypes(a, b, `${path}.${name}`)
          : { ...(a ?? b), nullable: true }
      );
    }
  };

  const addInputFields = (name: string, fields: Map<string, TypeRef>) => {
    const definition = define(name, "input");
    if (definition.fields.size === 0) {
      for (const [key, type] of fields) {
        definition.fields.set(key, { type, args: new Map() });
      }

      return;
    }

    const merged = new Map(
      [...definition.fields].map(([key, field]) => [key, field.type])
    );
    mergeInputs(merged, fields, name);
    for (const [key, type] of merged) {
      definition.fields.set(key, { type, args: new Map() });
    }
  };

  for (const operation of operations) {
    const document = parse(operation.document);
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of document.definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION) {
        fragments.set(definition.name.value, definition);
      }
    }

    const node = document.definitions.find(
      definition =>
        definition.kind === Kind.OPERATION_DEFINITION &&
        (!definition.name || definition.name.value === operation.name)
    );
    if (node?.kind !== Kind.OPERATION_DEFINITION) {
      throw new Error(
        `The document of the "${operation.name}" operation does not define an operation with that name.`
      );
    }

    /** Follows references and flattens unions into a list of alternatives. */
    const expand = (schema: unknown, root: JsonNode): JsonNode[] => {
      if (!isSetObject(schema)) {
        return [];
      }

      const current = schema as JsonNode;
      if (typeof current.$ref === "string") {
        const key = decodeURIComponent(current.$ref.replace(/^#\/\$defs\//, ""))
          .replaceAll("~1", "/")
          .replaceAll("~0", "~");
        const target = root.$defs?.[key];
        if (isSetObject(target) && !nodeNames.has(target)) {
          nodeNames.set(target, key.replace(/Encoded$/, ""));
        }

        return expand(target, root);
      }

      const alternatives = current.anyOf ?? current.oneOf;

      return Array.isArray(alternatives)
        ? alternatives.flatMap(item => expand(item, root))
        : [current];
    };

    const toRoot = (schema: unknown): JsonNode =>
      (extractJsonSchema(schema) as JsonSchema as JsonNode) ?? {};

    const properties = (nodes: JsonNode[], key: string, root: JsonNode) =>
      nodes.flatMap(item => expand(item.properties?.[key], root));

    const items = (nodes: JsonNode[], root: JsonNode) =>
      nodes.flatMap(item =>
        item.type === "array" ? expand(item.items, root) : [item]
      );

    const typenames = (item: JsonNode): string[] =>
      item.properties?.__typename?.enum ?? [];

    const scalar = (nodes: JsonNode[], enumName: string): TypeRef => {
      // `Schema.Number` encodes non-finite numbers as strings.
      const values = nodes.some(item => item.type === "number")
        ? nodes.filter(item => !item.enum?.includes("NaN"))
        : nodes;

      if (values.length > 0 && values.every(item => item.enum?.every(isName))) {
        const definition = define(enumName, "enum");
        for (const value of values.flatMap(item => item.enum as string[])) {
          definition.values.add(value);
        }

        return { name: enumName };
      }

      const types = new Set(values.map(item => item.type));
      if (types.size === 2 && types.has("integer") && types.has("number")) {
        return { name: "Float" };
      }

      const name = {
        string: "String",
        integer: "Int",
        number: "Float",
        boolean: "Boolean"
      }[types.size === 1 ? String([...types][0]) : ""];

      return name ? { name } : unknown();
    };

    /** Declares a named input type from the schema of the values it accepts. */
    const declareInput = (
      type: TypeRef,
      schemas: JsonNode[],
      root: JsonNode
    ): void => {
      const nodes = schemas.filter(item => !isNull(item));
      if (type.of) {
        declareInput(type.of, items(nodes, root), root);
        return;
      }

      const name = type.name!;
      if (BUILT_IN_SCALARS.includes(name)) {
        return;
      }

      const [first] = nodes;
      if (first && nodes.every(item => isSetObject(item.properties))) {
        if (visitedInputs.has(first)) {
          return;
        }
        visitedInputs.add(first);
        nodeNames.set(first, name);

        const fields = new Map<string, TypeRef>();
        for (const key of nodes.flatMap(item => Object.keys(item.properties))) {
          fields.set(key, {
            ...inputType(properties(nodes, key, root), `${name}.${key}`, root),
            nullable:
              properties(nodes, key, root).some(isNull) ||
              !nodes.every(item => item.required?.includes(key))
          });
        }
        addInputFields(name, fields);
      } else if (nodes.length > 0 && nodes.every(item => item.enum)) {
        scalar(nodes, name);
      } else if (!definitions.has(name)) {
        define(name, "scalar");
      }
    };

    const inputType = (
      schemas: JsonNode[],
      key: string,
      root: JsonNode
    ): TypeRef => {
      const nodes = schemas.filter(item => !isNull(item));
      const nullable = nodes.length < schemas.length;
      const [first] = nodes;
      if (first && nodes.every(item => item.type === "array")) {
        return { of: inputType(items(nodes, root), key, root), nullable };
      }

      const base =
        (first && nodeNames.get(first)) ?? key.split(".").map(pascal).join("");
      if (first && nodes.every(item => isSetObject(item.properties))) {
        const name = nameFor(
          key,
          base.endsWith("Input") || visitedInputs.has(first)
            ? base
            : `${base}Input`
        );
        declareInput({ name }, nodes, root);

        return { name, nullable };
      }

      return { ...scalar(nodes, nameFor(key, base)), nullable };
    };

    const variables = new Map<string, TypeRef>();
    const variablesRoot = toRoot(operation.variables);
    for (const definition of node.variableDefinitions ?? []) {
      const name = definition.variable.name.value;
      const type = fromTypeNode(definition.type);
      variables.set(name, type);
      declareInput(
        type,
        properties(expand(variablesRoot, variablesRoot), name, variablesRoot),
        variablesRoot
      );
    }

    /** Infers the type of an argument from the value that is passed to it. */
    const valueType = (value: ValueNode, key: string): TypeRef => {
      const fallback = key.split(/\W+/).map(pascal).join("");

      switch (value.kind) {
        case Kind.VARIABLE: {
          const type = variables.get(value.name.value) ?? unknown();
          let named = type;
          while (named.of) {
            named = named.of;
          }
          if (!BUILT_IN_SCALARS.includes(named.name!)) {
            addHint(key, named.name!);
          }

          return type;
        }
        case Kind.INT:
          return { name: "Int" };
        case Kind.FLOAT:
          return { name: "Float" };
        case Kind.STRING:
          return { name: "String" };
        case Kind.BOOLEAN:
          return { name: "Boolean" };
        case Kind.NULL:
          return { ...unknown(), nullable: true };
        case Kind.ENUM: {
          const name = nameFor(key, fallback);
          define(name, "enum").values.add(value.value);

          return { name };
        }
        case Kind.LIST:
          return {
            of: value.values
              .map(item => valueType(item, key))
              .reduce((a, b) => mergeTypes(a, b, key), unknown())
          };
        case Kind.OBJECT: {
          const name = nameFor(
            key,
            fallback.endsWith("Input") ? fallback : `${fallback}Input`
          );
          addInputFields(
            name,
            new Map(
              value.fields.map(field => [
                field.name.value,
                valueType(field.value, `${name}.${field.name.value}`)
              ])
            )
          );

          return { name };
        }
      }
    };

    const conditionsOf = (selectionSet: SelectionSetNode): string[] =>
      selectionSet.selections.flatMap(selection => {
        if (selection.kind === Kind.FIELD) {
          return [];
        }

        const fragment =
          selection.kind === Kind.INLINE_FRAGMENT
            ? selection
            : fragments.get(selection.name.value);
        if (!fragment) {
          return [];
        }

        return fragment.typeCondition
          ? [fragment.typeCondition.name.value]
          : conditionsOf(fragment.selectionSet);
      });

    const outputType = (
      field: FieldNode,
      schemas: JsonNode[],
      key: string,
      root: JsonNode
    ): TypeRef => {
      const nodes = schemas.filter(item => !isNull(item));
      const nullable = nodes.length === 0 || nodes.length < schemas.length;
      if (nodes.length > 0 && nodes.every(item => item.type === "array")) {
        return {
          of: outputType(field, items(nodes, root), key, root),
          nullable
        };
      }

      const fallback = key.split(".").map(pascal).join("");
      if (!field.selectionSet) {
        return nodes.length > 0
          ? { ...scalar(nodes, nameFor(key, fallback)), nullable }
          : { ...unknown(), nullable };
      }

      for (const name of [
        ...conditionsOf(field.selectionSet),
        ...nodes.flatMap(item => typenames(item))
      ]) {
        addHint(key, name);
      }
      const name = nameFor(key, fallback);
      define(name, "type");
      walk(name, field.selectionSet, nodes, root);

      return { name, nullable };
    };

    const walk = (
      typeName: string,
      selectionSet: SelectionSetNode,
      nodes: JsonNode[],
      root: JsonNode
    ): void => {
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          const name = selection.name.value;
          if (name.startsWith("__")) {
            continue;
          }

          const key = `${typeName}.${name}`;
          const type = outputType(
            selection,
            properties(nodes, selection.alias?.value ?? name, root),
            key,
            root
          );
          const args = new Map(
            (selection.arguments ?? []).map(arg => [
              arg.name.value,
              valueType(arg.value, `${key}.${arg.name.value}`)
            ])
          );

          const { fields } = define(typeName, "type");
          const existing = fields.get(name);
          if (existing) {
            existing.type = mergeTypes(existing.type, type, key);
            mergeInputs(existing.args, args, key);
          } else {
            fields.set(name, { type, args });
          }
          continue;
        }

        const fragment =
          selection.kind === Kind.INLINE_FRAGMENT
            ? selection
            : fragments.get(selection.name.value);
        if (!fragment) {
          continue;
        }

        const condition = fragment.typeCondition?.name.value ?? typeName;
        if (condition !== typeName) {
          define(typeName, "type").members.add(condition);
          define(condition, "type");
        }

        const matching = nodes.filter(item =>
          typenames(item).includes(condition)
        );
        walk(
          condition,
          fragment.selectionSet,
          matching.length > 0 ? matching : nodes,
          root
        );
      }
    };

    for (const condition of conditionsOf(node.selectionSet)) {
      addHint(operation.kind, condition);
    }
    const rootName = nameFor(operation.kind, ROOT_TYPES[operation.kind]);
    roots.set(operation.kind, rootName);
    define(rootName, "type");

    const resultRoot = toRoot(operation.result);
    walk(
      rootName,
      node.selectionSet,
      expand(resultRoot, resultRoot),
      resultRoot
    );
  }

  // Every member of an interface must have the interface's fields.
  for (const [name, definition] of definitions) {
    for (const [key, field] of definition.fields) {
      const members = [...definition.members].map(
        member => definitions.get(member)!.fields
      );
      for (const fields of members) {
        const other = fields.get(key);
        if (other) {
          field.type = mergeTypes(field.type, other.type, `${name}.${key}`);
          mergeInputs(field.args, other.args, `${name}.${key}`);
        }
      }
      for (const fields of members) {
        fields.set(key, field);
      }
    }
  }

  return { definitions, roots };
}

function render({ definitions, roots }: ReturnType<typeof collect>): string {
  const interfacesOf = (name: string) =>
    [...definitions]
      .filter(([, item]) => item.fields.size > 0 && item.members.has(name))
      .map(([interfaceName]) => interfaceName);

  const blocks = [...definitions].map(([name, definition]) => {
    if (definition.kind === "scalar") {
      return `scalar ${name}`;
    }
    if (definition.kind === "enum") {
      return `enum ${name} { ${[...definition.values].join(" ")} }`;
    }
    if (definition.members.size > 0 && definition.fields.size === 0) {
      return `union ${name} = ${[...definition.members].join(" | ")}`;
    }

    const fields = [...definition.fields].map(([key, { type, args }]) => {
      const list = [...args].map(
        ([arg, argType]) => `${arg}: ${print(argType)}`
      );

      return `  ${key}${list.length > 0 ? `(${list.join(", ")})` : ""}: ${print(type)}`;
    });
    // GraphQL does not allow empty types, but an operation can select only `__typename`.
    if (fields.length === 0) {
      fields.push("  _empty: String");
    }

    const interfaces = interfacesOf(name);
    const keyword = definition.members.size > 0 ? "interface" : definition.kind;

    return `${keyword} ${name}${
      interfaces.length > 0 ? ` implements ${interfaces.join(" & ")}` : ""
    } {\n${fields.join("\n")}\n}`;
  });

  return [
    `schema {\n${[...roots].map(([kind, name]) => `  ${kind}: ${name}`).join("\n")}\n}`,
    ...blocks
  ].join("\n\n");
}

/**
 * Derives a GraphQL schema from operations defined with `effect/graphql`.
 *
 * @remarks
 * Effect's GraphQL module describes the operations of a client, not the schema of a server. The result therefore only contains the types, fields, and arguments that the operations use. Object types get their name from fragments or `__typename` literals, or otherwise from the path of the field (for example `QueryViewer`).
 *
 * @param operations - The operations to derive the schema from.
 * @returns The schema in GraphQL SDL. Every operation is valid against it.
 * @throws Will throw an error if the operations contradict each other or no valid schema can be derived.
 */
export function operationsToSDL(operations: GraphQL.Any[]): string {
  const hints = new Map<string, Set<string>>();
  const countHints = () =>
    [...hints.values()].reduce((count, names) => count + names.size, 0);

  let previous: number;
  do {
    previous = countHints();
    collect(operations, hints, false);
  } while (countHints() > previous);

  const collected = collect(operations, hints, true);
  const sdl = render(collected);
  const schema = buildSchema(sdl, {
    // GraphQL.js rejects schemas without a query type, which is expected when there are only mutations or subscriptions.
    assumeValid: !collected.roots.has("query")
  });

  for (const operation of operations) {
    const errors = validate(schema, parse(operation.document));
    if (errors.length > 0) {
      throw new Error(
        `Could not derive a schema that supports the "${operation.name}" operation:\n${errors
          .map(error => `- ${error.message}`)
          .join("\n")}`
      );
    }
  }

  return sdl;
}
