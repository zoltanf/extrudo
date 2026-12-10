/**
 * Byte storage under slash-separated paths ("projects/<id>/document.json").
 * The project store keeps documents and thumbnails here: in OPFS in the
 * browser, in IndexedDB where OPFS isn't available, in memory in tests.
 */
export interface FileStore {
  /** The file's bytes, or `undefined` if there is no such file. */
  read(path: string): Promise<Uint8Array | undefined>;
  /** Writes a whole file, creating folders as needed. */
  write(path: string, data: Uint8Array): Promise<void>;
  /** Removes a file, or a folder and everything in it. Missing paths are fine. */
  remove(path: string): Promise<void>;
  /**
   * Every file under `prefix` (a folder), as full paths, sorted; empty when
   * there is no such folder. Used to list a project's attachments for garbage
   * collection (ADR-0061 §2).
   */
  list(prefix: string): Promise<string[]>;
}

/**
 * Thrown by a write of a store whose page stopped writing (its `writes()`
 * says false): a page gone into the back/forward cache (ADR-0170).
 */
export class WritesStoppedError extends Error {
  constructor() {
    super('This page no longer writes anything.');
    this.name = 'WritesStoppedError';
  }
}

const always = () => true;

/**
 * `files` that writes and removes nothing once `writes()` says false: each
 * call throws `WritesStoppedError` then. Reading and listing go on.
 */
export function fencedFiles(files: FileStore, writes: () => boolean): FileStore {
  return {
    read: (path) => files.read(path),
    list: (prefix) => files.list(prefix),
    async write(path, data) {
      if (!writes()) throw new WritesStoppedError();
      return files.write(path, data);
    },
    async remove(path) {
      if (!writes()) throw new WritesStoppedError();
      return files.remove(path);
    },
  };
}

/** In-memory files, for tests and Node. */
export function memoryFiles(): FileStore & { paths(): string[] } {
  const files = new Map<string, Uint8Array>();
  return {
    async read(path) {
      const data = files.get(path);
      return data ? data.slice() : undefined;
    },
    async write(path, data) {
      files.set(path, data.slice());
    },
    async remove(path) {
      for (const key of [...files.keys()]) {
        if (key === path || key.startsWith(`${path}/`)) files.delete(key);
      }
    },
    async list(prefix) {
      return [...files.keys()].filter((key) => key.startsWith(`${prefix}/`)).sort();
    },
    paths: () => [...files.keys()].sort(),
  };
}

const isNotFound = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === 'NotFoundError' || error.name === 'TypeMismatchError');

/**
 * Files in the Origin Private File System. `createWritable` writes to a swap
 * file and replaces the original on `close()`, so a crash mid-write leaves
 * the old file intact.
 */
export function opfsFiles(
  root: FileSystemDirectoryHandle,
  writes: () => boolean = always,
): FileStore {
  const split = (path: string) => {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop();
    if (!name) throw new Error(`Bad path: ${path}`);
    return { folders: parts, name };
  };
  const folder = async (parts: string[], create: boolean) => {
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
    return dir;
  };
  return {
    async read(path) {
      const { folders, name } = split(path);
      try {
        const handle = await (await folder(folders, false)).getFileHandle(name);
        return new Uint8Array(await (await handle.getFile()).arrayBuffer());
      } catch (error) {
        if (isNotFound(error)) return undefined;
        throw error;
      }
    },
    async write(path, data) {
      const { folders, name } = split(path);
      // Before the handle: making it creates the folders and the file.
      if (!writes()) throw new WritesStoppedError();
      const parent = await folder(folders, true);
      if (!writes()) throw new WritesStoppedError();
      const handle = await parent.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(data as Uint8Array<ArrayBuffer>);
        // What is written lands only on `close`: a write the page stopped
        // meanwhile (it was frozen half-way, `writes` said false) never lands.
        if (!writes()) throw new WritesStoppedError();
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
    },
    async remove(path) {
      const { folders, name } = split(path);
      try {
        await (await folder(folders, false)).removeEntry(name, { recursive: true });
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    },
    async list(prefix) {
      const out: string[] = [];
      const walk = async (dir: FileSystemDirectoryHandle, path: string): Promise<void> => {
        for await (const [name, handle] of dir.entries()) {
          const full = path ? `${path}/${name}` : name;
          if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, full);
          else out.push(full);
        }
      };
      const parts = prefix.split('/').filter(Boolean);
      try {
        await walk(await folder(parts, false), parts.join('/'));
      } catch (error) {
        if (isNotFound(error)) return [];
        throw error;
      }
      return out.sort();
    },
  };
}
