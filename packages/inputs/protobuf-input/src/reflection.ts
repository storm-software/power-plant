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

import { create } from "@bufbuild/protobuf";
import type { FileDescriptorProto } from "@bufbuild/protobuf/wkt";
import { CodeGeneratorRequestSchema } from "@bufbuild/protobuf/wkt";
import type { ProtobufSchema } from "@power-plant/protobuf-schema";
import type { ServerOptions } from "./types";

/**
 * Reads the definitions of a running server through gRPC server reflection.
 *
 * @remarks
 * Imported files are requested along with the services, because the server is the only source of their definitions. The well-known types are the exception, as every runtime includes them.
 *
 * @see https://grpc.io/docs/guides/reflection/
 *
 * @param options - The server and the services to read.
 * @returns The compiled definitions.
 */
export async function readReflection(
  options: ServerOptions
): Promise<ProtobufSchema> {
  // These packages are only needed for reflection, and one of them can not be loaded with `require` on older Node.js versions.
  const [
    { createGrpcTransport, Http2SessionManager },
    { ServerReflectionClient }
  ] = await Promise.all([
    import("@connectrpc/connect-node"),
    import("@lambdalisue/connectrpc-grpcreflect/client")
  ]);

  const { baseUrl } = options;
  const sessionManager = new Http2SessionManager(baseUrl);
  const client = new ServerReflectionClient(
    createGrpcTransport({ baseUrl, sessionManager })
  );

  try {
    const services = options.services?.length
      ? options.services
      : (await client.listServices()).filter(
          service => !service.startsWith("grpc.reflection.")
        );
    if (services.length === 0) {
      throw new Error("The server does not list any services.");
    }

    const files = new Map<string, FileDescriptorProto>();
    const seen = new Set<string>();
    const collect = async (file: FileDescriptorProto): Promise<void> => {
      if (seen.has(file.name)) {
        return;
      }

      seen.add(file.name);
      for (const name of file.dependency) {
        if (!seen.has(name)) {
          await collect(await client.getFileByFilename(name));
        }
      }

      // Added last, so each file is placed after the files it imports.
      files.set(file.name, file);
    };

    for (const service of services) {
      await collect(await client.getFileContainingSymbol(service));
    }

    return create(CodeGeneratorRequestSchema, {
      fileToGenerate: [...files.keys()].filter(
        name => !name.startsWith("google/protobuf/")
      ),
      protoFile: [...files.values()]
    });
  } finally {
    await client.close();
    sessionManager.abort();
  }
}
