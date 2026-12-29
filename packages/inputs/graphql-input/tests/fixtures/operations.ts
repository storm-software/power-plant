import * as Schema from "effect/Schema";
import { GraphQL } from "effect/graphql";

export const Viewer = GraphQL.query("Viewer", {
  document: "query Viewer { viewer { login } }",
  result: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) })
});
