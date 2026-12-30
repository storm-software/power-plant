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

import type { FileSystemInterface } from "@stryke/types/fs";
import { EventEmitter } from "node:events";
import type { FSWatcher, PathLike } from "node:fs";
import * as nodeFs from "node:fs";
import { callbackify } from "node:util";
import type { Storage } from "unstorage";
import { createFsError, normalizeKey } from "./helpers";
import { createStoragePromises } from "./promises";

function bindCallback<T extends (...args: never[]) => Promise<unknown>>(
  fn: T
): FileSystemInterface[keyof FileSystemInterface] {
  const callback = callbackify(
    fn
  ) as unknown as FileSystemInterface[keyof FileSystemInterface] & {
    __promisify__?: T;
  };
  callback.__promisify__ = fn;
  return callback;
}

function createNoopAsync(): () => Promise<void> {
  return async () => undefined;
}

// TODO: Remove the synchronous methods and return a type without them. Schema extraction passes this file system to `resolveSafe` in `../extract`, so make sure it does not depend on them first.
const unsupportedSyncMethods = Object.fromEntries(
  Object.keys(nodeFs)
    .filter(name => name.endsWith("Sync"))
    .map(name => [
      name,
      () => {
        throw createFsError(
          "ENOSYS",
          name,
          undefined,
          `"${name}" is not supported, because a storage can only be accessed asynchronously. Use an asynchronous method instead.`
        );
      }
    ])
);

export function mapStorageToFileSystem(storage: Storage): FileSystemInterface {
  const core = createStoragePromises(storage);
  const { promises } = core;

  const globAsync = async (
    ...args: Parameters<typeof promises.glob>
  ): Promise<string[]> => {
    const iterator = promises.glob(...args) as AsyncIterableIterator<
      string | { absolute: string }
    >;
    const results: string[] = [];
    for await (const entry of iterator) {
      results.push(
        typeof entry === "string"
          ? entry
          : "absolute" in entry
            ? String(entry.absolute)
            : String(entry)
      );
    }
    return results;
  };

  const watchEmitter = (path: PathLike): FSWatcher => {
    const watcher = new EventEmitter() as FSWatcher;
    void storage
      .watch((event, key) => {
        const normalized = normalizeKey(path);
        if (key === normalized || key.startsWith(`${normalized}/`)) {
          watcher.emit("change", event, key);
        }
      })
      .then(unwatch => {
        watcher.on("close", () => {
          void unwatch();
        });
      });
    return watcher;
  };

  const fileSystem = {
    promises,

    access: bindCallback(promises.access),
    appendFile: bindCallback(promises.appendFile),
    chmod: bindCallback(promises.chmod),
    chown: bindCallback(promises.chown),
    close: bindCallback(core.closeFd),
    copyFile: bindCallback(promises.copyFile),
    cp: bindCallback(promises.cp),
    createReadStream: core.createReadStream,
    createWriteStream: core.createWriteStream,
    exists: ((path: PathLike, callback: (exists: boolean) => void) => {
      promises
        .access(path)
        .then(() => callback(true))
        .catch(() => callback(false));
    }) as FileSystemInterface["exists"],
    fchmod: bindCallback(createNoopAsync()),
    fchown: bindCallback(createNoopAsync()),
    fdatasync: bindCallback(createNoopAsync()),
    fstat: bindCallback(core.fstatFd),
    fsync: bindCallback(createNoopAsync()),
    ftruncate: bindCallback(core.ftruncateFd),
    futimes: bindCallback(core.futimesFd),
    glob: bindCallback(globAsync),
    lchmod: bindCallback(promises.lchmod),
    lchown: bindCallback(promises.lchown),
    lutimes: bindCallback(promises.lutimes),
    link: bindCallback(promises.link),
    lstat: bindCallback(promises.lstat),
    mkdir: bindCallback(promises.mkdir),
    mkdtemp: bindCallback(promises.mkdtemp),
    open: bindCallback(core.openFd),
    openAsBlob: bindCallback(async (path: PathLike) => {
      const content = await promises.readFile(path);

      return new Blob([content]);
    }),
    opendir: bindCallback(promises.opendir),
    read: bindCallback(core.readFd),
    readdir: bindCallback(promises.readdir),
    readFile: bindCallback(promises.readFile),
    readlink: bindCallback(promises.readlink),
    readv: bindCallback(core.readvFd),
    realpath: bindCallback(promises.realpath),
    rename: bindCallback(promises.rename),
    rmdir: bindCallback(promises.rmdir),
    rm: bindCallback(promises.rm),
    stat: bindCallback(promises.stat),
    statfs: bindCallback(promises.statfs),
    symlink: bindCallback(promises.symlink),
    truncate: bindCallback(promises.truncate),
    unlink: bindCallback(promises.unlink),
    unwatchFile: nodeFs.unwatchFile,
    utimes: bindCallback(promises.utimes),
    watch: ((path: PathLike, options?: unknown, listener?: unknown) => {
      const watcher = watchEmitter(path);
      const attachListener = (handler: (...args: unknown[]) => void) => {
        watcher.on("change", handler);
      };
      if (typeof options === "function") {
        attachListener(options as (...args: unknown[]) => void);
        return watcher;
      }
      if (typeof listener === "function") {
        attachListener(listener as (...args: unknown[]) => void);
      } else if (
        options &&
        typeof options === "object" &&
        "listener" in options &&
        typeof (options as { listener?: unknown }).listener === "function"
      ) {
        attachListener(
          (options as { listener: (...args: unknown[]) => void }).listener
        );
      }
      return watcher;
    }) as FileSystemInterface["watch"],
    watchFile: nodeFs.watchFile,
    write: bindCallback(core.writeFd),
    writeFile: bindCallback(promises.writeFile),
    writev: bindCallback(core.writevFd),

    ...unsupportedSyncMethods
  };

  return fileSystem as unknown as FileSystemInterface;
}

export { normalizeKey } from "./helpers";
export { createStoragePromises } from "./promises";
