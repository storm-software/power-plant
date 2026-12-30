<!-- START header -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->


<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://public.storm-cdn.com/power-plant/media/banner-1280x427-dark.gif">
  <source media="(prefers-color-scheme: light)" srcset="https://public.storm-cdn.com/power-plant/media/banner-1280x427-light.gif">
<img src="https://public.storm-cdn.com/power-plant/media/banner-1280x427-dark.gif" width="100%" alt="Power Plant" />
</picture>
</div>
<br />

<div align="center">
<b>
<a href="https://stormsoftware.com" target="_blank">Website</a>  •
<a href="https://github.com/storm-software/power-plant" target="_blank">GitHub</a>  •
<a href="https://discord.gg/MQ6YVzakM5">Discord</a>  •  <a href="https://docs.stormsoftware.com/projects/power-plant/" target="_blank">Docs</a>  •  <a href="https://stormsoftware.com/contact" target="_blank">Contact</a>  •
<a href="https://github.com/storm-software/power-plant/issues/new?assignees=&labels=bug&template=bug-report.yml&title=Bug Report%3A+">Report a Bug</a>
</b>
</div>

<br />

**☢️ Power Plant** is a collection of TypeScript packages and stand-alone developer tools that center on a single, simple concept: **generate anything from a specification**. The goal of Power Plant is to make it easy for developers to generate code, documentation, and other artifacts from a specification, without having to write any boilerplate code themselves.

In the background, Power Plant will also gather metadata about the repository and provide it to LLMs and various other tools. **This allows our favorite AI models to understand more than just the source code, but also its context, the reason why it exists, and its intended usage.**

The Power Plant monorepo is a collection of packages that are designed to work together, but in many cases can also be used independently.

<br />

<h3 align="center">💻 Visit <a href="https://stormsoftware.com" target="_blank">stormsoftware.com</a> to stay up to date with this developer</h3><br />

[![Version](https://img.shields.io/badge/version-0.0.1-1fb2a6.svg?style=for-the-badge&color=1fb2a6)](https://docs.stormsoftware.com/projects/power-plant)&nbsp;[![Commitizen friendly](https://img.shields.io/badge/commitizen-friendly-brightgreen.svg?style=for-the-badge&logo=commitlint&color=1fb2a6)](http://commitizen.github.io/cz-cli/)&nbsp;![semantic-release](https://img.shields.io/badge/%20%20%F0%9F%93%A6%F0%9F%9A%80-semantic--release-e10079.svg?style=for-the-badge&color=1fb2a6)&nbsp;![GitHub Workflow Status (with event)](https://img.shields.io/github/actions/workflow/status/storm-software/power-plant/release.yml?style=for-the-badge&logo=github-actions&color=1fb2a6)

<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->

> [!IMPORTANT] 
> This repository, and the apps, libraries, and tools contained within, is still in it's initial development phase. As a result, bugs and issues are expected with it's usage. When the main development phase completes, a proper release will be performed, the packages will be available through NPM (and other distributions), and this message will be removed. However, in the meantime, please feel free to report any issues you may come across.

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<div align="center">
<a href="https://github.com/storm-software/power-plant" target="_blank">
<b>Be sure to ⭐ this repository on GitHub so you can keep up to date on any daily progress!</b>
</a>
</div>

<br />

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- END header -->

# Power Plant - Protocol Buffers Generator

A Power Plant generator that compiles [Protocol Buffers](https://protobuf.dev) definitions to TypeScript with [Protobuf-ES](https://github.com/bufbuild/protobuf-es), and to other languages with `protoc`.

This package also contains a second generator, `@power-plant/protobuf/proto`, that [writes `.proto` files](#writing-proto-files) from schemas.

## Installing

Using [pnpm](http://pnpm.io):

```bash
pnpm add -D @power-plant/protobuf @power-plant/protobuf-input @power-plant/protobuf-schema @power-plant/core @power-plant/unstorage-output
```

<details>
  <summary>Using npm</summary>

```bash
npm install -D @power-plant/protobuf @power-plant/protobuf-input @power-plant/protobuf-schema @power-plant/core @power-plant/unstorage-output
```

</details>

<details>
  <summary>Using yarn</summary>

```bash
yarn add -D @power-plant/protobuf @power-plant/protobuf-input @power-plant/protobuf-schema @power-plant/core @power-plant/unstorage-output
```

</details>

The generated code imports `@bufbuild/protobuf`, so add it to your dependencies. Use the same version as `@bufbuild/protoc-gen-es`, which this package installs:

```bash
pnpm add @bufbuild/protobuf
```

## Usage

```ts
import { execute } from "@power-plant/core";
import protobuf, { type Options } from "@power-plant/protobuf";
import input, {
  type Options as InputOptions
} from "@power-plant/protobuf-input";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";

const options: Options & InputOptions & { outputPath: string } = {
  inputPath: "proto",
  importPaths: ["proto"],
  outputPath: "src/gen"
};

await execute<ProtobufSchema, typeof options>({ ...protobuf, input }, options);
```

See `@power-plant/protobuf-input` for the sources that can be read, and for how to install `protoc`.

### Options

These are the [options of `protoc-gen-es`](https://github.com/bufbuild/protobuf-es/tree/main/packages/protoc-gen-es#plugin-options):

- `target`: `"ts"` (default), `"js"`, `"dts"`, or a list of them. Use `false` to only generate the `protoc` outputs.
- `importExtension`: `"none"` (default), `"js"` or `"ts"`.
- `jsImportStyle`: `"module"` (default) or `"legacy_commonjs"`.
- `jsonTypes`, `validTypes`, `erasableSyntax`, `keepEmptyFiles`, `tsNocheck`, `elidePluginVersion`, `mapImports` and `rewriteImports`.

### Other languages

Set `protoc` to run its built-in outputs or other compiler plugins. This needs `protoc` to be installed, even when Buf reads the input.

```ts
const options = {
  protoc: {
    outputs: { python: "", go: "paths=source_relative" },
    plugins: { go: "./bin/protoc-gen-go" }
  }
};
```

`outputs` maps the name of each output to its options, and `plugins` maps output names to executables. Only text files are generated. Other files, such as `.jar` archives, are skipped with a warning.

## Writing `.proto` files

`@power-plant/protobuf/proto` writes a `.proto` file from a JSON Schema, or from a Zod, Valibot or Effect schema.

```ts
import { execute } from "@power-plant/core";
import proto from "@power-plant/protobuf/proto";
import * as z from "zod";

const User = z.object({
  id: z.string(),
  displayName: z.string().optional(),
  status: z.enum(["active", "suspended"])
});

await execute(
  { ...proto, input: { input: () => User as any } },
  { package: "acme.v1", message: "User", outputFile: "acme/v1/user.proto" }
);
```

This writes the following file:

```proto
syntax = "proto3";

package acme.v1;

message User {
  enum Status {
    STATUS_UNSPECIFIED = 0;
    STATUS_ACTIVE = 1;
    STATUS_SUSPENDED = 2;
  }

  string id = 1;
  optional string display_name = 2;
  Status status = 3;
}
```

- `package`: The package of the file.
- `message`: The name of the root message. Defaults to the title of the schema.
- `outputFile`: The path of the file, relative to the output directory. Defaults to `schema.proto`.
- `compiler` and `protocPath`: How to read the existing file. These are the same as in `@power-plant/protobuf-input`.

### Stable field numbers

Field numbers identify values in encoded data, so changing one breaks existing clients and stored messages. **Keep the generated `.proto` file in version control.** The generator reads the numbers from it each time, and would start again from 1 without it.

- A number set with `x-protobuf-number` comes first, such as `z.string().meta({ "x-protobuf-number": 4 })`.
- Other fields keep the number they have in the existing file. New fields get the next unused number.
- The number and name of a removed field become `reserved`. A field that is added back gets a new number, because the file does not record which number it had.
- Changing the type of a field is an error. Rename the property to give it a new number.
- The generator stops when the existing file does not compile, or contains services, extensions or imports, which it would remove. Keep those in another file.

Enum values follow the same rules.

### Conversion

- Integers become `int64` and numbers become `double`, unless a `format` such as `uint32` or `float` is set. `z.int32()` and `z.uint32()` are recognized as well.
- Strings with the `byte`, `binary` or `base64` format become `bytes`.
- Optional and nullable values both become `optional`.
- Unions of objects become `oneof`. Each variant needs a name, from a definition, a `title`, or a property with a constant string.
- Tuples, unions of different types, nested arrays and records, and values of any type can not be expressed. They fail with the path of the schema.

## Building

Run `nx build protobuf` to build the library.

## Running unit tests

Run `nx test protobuf` to execute the unit tests via [Vitest](https://vitest.dev/).

<!-- START footer -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->


## Storm Workspaces

Storm workspaces are built using
<a href="https://nx.dev/" target="_blank">Nx</a>, a set of extensible dev tools
for monorepos, which helps you develop like Google, Facebook, and Microsoft.
Building on top of Nx, the Open System provides a set of tools and patterns that
help you scale your monorepo to many teams while keeping the codebase
maintainable.

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>

## Roadmap

See the [open issues](https://github.com/storm-software/power-plant/issues) for
a list of proposed features (and known issues).

- [Top Feature Requests](https://github.com/storm-software/power-plant/issues?q=label%3Aenhancement+is%3Aopen+sort%3Areactions-%2B1-desc)
  (Add your votes using the 👍 reaction)
- [Top Bugs](https://github.com/storm-software/power-plant/issues?q=is%3Aissue+is%3Aopen+label%3Abug+sort%3Areactions-%2B1-desc)
  (Add your votes using the 👍 reaction)
- [Newest Bugs](https://github.com/storm-software/power-plant/issues?q=is%3Aopen+is%3Aissue+label%3Abug)

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>

## Support

Reach out to the maintainer at one of the following places:

- [Contact](https://stormsoftware.com/contact)
- [GitHub discussions](https://github.com/storm-software/power-plant/discussions)
- <support@stormsoftware.com>

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>

## License

This project is licensed under the **Apache License 2.0**. Feel free to edit and
distribute this template as you like.

See [LICENSE](LICENSE) for more information.

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>

## Changelog

This project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Every release, along
with the migration instructions, is documented in the [CHANGELOG](CHANGELOG.md)
file

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>

## Contributing

First off, thanks for taking the time to contribute! Contributions are what
makes the open-source community such an amazing place to learn, inspire, and
create. Any contributions you make will benefit everybody else and are **greatly
appreciated**.

Please try to create bug reports that are:

- _Reproducible._ Include steps to reproduce the problem.
- _Specific._ Include as much detail as possible: which version, what
  environment, etc.
- _Unique._ Do not duplicate existing opened issues.
- _Scoped to a Single Bug._ One bug per report.

Please adhere to this project's [code of conduct](.github/CODE_OF_CONDUCT.md).

You can use
[markdownlint-cli](https://github.com/storm-software/power-plant/markdownlint-cli)
to check for common markdown style inconsistency.

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>

## Contributors

Thanks goes to these wonderful people
([emoji key](https://allcontributors.org/docs/en/emoji-key)):

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->

<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="http://www.sullypat.com/"><img src="https://avatars.githubusercontent.com/u/99053093?v=4?s=100" width="100px;" alt="Patrick Sullivan"/><br /><sub><b>Patrick Sullivan</b></sub></a><br /><a href="#design-sullivanpj" title="Design">🎨</a> <a href="https://github.com/storm-software/power-plant/commits?author=sullivanpj" title="Code">💻</a> <a href="#tool-sullivanpj" title="Tools">🔧</a> <a href="https://github.com/storm-software/power-plant/commits?author=sullivanpj" title="Documentation">📖</a> <a href="https://github.com/storm-software/power-plant/commits?author=sullivanpj" title="Tests">⚠️</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://tylerbenning.com/"><img src="https://avatars.githubusercontent.com/u/7265547?v=4?s=100" width="100px;" alt="Tyler Benning"/><br /><sub><b>Tyler Benning</b></sub></a><br /><a href="#design-tbenning" title="Design">🎨</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://stormsoftware.com"><img src="https://avatars.githubusercontent.com/u/149802440?v=4?s=100" width="100px;" alt="Stormie"/><br /><sub><b>Stormie</b></sub></a><br /><a href="#maintenance-stormie-bot" title="Maintenance">🚧</a></td>
    </tr>
  </tbody>
  <tfoot>
    <tr>
      <td align="center" size="13px" colspan="7">
        <img src="https://raw.githubusercontent.com/all-contributors/all-contributors-cli/1b8533af435da9854653492b1327a23a4dbd0a10/assets/logo-small.svg" alt="All Contributors">
          <a href="https://all-contributors.js.org/docs/en/bot/usage">Add your contributions</a>
        </img>
      </td>
    </tr>
  </tfoot>
</table>

<!-- ALL-CONTRIBUTORS-LIST:END -->

This project follows the
[all-contributors](https://github.com/all-contributors/all-contributors)
specification. Contributions of any kind welcome!

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>
<br />

<hr />
<br />

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://public.storm-cdn.com/storm-software/media/banner-1280x320-dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="https://public.storm-cdn.com/storm-software/media/banner-1280x320-light.webp">
<img src="https://public.storm-cdn.com/storm-software/media/banner-1280x320-dark.webp" width="100%" alt="Storm Software" />
</picture>
</div>
<br />

<div align="center">
<a href="https://stormsoftware.com" target="_blank">Website</a>  •  <a href="https://stormsoftware.com/contact" target="_blank">Contact</a>  •  <a href="https://linkedin.com/in/patrick-sullivan-865526b0" target="_blank">LinkedIn</a>  •  <a href="https://medium.com/@pat.joseph.sullivan" target="_blank">Medium</a>  •  <a href="https://github.com/storm-software" target="_blank">GitHub</a>  •  <a href="https://keybase.io/sullivanp" target="_blank">OpenPGP Key</a>
</div>

<div align="center">
<b>Fingerprint:</b> 1BD2 7192 7770 2549 F4C9 F238 E6AD C420 DA5C 4C2D
</div>
<br />

Storm Software is an open source software development organization and creator
of Acidic, StormStack and StormCloud.

Our mission is to make software development more accessible. Our ideal future is
one where anyone can create software without years of prior development
experience serving as a barrier to entry. We hope to achieve this via LLMs,
Generative AI, and intuitive, high-level data modeling/programming languages.

Join us on [Discord](https://discord.gg/MQ6YVzakM5) to chat with the team,
receive release notifications, ask questions, and get involved.

If this sounds interesting, and you would like to help us in creating the next
generation of development tools, please reach out on our
[website](https://stormsoftware.com/contact) or join our
[Slack channel](https://join.slack.com/t/storm-software/shared_invite/zt-2gsmk04hs-i6yhK_r6urq0dkZYAwq2pA)!

<br />

<div align="center"><a href="https://stormsoftware.com" target="_blank"><picture><source media="(prefers-color-scheme: dark)" srcset="https://public.storm-cdn.com/storm-software/icons/circle-dark.webp"><source media="(prefers-color-scheme: light)" srcset="https://public.storm-cdn.com/storm-software/icons/circle-light.webp"><img src="https://public.storm-cdn.com/storm-software/icons/circle-dark.webp" width="200px" alt="Storm Software" /></picture></a></div>
<br />
<div align="center"><a href="https://stormsoftware.com" target="_blank"><picture><source media="(prefers-color-scheme: dark)" srcset="https://public.storm-cdn.com/misc/text/visit-us-dark.png"><source media="(prefers-color-scheme: light)" srcset="https://public.storm-cdn.com/misc/text/visit-us-light.png"><img src="https://public.storm-cdn.com/misc/text/visit-us-dark.png" height="90px" alt="Visit us at stormsoftware.com" /></picture></a></div>
<br />

<div align="right">[ <a href="#table-of-contents">Back to top ▲</a> ]</div>
<br />
<br />


<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- END footer -->
