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
import { createRequire } from "node:module";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import type { Build } from "../src";
import { render } from "../src";
import { buildUser, User } from "./fixtures/user";

const greet: Build<string> = (spec, module, Codegen) => {
  const name = module.declare("greeting");
  module.define(
    name,
    [Codegen.code`export const ${name} = ${Codegen.literal(spec)}`],
    []
  );
};

/** Type checks a printed module in memory and returns its exports. */
function compile(source: string): Record<string, any> {
  const fileName = join(import.meta.dirname, "generated.ts");
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.Node20,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    skipLibCheck: true,
    types: []
  };

  const host = ts.createCompilerHost(options);
  const { fileExists, getSourceFile, readFile } = host;
  host.fileExists = path => path === fileName || fileExists(path);
  host.readFile = path => (path === fileName ? source : readFile(path));
  host.getSourceFile = (path, languageVersion, ...rest) =>
    path === fileName
      ? ts.createSourceFile(path, source, languageVersion)
      : getSourceFile(path, languageVersion, ...rest);

  const program = ts.createProgram([fileName], options, host);
  expect(
    ts
      .getPreEmitDiagnostics(program)
      .map(({ messageText }) =>
        ts.flattenDiagnosticMessageText(messageText, "\n")
      )
  ).toEqual([]);

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { ...options, module: ts.ModuleKind.CommonJS }
  });
  const exports = {};
  // eslint-disable-next-line no-new-func
  new Function("require", "exports", outputText)(
    createRequire(import.meta.url),
    exports
  );

  return exports;
}

describe("render", () => {
  it("prints the greeting", async () => {
    await expect(render("Hello", greet)).resolves.toBe(
      'export const greeting = "Hello"\n'
    );
  });

  it("escapes quotes and newlines", async () => {
    await expect(render('Say "hi"\nthen `${leave}`', greet)).resolves.toBe(
      'export const greeting = "Say \\"hi\\"\\nthen `${leave}`"\n'
    );
  });

  it("renames colliding imports", async () => {
    await expect(
      render(undefined, (_, module, Codegen) => {
        const a = Codegen.importNamed("a", "thing");
        const b = Codegen.importNamed("b", "thing");
        const name = module.declare("things");
        module.define(
          name,
          [Codegen.code`export const ${name} = [${a}, ${b}]`],
          []
        );
      })
    ).resolves.toBe(
      'import { thing } from "a"\nimport { thing as thing1 } from "b"\n\nexport const things = [thing, thing1]\n'
    );
  });

  it("prints dependencies first", async () => {
    await expect(
      render(undefined, (_, module, Codegen) => {
        const total = module.declare("total");
        const base = module.declare("base");
        module.define(
          total,
          [Codegen.code`export const ${total} = ${base} + 1`],
          [base]
        );
        module.define(base, [Codegen.code`const ${base} = 1`], []);
      })
    ).resolves.toBe("const base = 1\n\nexport const total = base + 1\n");
  });

  it("awaits the callback and isolates concurrent calls", async () => {
    const started: string[] = [];
    let release!: () => void;
    const released = new Promise<void>(resolve => {
      release = resolve;
    });
    const build: Build<string> = async (spec, module, Codegen) => {
      started.push(spec);
      await released;
      await greet(spec, module, Codegen);
    };

    const results = Promise.all([render("one", build), render("two", build)]);
    expect(started).toEqual(["one", "two"]);
    release();

    await expect(results).resolves.toEqual([
      'export const greeting = "one"\n',
      'export const greeting = "two"\n'
    ]);
  });

  it("passes callback errors through unchanged", async () => {
    const error = new Error("Build failed", { cause: new Error("Root cause") });

    await expect(
      render(undefined, () => {
        throw error;
      })
    ).rejects.toBe(error);
    await expect(
      render(undefined, async () => Promise.reject(error))
    ).rejects.toBe(error);
  });

  it("generates a working Effect Schema module", async () => {
    const source = await render(User, buildUser);
    await expect(render(User, buildUser)).resolves.toBe(source);

    const decode = Schema.decodeUnknownSync(compile(source).userSchema);
    const user = { name: "Ada", age: 36, address: { city: "London" } };

    expect(decode(user)).toEqual(user);
    expect(() => decode({ ...user, age: "36" })).toThrow();
    expect(() => decode({ ...user, address: { city: "" } })).toThrow();
  }, 60_000);
});
