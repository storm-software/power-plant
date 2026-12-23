# Terraform provider generator implementation plan

**Goal** — Ship `@power-plant/terraform-provider` under `packages/generators/terraform-provider`. Given a provider description and API bindings, one Power Plant execution produces a Go module that Terraform can load and use without hand-editing any files.

**Architecture** — Extend `packages/generators/alloy-js` with reusable Go components. Keep Terraform semantics in the new package. Normalize and validate the entire spec before rendering one Alloy tree into Power Plant documents. Let the configured output handle persistence.

**Tech stack** — TypeScript, Alloy JSX, `@alloy-js/go`, Terraform Plugin Framework, Go standard library HTTP client, Vitest and Terraform CLI.

**References** — [HashiCorp’s provider lab](https://developer.hashicorp.com/terraform/tutorials/community-providers/providers-plugin-framework-lab), [Framework](https://github.com/hashicorp/terraform-plugin-framework), [Alloy Go source](https://github.com/alloy-framework/alloy/tree/main/packages/go) and [published emitter](https://www.npmjs.com/package/@alloy-js/go).

## Confirmed requirements

- Use the latest stable releases of all workspace `@alloy-js/*` packages, including the Go emitter.
- Generate functional provider implementations from explicit HTTP/JSON bindings.
- Use HashiCorp’s HashiCups tutorial as the primary integration fixture, covering authentication, order management and coffee lookup.

## Scope and proposed input contract

The lab covers authentication, managed resources and data sources. Support arbitrary combinations of these, including a provider with just data sources. Include build inputs, client, models, tests, examples and docs. Treat functions, ephemeral resources, actions, registry publication and signing as separate extensions. No real credentials, remote API access or Go installation should be needed to render documents.

Use a typed `TerraformProviderSpec` as the Power Plant spec. An API schema alone cannot establish Terraform identity, replacement rules or lifecycle operations. Keep the normalized model independent of transport so another adapter can supply the same operations later.

| Input | Required behavior |
| --- | --- |
| Provider | Supply short name, registry source address, Go module path, description, configuration attributes and optional environment fallbacks. Derive the binary and Terraform type prefixes from the short name. |
| Client | Bind the base URL to config. Support anonymous access, bearer token and login using configured credentials with a response token selector. Scope authentication to designated operations. |
| Attributes | Record Terraform name, JSON path, description, type, required/optional/computed flags, sensitivity, default, validators and replacement behavior. Support string, bool, int64, float64, nested objects, lists, sets and string-keyed maps. |
| Operations | Declare method, path parameters, query and body projections, accepted statuses, response selection and field mapping. Each input refers to configuration, plan, state or a prior operation result. |
| Resource | Supply suffix, attributes, identity mapping, create/read/delete, update or replacement policy, and optional import mapping. Require create to yield an identity even when a follow-up read supplies state. |
| Data source | Supply suffix, input filters, computed outputs and a read operation. Support a collection response mapped into a nested attribute. |
| Generator options | Default to module root `.` within the output destination. Allow a relative subdirectory and switches for docs, examples and tests, all enabled by default. Keep the same module dependency set across switches. |

For example, bind `hashicups_order` create to POST /orders, convert the returned numeric ID to Terraform string `id`, and bind subsequent calls to /orders/{id}. Map the coffee list response into `hashicups_coffees.coffees`. Verify exact wire formats against the lab client when building the fixture. Reject incomplete bindings with a spec path such as `resources.order.read.path` before returning any documents. Never emit placeholder CRUD methods.

## Generated module inventory

Paths are relative to the selected module root. Generate per-type files in stable name order. Omit unused helpers and imports.

| Path | Contents |
| --- | --- |
| `go.mod`, `go.sum` | Module identity, tested Go and Framework versions, complete dependency requirements and verified checksums |
| `main.go` | Version variable defaulting to dev, debug flag, provider server address, constructor and startup error handling |
| `internal/provider/provider.go` | Provider implementation, config model, schema, configure, version metadata and registration |
| `internal/client/client.go`, `internal/client/<type>_<kind>.go` | Transport, authentication, typed request/response models and bound operations |
| `internal/provider/<type>_resource.go`, `internal/provider/<type>_data_source.go` | Constructors, interface assertions, metadata, schema, configuration, lifecycle and optional import |
| `internal/provider/<type>_<kind>_model.go` | Framework values with tfsdk tags, nested types and conversions to and from client models |
| `internal/client/client_test.go`, `internal/provider/provider_test.go`, per-type `*_test.go` | Local HTTP fixtures, schema checks, conversion and lifecycle tests |
| `examples/provider/provider.tf`, `examples/resources/<full_type>/resource.tf`, `examples/data-sources/<full_type>/data-source.tf` | Standalone examples with matching required provider source and safe variable references |
| `README.md`, `.gitignore`, `docs/index.md`, `docs/{resources,data-sources}/<suffix>.md` | Build, local override, testing, configuration, arguments, computed fields, examples and supported imports |

## Implementation sequence

Paths below use A for `packages/generators/alloy-js` and T for `packages/generators/terraform-provider`. Run workspace commands from the root through `devenv shell --`. Start each task with the named failing checks, then implement and rerun them. Keep each passing task independently reviewable.

### 1. Prove the shared Go emitter works

- [ ] Add `A/tests/go.spec.tsx` to render a two-package module through `A/src/render.tsx`. Assert paths, package names, a tagged struct, receiver method, cross-package reference and two imports sharing a basename. Compile the result.
- [ ] Check the latest stable npm releases against the existing pnpm catalog and lockfile. The workspace upgrade already targets core, JSON, Markdown and TypeScript 0.26.0 and Babel preset 0.4.0. The current Go release is 0.3.3 and requires core ~0.26.0. Recheck these versions at implementation time and reuse the upgrade already in progress.
- [ ] Add `A/src/go/index.ts` and `A/src/go/components/go-file.tsx`. Expose a Go-specific subpath in `A/package.json`. Compose the emitter’s ModuleDirectory, SourceDirectory and SourceFile with the existing output context. Use StructTypeDeclaration, StructMember, FunctionDeclaration, FunctionReceiver and symbol references. Use small Alloy fragments for syntax the installed emitter lacks. Keep complete Go files out of string templates.
- [ ] Verify import resolution for external modules inside the existing Output. If needed, forward optional externals through renderBase and render in A without changing defaults. Test existing TypeScript and HCL consumers. The emitter exports an import entry only. Smoke-test built ESM and any advertised CommonJS entry, using dynamic import at the async boundary if needed.
- [ ] Run `pnpm nx run alloy-js:build` and `pnpm nx run alloy-js:typecheck`. Nx currently exposes no alloy-js test target. Wire a focused Vitest target using `A/vitest.config.mts` and verify the TSX transform runs the assertions.

### 2. Define and validate the generator

- [ ] In `T/tests/normalize.spec.ts`, start with `T/tests/fixtures/hashicups.ts` and a second read-only provider. Assert deterministic names and diagnostics for duplicate normalized identifiers, Go keywords, unsafe paths, unresolved selectors, invalid flag combinations and mutable fields without update or replacement.
- [ ] Create T’s package manifest, Nx configuration, TypeScript configs, Vitest config and `powerlines.config.ts`. Follow A’s Babel Alloy preset and preserved JSX build settings, with `packages/generators/openapi` as the sibling consumer. Add the root TypeScript reference, workspace catalog entry and lockfile changes. Confirm `pnpm nx show project terraform-provider --json` includes build, typecheck and test.
- [ ] Define the contract in `T/src/types.ts`. Implement `normalize(spec, options): ProviderModel` in `T/src/normalize.ts`. Resolve names, imports, filenames, schema flags and bindings once. Validate collisions before Alloy traversal can overwrite a document. Escape literals independently for Go, HCL and Markdown.
- [ ] Export the default `defineGenerator` from `T/src/index.ts` and public types. Call `@power-plant/alloy-js/render` once with `ProviderProject` from `T/src/project.tsx` and the explicit model. Reuse the active execution context. Test both in-memory documents and writing through `@power-plant/unstorage-output` into a temporary directory. Check for doubled roots and paths escaping the destination.

### 3. Generate a loadable provider and client

- [ ] Add `T/tests/module.spec.ts` and `T/tests/client.spec.ts`. Require a clean build and a successful schema handshake for a minimal provider. Exercise environment fallback, explicit config precedence, unknown config, missing credentials, failed login, malformed JSON, cancellation and redacted diagnostics against a local server.
- [ ] In `T/src/components/module.tsx`, emit go.mod and go.sum explicitly using Alloy core files. ModuleDirectory creates scope only. Maintain a tested dependency fixture under `T/fixtures/go/`, generated with go mod tidy against the full example. Substitute only the module path. Package the fixture with the generator and verify minimal and full builds in readonly mode.
- [ ] Implement `main.tsx`, `provider.tsx` and `client.tsx` in `T/src/components/`. Serve with providerserver.Serve. Generate Metadata, Schema, Configure, Resources and DataSources. Decode config, propagate diagnostics, and pass the configured client via ResourceData and DataSourceData. Allow validation before a client exists and diagnose unexpected client types.
- [ ] Generate context-aware HTTP calls with escaped path and query values, timeouts, response closure and operation-specific errors. Keep credentials out of state, examples and logs. Verify the built binary with `terraform providers schema -json` using a temporary CLI configuration with a local dev override matching the source address.

### 4. Generate schemas and operational lifecycle methods

- [ ] Add `T/tests/lifecycle.spec.ts` with a stateful local HashiCups-compatible server. Assert exact HTTP requests, state and diagnostics for create, refresh, update, import, delete, missing remote objects and failed calls.
- [ ] Implement `schema.tsx` and `model.tsx` in `T/src/components/`. Select the correct provider, resource or data source schema imports. Preserve null, unknown, empty and zero values through nested conversions. Exercise set ordering, optional-computed fields, sensitive fields and replacement modifiers.
- [ ] Implement `resource.tsx` using plan for create/update and prior state for read/delete. Persist authoritative responses, refresh after partial writes and keep identity stable. Remove missing objects on refresh, accept already-deleted objects and emit ImportState only for declared mappings. For replacement-only resources prove Terraform plans replacement and diagnose an unexpected update.
- [ ] Implement `data-source.tsx` using config for inputs and state for results. Test empty collections and lookup failures. Register all constructors and verify every emitted type and attribute against the CLI schema. Confirm a second plan after apply has no changes.

### 5. Deliver complete projects and regression checks

- [ ] In `T/tests/project.spec.ts`, compare the full path inventory against the table, render twice with shuffled spec keys and compare bytes. Check optional output combinations, two providers in one process, hostile description strings and a provider with no resources.
- [ ] Implement `tests.tsx`, `examples.tsx` and `docs.tsx` under `T/src/components/`. Generate Go tests through the shared Go layer, TerraformFile through A’s HCL layer and MarkdownFile through its Markdown layer. Derive examples and docs from the same model. Include valid example values in the spec where constraints prevent safe inference.
- [ ] Add a `terraform-provider:integration` Nx target backed by `T/tests/integration/`. Provision pinned Go and Terraform tools in the project environment. In disposable directories require empty output from `gofmt -l .`, then run `go mod verify`, `go build -mod=readonly ./...`, `go test -mod=readonly ./...`, `go vet ./...` and `terraform fmt -check -recursive`. Verify the full dependency fixture stays tidy. Report formatting differences before any correction.
- [ ] Build the named binary, set a temporary TF_CLI_CONFIG_FILE and run schema, validate, plan, apply, refresh, update, import and destroy against the local server. Use a fresh state for import and assert no objects remain. Avoid registry installation for the overridden provider. Run a second fixture with a different source address to detect hard-coded lab values.
- [ ] Document the complete Power Plant invocation, input types, regeneration ownership, tool requirements and local test procedure in `T/README.md`. Run the documented example from the built package outside the workspace. Require `pnpm nx run-many -t build typecheck test -p alloy-js terraform-provider`, `pnpm nx run terraform-provider:integration` and `git diff --check` to pass.

## Review focus

1. A separate Alloy runtime can silently break symbol resolution. Task 1 compiles cross-package references.
2. Normalization can collapse two distinct names into one file. Task 2 requires an early error.
3. Unknown configuration can trigger premature authentication. Task 3 checks that no request is sent.
4. Nested nulls or reordered sets can create perpetual drift. Task 4 checks an empty follow-up plan.
5. A plausible file tree can still miss runtime dependencies. Task 5 builds and runs the published-package example in isolation.

**Completion criterion** — A clean consumer can generate both example providers, load them in Terraform and exercise the declared operations without adding Go code, editing dependencies or supplying anything beyond runtime configuration and the target API.
