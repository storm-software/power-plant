# Protobuf and gRPC implementation plan

**Goal**: Ship four packages that read Protocol Buffers definitions from several sources, generate TypeScript with `protoc-gen-es`, and generate service code for gRPC, gRPC-Web and Connect. Also write `.proto` files from Power Plant schemas.

**Architecture**: Every input produces the same spec, a protobuf `CodeGeneratorRequest`. Generators pass it to existing compiler plugins or read its descriptors. The output plugin handles persistence.

**Tech stack**: TypeScript, `@bufbuild/protobuf`, `@bufbuild/protoc-gen-es`, `@bufbuild/buf`, `protoc`, Connect for ECMAScript, Zod and Vitest.

**References**: [protoc installation](https://protobuf.dev/installation/), [protoc manual](https://www.mankier.com/1/protoc), [Protobuf-ES](https://github.com/bufbuild/protobuf-es), [Connect-ES](https://github.com/connectrpc/connect-es), [buf build](https://buf.build/docs/reference/cli/buf/build/).

## Packages

- `@power-plant/protobuf-schema` in `packages/schemas/protobuf-schema`
- `@power-plant/protobuf-input` in `packages/inputs/protobuf-input`
- `@power-plant/protobuf` in `packages/generators/protobuf`, with a second entry point at `@power-plant/protobuf/proto`
- `@power-plant/grpc` in `packages/generators/grpc`

gRPC services are declared in `.proto` files and compiled into the same descriptors, so `grpc` reuses the protobuf schema and input. There is no separate gRPC schema or input package.

## Decisions to confirm before starting

- [x] **Connect replaces `@grpc/grpc-js`.** The generated services interoperate over the wire with existing grpc-js servers and clients, but grpc-js code can't use them directly.
- [x] **Reflection uses `@lambdalisue/connectrpc-grpcreflect`**, a third-party package at 0.5.0. The official `@grpc/reflection` only works with grpc-js. If this is declined, drop the reflection tasks in steps 3 and 6; nothing else depends on them.

## Changes made during implementation

- The `reflection` options are named `server` on the input and `serverReflection` on the `grpc` generator. All parts of an execution share one options object, and `core` already uses `reflection` for extracting TypeScript types.
- Reflection also requests imported files, except the well-known types. The server is the only source of their definitions, and the generated code would import missing modules without them.
- A field that is removed and added back gets a new number. The file reserves the old number and name separately, so it does not record which number belonged to which name.
- Schemas use `zod` instead of `zod/mini`, because schema extraction did not convert `zod/mini` schemas to JSON Schema at the time. That has since been fixed in `@power-plant/schema`.
- Options use camelCase names, such as `importExtension` for `import_extension`.

## Evidence from trials

Tested with protoc 36.2, Protobuf-ES 2.17.0, Buf 1.76.0 and Connect 2.4.2, using one sample file with a map, a oneof, an enum, an import and two methods:

- `protoc-gen-es` accepted a `CodeGeneratorRequest` on stdin and generated the module from both protoc and Buf descriptors.
- Unary and server-streaming calls worked over gRPC, gRPC-Web and Connect. Client and bidirectional streaming over gRPC are covered by the tests of the `grpc` package.
- The reflection package listed a service and returned its methods over gRPC.
- Buf built a public registry module. Git and archive inputs were tried during implementation. Private modules have not been tried.
- `buf build` output needs `--as-file-descriptor-set`. Without it, a JSON round trip of the descriptors lost data. Even with the flag, Buf and protoc output differ in bytes, so tests must compare meaning.

## Ordered implementation

### 1. Register the packages

- [x] Copy the package layout from `capnp-schema`, `capnp-input` and `capnp`: `package.json`, `project.json`, `powerlines.config.ts`, three TypeScript configs and `vitest.config.mts`. Update names, paths and Nx project names (`protobuf-schema`, `protobuf-input`, `protobuf`, `grpc`).
- [x] Add workspace entries and catalog versions to `pnpm-workspace.yaml`, and references to the root `tsconfig.json`. Keep `@bufbuild/protobuf` and `@bufbuild/protoc-gen-es` on the same exact version, because the plugin pins its runtime.
- [x] Add `protobuf` to `devenv.nix` and update the lockfile. Preserve the staged Effect generator changes.

### 2. `protobuf-schema`

- [x] Export `ProtobufSchema` as the `CodeGeneratorRequest` type from `@bufbuild/protobuf/wkt`. `fileToGenerate` names the requested files, and `protoFile` holds those files and all their imports.
- [x] Write a Zod schema for files, messages, fields, oneofs, enums, services and methods, using Protobuf-ES's camelCase names. Use a recursive getter for nested messages and loose objects elsewhere so options and newer fields survive.
- [x] Follow `capnp-schema/src/index.ts` for `defineSchema` and metadata.
- [x] Test that a compiled fixture validates, that a malformed file is rejected, and that recursion converts to JSON Schema.

### 3. `protobuf-input`

- [x] Define options: `inputPath`, `importPaths` (default: execution cwd), `compiler` (`"protoc"` or `"buf"`, default `"protoc"`), `protocPath` (default: `protoc` on `PATH`) and `reflection`. Require exactly one of `inputPath` and `reflection`.
- [x] **protoc**: expand files, directories and globs, skipping `node_modules`. Run with `--include_imports --include_source_info --descriptor_set_out` through `execFile`, never a shell. Write into a temp directory and remove it in `finally`.
- [x] **Buf**: resolve the binary from the `@bufbuild/buf` dependency and run `buf build --as-file-descriptor-set`. Honor the project's `buf.yaml`.
- [x] **Remote**: send Buf registry modules and git or archive URLs to Buf regardless of `compiler`. Let Buf read `BUF_TOKEN` from the environment. Never accept it as an option, log it or include it in errors.
- [x] **Reflection**: accept `{ baseUrl, services? }`, list services when none are named, and collect each service's file and imports. Skip the reflection service itself and always close the client.
- [x] Build `fileToGenerate` from the requested sources only. For remote modules, work out how to tell the module's own files from its imports, for example by comparing with an `--exclude-imports` build.
- [x] Preserve the compiler's file and line errors. When protoc is missing, link to the installation page and mention `compiler: "buf"`.
- [x] Test protoc and Buf against the same fixture and compare the specs without source info. Cover syntax errors, missing imports, no matches, missing protoc and temp directory cleanup.

### 4. `protobuf` generator

- [x] Resolve the `protoc-gen-es` executable from its package, run it with the current Node binary, write the encoded request to stdin and decode the `CodeGeneratorResponse`. Report `response.error` and stderr on failure.
- [x] Expose the plugin's options, including `target` and `import_extension`, and serialize them into `parameter`. Default to `target=ts`. Copy the request instead of mutating the spec.
- [x] Convert response files to Power Plant documents with the language set from the extension. Export this function so `grpc` can reuse it.
- [x] Add an optional `protoc` setting that maps output names to options and plugin names to executables. Write the spec as a descriptor set, run protoc with `--descriptor_set_in` into a temp directory and collect the text files. This path needs protoc installed even when Buf read the input.
- [x] Test exact file names, type-check the generated module, and round-trip a message with a map, oneof and `optional` field. Generate Python through the `protoc` setting.

### 5. `.proto` writer: `@power-plant/protobuf/proto`

- [x] Add a generator whose spec is a Power Plant JSON Schema. Options: `package`, `message` (root message name) and `outputFile`.
- [x] Map objects to messages, arrays to `repeated`, records to `map`, string enums to enums with a zero value, references to named messages, and object unions to `oneof`. Use existing integer and number formats to choose scalar types.
- [x] Assign field numbers in this order: an explicit `x-protobuf-number`, the number in the existing output file, then the next free number. Check first that schema extraction keeps the `x-` keyword.
- [x] Read the existing file by compiling it with the input package's compiler code. Stop if it doesn't compile; never renumber silently.
- [x] Emit `reserved` numbers and names for removed fields and keep earlier reservations. Reject duplicate numbers, the range 19000 to 19999 and changes that alter an existing field's type.
- [x] Fail with the schema path for anything proto can't express, such as tuples, mixed-type unions, nested arrays or maps with message keys.
- [x] Compile every test output with protoc. Then add, reorder, remove and restore fields and assert the numbers stay stable.

### 6. `grpc` generator

- [x] Emit the protobuf modules plus one `*_connect.ts` per requested file that contains services. `protoc-gen-es` already emits the service descriptors, so this file only holds typed client factories, handler types and a route registration function.
- [x] Leave the transport to the caller. Document `createGrpcTransport`, `createGrpcWebTransport` and `createConnectTransport`.
- [x] Match `import_extension` in generated imports, and handle several services per file and names that collide.
- [x] With `reflection: true`, embed the descriptor set and emit server reflection registration.
- [x] Fail with a clear message when the spec has no services.
- [x] Test against a local server: unary and server streaming over all three protocols, and client and bidirectional streaming over gRPC with HTTP/2. Read the schema back through reflection and generate from it.

### 7. Documentation

- [x] Write a README per package covering options, prerequisites and the runtime packages that generated code needs: `@bufbuild/protobuf`, `@connectrpc/connect`, a transport package and, when enabled, the reflection package.
- [x] Show local, Buf, remote and reflection inputs, plus a complete gRPC client and server. Explain why the existing `.proto` file must stay in version control for stable field numbers.

## Verification commands

Run from the repository root during implementation. Repeat the Nx and Vitest commands for each of the four projects.

```sh
devenv shell -- pnpm install
devenv shell -- pnpm exec nx show project protobuf
devenv shell -- pnpm exec nx run protobuf:typecheck
devenv shell -- pnpm exec vitest run --config packages/generators/protobuf/vitest.config.mts
devenv shell -- pnpm exec nx run protobuf:build
devenv shell -- git diff --check
```

The Buf registry test needs network access, so gate it behind an environment variable.

Completion requires passing checks in all four packages, loading each built package with both `import` and `require`, compilable generated TypeScript, working calls over all three protocols, and stable field numbers across `.proto` rewrites.
