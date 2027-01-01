import { FS } from "bucket";
import { describe } from "../boot/shape";

// Subset of the `bucket` library's FileInfo: file metadata used to build cheap
// cache validators (ETag / Last-Modified) without reading the bytes. `info()`
// resolves to null when the file doesn't exist, so these are always real.
export type FileInfo = {
  size: number;
  type: string | null;
  modified: Date;
};

// Mirrors the `bucket` library's BucketFile: a handle to a single object.
// Every method that does I/O takes one, so an abandoned request stops reading
export type ReadOptions = { signal?: AbortSignal };

export type BucketFile = {
  // The file's key within the bucket, like "avatars/me.jpg". Not a filesystem
  // path, so it reads the same whether the bucket is local or in the cloud.
  readonly path: string;
  // Just the filename, with no folder
  readonly name: string;
  // The file's MIME type, when the bucket knows it (like Blob/File.type).
  readonly type?: string;
  exists(opts?: ReadOptions): Promise<boolean>;
  // Optional: metadata in one call, or null when the file doesn't exist.
  // `bucket` files provide it; used for conditional-request caching of assets.
  info?(opts?: ReadOptions): Promise<FileInfo | null>;
  // Resolves to the written file in `bucket`, but an adapter of your own may
  // resolve to anything: nothing here reads it.
  write(
    content: string | Buffer | ReadableStream,
    options?: { type?: string } & ReadOptions,
  ): Promise<unknown>;
  stream(opts?: ReadOptions): ReadableStream;
  // Optional: a read-only view of the byte range `[start, end)` (end exclusive
  // and optional, like Blob.slice), whose stream()/bytes() read just that range.
  // Used to answer HTTP Range requests for static assets.
  slice?(start: number, end?: number): BucketFile;
  bytes(opts?: ReadOptions): Promise<Uint8Array>;
  // Optional: without it, the files of a refused request stay in the bucket.
  delete?(opts?: ReadOptions): Promise<unknown>;
};

// Mirrors the `bucket` library's IBucket. The framework only ever needs
// `file(name)`; `folder(prefix)` is an optional convenience for user handlers
// that want to scope storage (e.g. per-request folders), so it's not required
// of a backend the framework is handed.
export type Bucket = {
  file(name: string): BucketFile;
  // Writes under a name of the bucket's choosing, with the extension taken
  // from `type`, and resolves to the stored file. Optional: a bucket without
  // it gets a name picked for it and the write goes through file().write().
  create?(
    content: string | Buffer | ReadableStream,
    options?: { type?: string } & ReadOptions,
  ): Promise<BucketFile>;
  folder?(prefix: string): Bucket;
};

// Recognized by shape, not class, so any bucket implementation matches. Kept
// next to the type so the guard and BucketFile cannot silently diverge.
export const isBucketFile = (value: any): value is BucketFile =>
  Boolean(value) &&
  typeof value.stream === "function" &&
  typeof value.bytes === "function" &&
  typeof value.exists === "function" &&
  typeof value.name === "string";

// Where the files of our own folders are on disk, which `bucket` does not say
const paths = new WeakMap<BucketFile, string>();

function folder(root: string): Bucket {
  const bucket = FS(root) as Bucket;
  if (typeof Bun === "undefined") return bucket;
  const base = Bun.fileURLToPath(Bun.pathToFileURL(root));
  const open = bucket.file.bind(bucket);
  bucket.file = (name) => {
    const file = open(name);
    paths.set(file, `${base}/${file.path}`);
    return file;
  };
  return bucket;
}

// Bun only sends the length of its own file streams, and drops any other
export function bunStream(
  file: BucketFile,
  start: number,
  end: number,
): ReadableStream | undefined {
  const path = paths.get(file);
  return path ? Bun.file(path).slice(start, end).stream() : undefined;
}

// Normalize the `public` / `uploads` option into a canonical Bucket:
// a string path becomes a local-filesystem bucket, and any object exposing
// `file()` (a `bucket` instance, or your own adapter) is used as-is.
//
// FS is the provider a path resolves to; the others are only reachable through
// a bucket instance the app built itself.
export default function bucket(
  root?: string | Bucket,
  option = "bucket",
): Bucket | undefined {
  if (!root) return;
  if (typeof root === "string") return folder(root);
  if (typeof (root as Bucket).file === "function") return root as Bucket;
  throw new Error(
    `\`${option}\` must be a folder path or a bucket, got ${describe(root)}.`,
  );
}
