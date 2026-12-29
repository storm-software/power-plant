import * as Schema from "effect/Schema";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  OpenApi
} from "effect/http-api";

const User = Schema.Struct({ id: Schema.String }).annotate({
  identifier: "User"
});

export const Api = HttpApi.make("Api")
  .add(
    HttpApiGroup.make("users").add(
      HttpApiEndpoint.get("getUser", "/users/:id", {
        params: { id: Schema.String },
        success: User
      })
    )
  )
  .annotateMerge(OpenApi.annotations({ title: "Users API", version: "1.2.3" }));

export const document = OpenApi.fromApi(Api);
