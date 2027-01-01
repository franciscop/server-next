// A cheap, deterministic strong ETag for a chunk of bytes: FNV-1a over the
// bytes, plus their length. Non-cryptographic is fine here; it only needs to
// change when the bytes change. Zero-dep, so it works on every runtime.
export default function etag(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return `"${bytes.length.toString(16)}-${(h >>> 0).toString(16)}"`;
}

// Responses whose ETag file() added, which `security.etag` can turn off: file()
// cannot see the options, and one set by the route must stay
export const fileTagged = new WeakSet<Response>();

// Responses whose whole body is already in memory, so hashing it costs little. A
// `content-length` does not mean that: a fetch() of a large file has one too
export const buffered = new WeakSet<Response>();

// A strong ETag for a file without reading it. The path is part of it, since
// two files can share a size and a date (many builds set one date for all).
export function fileTag(path: string, size: number, modified?: Date): string {
  const name = etag(new TextEncoder().encode(path)).slice(1, -1);
  const stamp = (modified?.getTime() ?? 0).toString(16);
  return `"${size.toString(16)}-${stamp}-${name}"`;
}

// Whether `If-None-Match` names this ETag. A proxy that compresses adds `W/`,
// which does not matter here.
export function hasTag(known: string | string[] = "", tag: string): boolean {
  const bare = (value: string) => value.trim().replace(/^W\//, "");
  return String(known).split(",").map(bare).includes(bare(tag));
}
