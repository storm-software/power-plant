# Effect generator implementation plan

Ship `@power-plant/effect` in `packages/generators/effect`. A caller supplies a specification and a TypeScript function describing the source to generate. Effect builds the module and Power Plant formats and delivers the resulting document.

## Proposed scope

Start with one TypeScript module per execution and a caller-defined template. This supports arbitrary input shapes and lets consumers use Effect's import management, declaration ordering and schema generation without learning another template language. Include an Effect Schema example. Automatic conversion of every Power Plant schema variant and multi-file orchestration can follow if needed.

Use [effect/Codegen](https://effect.website/docs/v4/api/effect/Codegen) with a capital C. In the workspace's Effect 4.2.2 installation, a Node smoke test printed a TypeScript export with this import. The lowercase `effect/codegen` failed to resolve on Linux. The API is experimental. Keep rendering isolated and test against the catalog version.

## Proposed consumer API

```ts
import { createEffectGenerator } from "@power-plant/effect";
import { execute } from "@power-plant/core";

const generator = createEffectGenerator<{ greeting: string }>({
  input: { input: () => ({ greeting: "Hello" }) },
  build(spec, module, Codegen) {
    const name = module.declare("greeting");
    module.define(name, [
      Codegen.code`export const ${name} = ${Codegen.literal(spec.greeting)}`
    ], []);
  }
});

await execute(generator, { outputFile: "generated/greeting.ts" });
```

The expected source is `export const greeting = "Hello"`. The callback lives in trusted TypeScript configuration so input files contain only data. Pass the Codegen namespace to the callback so consumers can use the same instance as the builder. Only generated modules that import Effect need it at runtime.

## Ordered implementation

### 1. Register the package

- [x] Follow `packages/generators/handlebars` for `package.json`, `project.json`, `powerlines.config.ts`, the three TypeScript configs and `vitest.config.mts`. Set the Nx name to `effect`, update paths and keep the public entry point and ESM/CJS declarations consistent with sibling packages.
- [x] Depend on `@power-plant/core` via `workspace:*` and `effect` via `catalog:`. Reuse the existing catalog entry. Include the shared build dependencies and update the root `tsconfig.json` references and pnpm lockfile. Preserve existing schema and dependency edits. Check the Nx project graph for inferred targets.
- [x] Smoke-test both package entry points early. If CommonJS cannot load Effect synchronously on supported Node versions, load `effect/Codegen` via native dynamic import inside the async renderer and check the built CJS artifact preserves it.

### 2. Build and test the renderer

- [x] In `src/render.ts`, define `Build<TSpec>` as a function receiving `spec: TSpec`, `module: Codegen.Module` and `Codegen: typeof import("effect/Codegen")`, returning `void | Promise<void>`. Implement `render(spec, build): Promise<string>`. Allocate a fresh module on each call, await the callback and call `module.print()` once. Preserve the printer's whitespace.
- [x] Keep bindings intact through `code` fragments. Use `literal` for values and `propertyKey` for property names in examples. Raw strings are source text. Never evaluate spec strings as templates.
- [x] In `tests/render.test.ts`, assert exact output for the greeting, escaping of quotes and newlines, colliding import names, dependency ordering, async completion and isolation across concurrent calls. Check that thrown and rejected errors retain their original cause.

### 3. Connect Power Plant

- [x] In `src/index.ts`, export `Options` with `outputFile?: string` (default `generated.ts`), the build type, renderer and `createEffectGenerator<TSpec, TReturns = void>`. Accept `Omit<GeneratorConfigObject<TSpec, Options, TReturns>, "generator">` plus a required `build`. Destructure the callback and close over it in `defineGenerator`. Forward schema, input, formatter and output configuration and merge metadata with package name, version and documentation link.
- [x] Provide a default `defineGenerator` export for callers loading the package by name from JS/TS. Accept the callback in execution options for this form. Share the same document construction function as the factory. Report a missing callback with a clear configuration error. Document that JSON-only options cannot carry functions.
- [x] Follow `packages/generators/openapi-typescript/src/index.ts` for the document map. Reject blank paths before building. Use the chosen filename as both key and path, set `language` to `typescript` and return one chunk with printed content and metadata name `effect`. Leave path resolution, formatting and writes to core and the output plugin.
- [x] In `tests/generator.test.ts`, exercise both forms, the default and custom paths, invalid options and callback failures. Run core `execute` with an inline input, a formatter that appends a marker and an output spy. Assert the spy receives the formatted document exactly once and never runs on build failure. Check the output return type survives the factory.

### 4. Verify real generated code and document usage

- [x] Add a fixture using `SchemaRepresentation.toRepresentation(schema.ast)`, `module.addSchemas` with the returned references and a public export of the returned binding. Compile the printed module with TypeScript and check that its exported schema accepts valid input and rejects invalid input. Include a referenced nested type. This path needs the original Effect schema, since a normalized JSON Schema can lose Effect-specific information.
- [x] In the package README, show the typed factory, the default generator with a JS callback, file input via `inputPath`, and the schema fixture. Explain import casing, trusted source fragments, output paths and runtime dependencies. Typecheck the examples against the built package.
- [x] Verify the public package from an isolated consumer with both `import` and `require`. Generate the same fixture twice and compare bytes. Confirm no files appear outside the configured output and no core or schema changes are required.

## Verification commands

Run from the repository root during implementation.

```sh
devenv shell -- pnpm install
devenv shell -- pnpm exec nx show project effect
devenv shell -- pnpm exec nx run effect:typecheck
devenv shell -- pnpm exec vitest run --config packages/generators/effect/vitest.config.mts
devenv shell -- pnpm exec nx run effect:build
devenv shell -- git diff --check
```

Completion requires passing package checks, compilable generated TypeScript, working schema validation and a successful end-to-end execution through the configured formatter and output.
