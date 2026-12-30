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

import type {
  DescriptorProto,
  EnumDescriptorProto,
  FieldDescriptorProto,
  FileDescriptorProto
} from "@bufbuild/protobuf/wkt";
import {
  FieldDescriptorProto_Label as FieldLabel,
  FieldDescriptorProto_Type as FieldType
} from "@bufbuild/protobuf/wkt";
import type { Previous } from "./numbers";

export interface PreviousMessage extends Previous {
  /**
   * The type of each field, indexed by field number.
   */
  types: Map<number, string>;
}

/**
 * The messages and enums of an existing file, indexed by their name without the package.
 */
export interface ExistingFile {
  messages: Map<string, PreviousMessage>;
  enums: Map<string, Previous>;
}

function describeType(
  field: FieldDescriptorProto,
  message: DescriptorProto,
  prefix: string
): string {
  const isMessage = field.type === FieldType.MESSAGE;
  const entry =
    isMessage &&
    message.nestedType.find(
      nested =>
        nested.options?.mapEntry &&
        field.typeName.endsWith(`.${message.name}.${nested.name}`)
    );
  if (entry) {
    const [key, value] = entry.field.map(entryField =>
      describeType(entryField, entry, prefix)
    );

    return `map<${key}, ${value}>`;
  }

  const type =
    isMessage || field.type === FieldType.ENUM
      ? `${isMessage ? "message" : "enum"} ${
          field.typeName.startsWith(prefix)
            ? field.typeName.slice(prefix.length)
            : field.typeName
        }`
      : FieldType[field.type].toLowerCase();

  return field.label === FieldLabel.REPEATED ? `repeated ${type}` : type;
}

/**
 * Indexes the numbers, types, and reservations of an existing file.
 */
export function readExistingFile(file: FileDescriptorProto): ExistingFile {
  const prefix = file.package ? `.${file.package}.` : ".";
  const existing: ExistingFile = { messages: new Map(), enums: new Map() };

  const addEnum = (descriptor: EnumDescriptorProto, parent: string) => {
    existing.enums.set(`${parent}${descriptor.name}`, {
      numbers: new Map(
        descriptor.value.map(value => [value.name, value.number])
      ),
      // The end of a reserved range is inclusive for enums, and exclusive for messages.
      reservedRanges: descriptor.reservedRange.map(({ start, end }) => ({
        start,
        end: end + 1
      })),
      reservedNames: descriptor.reservedName
    });
  };

  const addMessage = (descriptor: DescriptorProto, parent: string) => {
    if (descriptor.options?.mapEntry) {
      return;
    }

    const name = `${parent}${descriptor.name}`;
    existing.messages.set(name, {
      numbers: new Map(
        descriptor.field.map(field => [field.name, field.number])
      ),
      types: new Map(
        descriptor.field.map(field => [
          field.number,
          describeType(field, descriptor, prefix)
        ])
      ),
      reservedRanges: descriptor.reservedRange.map(({ start, end }) => ({
        start,
        end
      })),
      reservedNames: descriptor.reservedName
    });
    descriptor.enumType.forEach(nested => addEnum(nested, `${name}.`));
    descriptor.nestedType.forEach(nested => addMessage(nested, `${name}.`));
  };

  file.enumType.forEach(descriptor => addEnum(descriptor, ""));
  file.messageType.forEach(descriptor => addMessage(descriptor, ""));

  return existing;
}
