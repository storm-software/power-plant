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

import type { CodeGeneratorRequest } from "@bufbuild/protobuf/wkt";
import { defineSchema } from "@power-plant/core";
import * as z from "zod";
import packageJson from "../package.json";

/**
 * Compiled Protocol Buffers definitions.
 *
 * @remarks
 * This is the message a compiler sends to its plugins. `fileToGenerate` names the requested files, and `protoFile` holds those files and all of their imports, with each file placed after the files it imports.
 *
 * @see https://protobuf.dev/reference/cpp/api-docs/google.protobuf.compiler.plugin.pb/
 */
export type ProtobufSchema = CodeGeneratorRequest;

// The objects are loose, so options and fields added by newer compilers are kept.
const nameSchema = z.string().check(z.minLength(1));
const optionsSchema = z.optional(z.looseObject({}));

const rangeSchema = z.looseObject({
  start: z.number(),
  end: z.number()
});

export const fieldSchema = z.looseObject({
  name: nameSchema,
  number: z.number(),
  label: z.number(),
  type: z.number(),
  /**
   * The fully-qualified name of the message or enum, such as `.acme.v1.User`.
   */
  typeName: z.optional(z.string()),
  jsonName: z.optional(z.string()),
  proto3Optional: z.optional(z.boolean()),
  options: optionsSchema
});

export const oneofSchema = z.looseObject({
  name: nameSchema,
  options: optionsSchema
});

export const enumSchema = z.looseObject({
  name: nameSchema,
  value: z.array(
    z.looseObject({
      name: nameSchema,
      number: z.number(),
      options: optionsSchema
    })
  ),
  reservedRange: z.array(rangeSchema),
  reservedName: z.array(z.string()),
  options: optionsSchema
});

export const messageSchema = z.looseObject({
  name: nameSchema,
  field: z.array(fieldSchema),
  extension: z.array(fieldSchema),
  get nestedType() {
    return z.array(messageSchema);
  },
  enumType: z.array(enumSchema),
  oneofDecl: z.array(oneofSchema),
  reservedRange: z.array(rangeSchema),
  reservedName: z.array(z.string()),
  options: optionsSchema
});

export const methodSchema = z.looseObject({
  name: nameSchema,
  inputType: nameSchema,
  outputType: nameSchema,
  clientStreaming: z.optional(z.boolean()),
  serverStreaming: z.optional(z.boolean()),
  options: optionsSchema
});

export const serviceSchema = z.looseObject({
  name: nameSchema,
  method: z.array(methodSchema),
  options: optionsSchema
});

export const fileSchema = z.looseObject({
  name: nameSchema,
  package: z.optional(z.string()),
  dependency: z.array(z.string()),
  messageType: z.array(messageSchema),
  enumType: z.array(enumSchema),
  service: z.array(serviceSchema),
  extension: z.array(fieldSchema),
  syntax: z.optional(z.string()),
  options: optionsSchema
});

export const protobufSchema = z.looseObject({
  fileToGenerate: z.array(nameSchema),
  parameter: z.optional(z.string()),
  protoFile: z.array(fileSchema)
});

export default defineSchema<ProtobufSchema>({
  meta: {
    name: "protobuf-schema",
    title: "Protocol Buffers",
    version: packageJson.version,
    description:
      "Compiled Protocol Buffers definitions describing files, messages, fields, enums, services, and methods.",
    tags: ["protobuf", "grpc"],
    links: [
      {
        href: "https://protobuf.dev",
        description: "Protocol Buffers"
      },
      {
        href: "https://protobuf.dev/programming-guides/proto3/",
        description: "Protocol Buffers Language Guide"
      },
      {
        href: "https://github.com/protocolbuffers/protobuf",
        description: "Protocol Buffers GitHub Repository"
      }
    ]
  },
  schema: protobufSchema
});
