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

import { Schema, SchemaRepresentation } from "effect";
import type { Build } from "../../src";

const Address = Schema.Struct({
  city: Schema.NonEmptyString
}).annotate({ identifier: "Address" });

export const User = Schema.Struct({
  name: Schema.String,
  age: Schema.Int,
  address: Address
}).annotate({ identifier: "User" });

export const buildUser: Build<typeof User> = (schema, module, codegen) => {
  const { representation, references } = SchemaRepresentation.toRepresentation(
    schema.ast
  );
  const user = module
    .addSchemas({ User: representation }, { references })
    .get("User")!;
  const name = module.declare("userSchema");

  module.define(name, [codegen.code`export const ${name} = ${user}`], [user]);
};
