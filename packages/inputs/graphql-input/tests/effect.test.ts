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

import { Schema } from "effect";
import { GraphQL, GraphQLGroup } from "effect/graphql";
import { parse } from "graphql";
import { describe, expect, it, vi } from "vitest";
import { operationsToSDL, toEffectOperations } from "../src/effect";
import { input } from "../src/input";

vi.mock("@power-plant/core/context", async importOriginal => ({
  ...(await importOriginal<typeof import("@power-plant/core/context")>()),
  useExecution: () => ({ cwd: import.meta.dirname })
}));

const RepoIssues = GraphQL.query("RepoIssues", {
  document: `query RepoIssues($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      issues(first: 10) { nodes { count: number title } }
    }
  }`,
  variables: { owner: Schema.String, name: Schema.String },
  result: Schema.Struct({
    repository: Schema.NullOr(
      Schema.Struct({
        issues: Schema.Struct({
          nodes: Schema.NullOr(
            Schema.Array(
              Schema.NullOr(
                Schema.Struct({ count: Schema.Int, title: Schema.String })
              )
            )
          )
        })
      })
    )
  })
});

const AddComment = GraphQL.mutation("AddComment", {
  document: `mutation AddComment($id: ID!, $body: String!) {
    addComment(input: { subjectId: $id, body: $body, kind: PUBLIC }) { ok }
  }`,
  variables: { id: Schema.String, body: Schema.String },
  result: Schema.Struct({ addComment: Schema.Struct({ ok: Schema.Boolean }) })
});

describe("effect operations", () => {
  it("derives types, arguments, nullability, and aliased fields", async () => {
    const group = GraphQLGroup.make(RepoIssues, AddComment);
    const sdl = operationsToSDL(toEffectOperations(group)!);

    expect(sdl).toContain(
      "repository(owner: String!, name: String!): QueryRepository\n"
    );
    expect(sdl).toContain("issues(first: Int): QueryRepositoryIssues!");
    expect(sdl).toContain("nodes: [QueryRepositoryIssuesNodes]\n");
    expect(sdl).toContain("number: Int!");
    expect(sdl).toContain("addComment(input: MutationAddCommentInput)");
    expect(sdl).toContain("subjectId: ID!");
    expect(sdl).toContain("enum MutationAddCommentInputKind { PUBLIC }");

    const schema = await input({ inputPath: group });
    expect(Object.keys(schema.getQueryType()!.getFields())).toEqual([
      "repository"
    ]);
    expect(Object.keys(schema.getMutationType()!.getFields())).toEqual([
      "addComment"
    ]);
  });

  it("names types from fragments across operations", () => {
    const inline = GraphQL.query("Inline", {
      document: "query Inline { viewer { id } }",
      result: Schema.Struct({ viewer: Schema.Struct({ id: Schema.String }) })
    });
    const fragment = GraphQL.query("Fragment", {
      document:
        "query Fragment { viewer { ...F } } fragment F on User { login }",
      result: Schema.Struct({
        viewer: Schema.NullOr(Schema.Struct({ login: Schema.String }))
      })
    });

    const sdl = operationsToSDL([inline, fragment]);
    expect(sdl).toContain("viewer: User\n");
    expect(sdl).toContain("type User {\n  id: String!\n  login: String!\n}");
    expect(sdl).not.toContain("QueryViewer");
  });

  it("derives interfaces and unions from fragments on several types", () => {
    const variants = Schema.Union([
      Schema.Struct({
        __typename: Schema.Literal("Issue"),
        id: Schema.String,
        number: Schema.Int
      }),
      Schema.Struct({
        __typename: Schema.Literal("Repo"),
        id: Schema.String,
        name: Schema.String
      })
    ]);
    const node = GraphQL.query("Node", {
      document:
        "query Node { node { __typename id ... on Issue { number } ... on Repo { name } } search { __typename ... on Issue { id } ... on Repo { id } } }",
      result: Schema.Struct({ node: variants, search: variants })
    });

    const sdl = operationsToSDL([node]);
    expect(sdl).toContain("interface QueryNode {\n  id: String!\n}");
    expect(sdl).toContain("union QuerySearch = Issue | Repo");
    expect(sdl).toMatch(/type Issue implements QueryNode \{[^}]*number: Int!/);
    expect(sdl).toMatch(/type Repo implements QueryNode \{[^}]*name: String!/);
  });

  it("derives input types, enums, and custom scalars from variables", () => {
    interface Filter {
      readonly states: readonly ("OPEN" | "CLOSED")[];
      readonly and?: Filter | null;
    }
    const Filter = Schema.Struct({
      states: Schema.Array(Schema.Literals(["OPEN", "CLOSED"])),
      and: Schema.optionalKey(
        Schema.NullOr(Schema.suspend((): Schema.Codec<Filter> => Filter))
      )
    }).annotate({ identifier: "Whatever" });
    const issues = GraphQL.query("Issues", {
      document:
        "query Issues($filter: IssueFilter!, $since: DateTime) { issues(filter: $filter, since: $since) { score } }",
      variables: {
        filter: Filter,
        since: Schema.optionalKey(Schema.String)
      },
      result: Schema.Struct({
        issues: Schema.Array(Schema.Struct({ score: Schema.Number }))
      })
    });
    const literal = GraphQL.query("Recent", {
      document:
        'query Recent { issues(since: "2026-01-01", filter: { states: [OPEN] }) { score } }',
      result: issues.result
    });

    for (const operations of [
      [issues, literal],
      [literal, issues]
    ]) {
      const sdl = operationsToSDL(operations);
      expect(sdl).toContain("scalar DateTime");
      expect(sdl).toContain("and: IssueFilter\n");
      expect(sdl).toMatch(/states: \[IssueFilterStates!?\]!\n/);
      expect(sdl).toMatch(/enum IssueFilterStates \{ (OPEN CLOSED) \}/);
      expect(sdl).toContain("score: Float!");
    }
  });

  it("supports APIs without queries", async () => {
    const schema = await input({ inputPath: [AddComment] });

    expect(schema.getQueryType()).toBeUndefined();
    expect(schema.getMutationType()?.name).toBe("Mutation");
  });

  it("reports operations that contradict each other", () => {
    const query = (name: string, field: Schema.Top) =>
      GraphQL.query(name, {
        document: `query ${name} { value }`,
        result: Schema.Struct({ value: field })
      });

    expect(() =>
      operationsToSDL([query("A", Schema.String), query("B", Schema.Boolean)])
    ).toThrow(/disagree on the type of "Query.value"/);
  });

  it("loads operations from a module reference", async () => {
    const schema = await input({
      inputPath: "./fixtures/operations.ts#Viewer"
    });

    expect(schema.getQueryType()?.getFields().viewer?.type.toString()).toBe(
      "QueryViewer!"
    );
  }, 30_000);

  it("ignores values that are not effect operations", () => {
    expect(toEffectOperations("./schema.graphql")).toBeUndefined();
    expect(toEffectOperations([])).toBeUndefined();
    expect(toEffectOperations(parse("{ a }"))).toBeUndefined();
  });
});
