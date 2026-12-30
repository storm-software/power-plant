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

import type { ConnectRouter, Transport } from "@connectrpc/connect";
import {
  connectNodeAdapter,
  createConnectTransport,
  createGrpcTransport,
  createGrpcWebTransport,
  Http2SessionManager
} from "@connectrpc/connect-node";
import type { GeneratedDocument } from "@power-plant/core";
import { execute } from "@power-plant/core";
import type { Options as InputOptions } from "@power-plant/protobuf-input";
import protobufInput from "@power-plant/protobuf-input";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Http2Server, ServerHttp2Session } from "node:http2";
import { createServer } from "node:http2";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Options } from "../src";
import generator from "../src";

type Documents = Record<string, GeneratedDocument>;

const library = fileURLToPath(
  new URL("../../../inputs/protobuf-input/tests/fixtures", import.meta.url)
);
const fixtures = fileURLToPath(new URL("./fixtures", import.meta.url));
const generated = fileURLToPath(new URL("./__generated__", import.meta.url));

let directory!: string;

async function generate(
  options: Options & InputOptions,
  cwd = library
): Promise<Documents> {
  return execute<ProtobufSchema, any, Documents>(
    {
      ...generator,
      input: protobufInput,
      output: (_spec, _options, documents) => documents
    } as never,
    { cwd, settings: { skipStorage: true }, ...options }
  );
}

async function write(documents: Documents, name: string): Promise<string> {
  const root = join(directory, name);
  for (const { path, chunks } of Object.values(documents)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), chunks![0]!.content!);
  }

  return root;
}

function typecheck(root: string, documents: Documents): string[] {
  const program = ts.createProgram(
    Object.keys(documents).map(path => join(root, path)),
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: []
    }
  );

  return ts
    .getPreEmitDiagnostics(program)
    .map(({ messageText }) =>
      ts.flattenDiagnosticMessageText(messageText, "\n")
    );
}

beforeAll(async () => {
  await mkdir(generated, { recursive: true });
  directory = await mkdtemp(join(generated, "grpc-"));
});

afterAll(async () => {
  await rm(directory, { recursive: true });
});

describe("grpc generator", () => {
  it("only adds a module for files with services", async () => {
    const documents = await generate({ inputPath: "library" });

    expect(Object.keys(documents).sort()).toEqual([
      "library/v1/common_pb.ts",
      "library/v1/library_connect.ts",
      "library/v1/library_pb.ts"
    ]);
  });

  it("handles several services and names that collide", async () => {
    const documents = await generate(
      { inputPath: "collisions.proto", importExtension: "ts" },
      fixtures
    );
    const root = await write(documents, "collisions");

    expect(documents["collisions_connect.ts"]?.chunks?.[0]?.content).toContain(
      'from "./collisions_pb.ts"'
    );
    expect(typecheck(root, documents)).toEqual([]);
  });

  it("fails without services", async () => {
    await expect(
      generate({ inputPath: "messages.proto" }, fixtures)
    ).rejects.toThrow(
      "requires at least one service, but none are defined in messages.proto"
    );
  });
});

describe("generated code", () => {
  const sessions = new Set<ServerHttp2Session>();
  let server!: Http2Server;
  let baseUrl!: string;
  let sessionManager!: Http2SessionManager;
  let documents!: Documents;
  let createClient!: (transport: Transport) => any;

  const book = (id: string) => ({ id, copies: { main: 1 } });

  beforeAll(async () => {
    documents = await generate({
      inputPath: "library",
      serverReflection: true
    });
    const root = await write(documents, "library");
    const [services, reflection] = await Promise.all([
      import(join(root, "library/v1/library_connect.ts")),
      import(join(root, "reflection.ts"))
    ]);
    createClient = services.createLibraryServiceClient;

    server = createServer(
      connectNodeAdapter({
        routes: (router: ConnectRouter) => {
          services.registerRoutes(router, {
            LibraryService: {
              getBook: (request: any) => book(request.id),
              async *listBooks(request: any) {
                yield book(`${request.id}-1`);
                yield book(`${request.id}-2`);
              },
              async addBooks(requests: AsyncIterable<any>) {
                let count = 0;
                for await (const _ of requests) {
                  count += 1;
                }

                return { count };
              },
              async *exchange(requests: AsyncIterable<any>) {
                for await (const request of requests) {
                  yield book(`${request.id}-returned`);
                }
              }
            }
          });
          reflection.registerReflection(router);
        }
      })
    );
    server.on("session", session => sessions.add(session));
    await new Promise<void>(resolve => {
      server.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    sessionManager = new Http2SessionManager(baseUrl);
  }, 30_000);

  afterAll(async () => {
    sessionManager?.abort();
    sessions.forEach(session => session.destroy());
    await new Promise(resolve => {
      server.close(resolve);
    });
  });

  const transports: Record<string, () => Transport> = {
    gRPC: () => createGrpcTransport({ baseUrl, sessionManager }),
    "gRPC-Web": () =>
      createGrpcWebTransport({ baseUrl, httpVersion: "2", sessionManager }),
    Connect: () =>
      createConnectTransport({ baseUrl, httpVersion: "2", sessionManager })
  };

  async function collect(messages: AsyncIterable<{ id: string }>) {
    const ids: string[] = [];
    for await (const { id } of messages) {
      ids.push(id);
    }

    return ids;
  }

  async function* books() {
    yield book("a");
    yield book("b");
  }

  it("type-checks", () => {
    expect(typecheck(join(directory, "library"), documents)).toEqual([]);
  });

  it.each(Object.keys(transports))(
    "supports unary and server streaming calls over %s",
    async name => {
      const client = createClient(transports[name]!());

      await expect(client.getBook({ id: "1" })).resolves.toMatchObject(
        book("1")
      );
      await expect(collect(client.listBooks({ id: "1" }))).resolves.toEqual([
        "1-1",
        "1-2"
      ]);
    }
  );

  it("supports client and bidirectional streaming over gRPC", async () => {
    const client = createClient(transports.gRPC!());

    await expect(client.addBooks(books())).resolves.toMatchObject({ count: 2 });
    await expect(collect(client.exchange(books()))).resolves.toEqual([
      "a-returned",
      "b-returned"
    ]);
  });

  it.each([undefined, ["library.v1.LibraryService"]])(
    "generates the same code through reflection of %s",
    async services => {
      const reflected = await generate({ server: { baseUrl, services } });

      // Comments are not available through reflection.
      const strip = (content = "") =>
        content.replace(/^\s*(?:\/\*\*[\s\S]*?\*\/|\/\/.*)\n/gm, "");
      expect(Object.keys(reflected).sort()).toEqual([
        "library/v1/common_pb.ts",
        "library/v1/library_connect.ts",
        "library/v1/library_pb.ts"
      ]);
      for (const [path, document] of Object.entries(reflected)) {
        expect(strip(document.chunks?.[0]?.content)).toBe(
          strip(documents[path]?.chunks?.[0]?.content)
        );
      }
    }
  );

  it("fails for an unknown service", async () => {
    await expect(
      generate({ server: { baseUrl, services: ["library.v1.Missing"] } })
    ).rejects.toThrow(/Failed to load Protocol Buffers definitions from http/);
  });
});
