// What a file actually is, from its first bytes. A `Content-Type` header (or a
// filename) is the client's claim; this is the only part we can check. Used to
// name the stored file and to run the `fileType` whitelist against something
// the client cannot simply assert.
//
// Only formats with a real signature are here. Text ones (SVG, HTML, CSV, XML,
// JSON) have none, so they return null and the caller falls back to the claim.

type Signature = {
  type: string;
  // Byte values to match, `null` for a byte that may be anything
  magic: (number | null)[];
  offset?: number;
};

const ascii = (text: string): number[] =>
  [...text].map((char) => char.charCodeAt(0));

// Order matters: a longer, more specific signature must come before a shorter
// one that prefixes it (RIFF containers, and the two GIF versions).
const SIGNATURES: Signature[] = [
  {
    type: "image/png",
    magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },
  { type: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  { type: "image/gif", magic: ascii("GIF87a") },
  { type: "image/gif", magic: ascii("GIF89a") },
  // RIFF containers: the format is at byte 8, so the whole thing is one match
  {
    type: "image/webp",
    magic: [...ascii("RIFF"), null, null, null, null, ...ascii("WEBP")],
  },
  {
    type: "audio/wav",
    magic: [...ascii("RIFF"), null, null, null, null, ...ascii("WAVE")],
  },
  { type: "image/bmp", magic: ascii("BM") },
  { type: "image/tiff", magic: [0x49, 0x49, 0x2a, 0x00] },
  { type: "image/tiff", magic: [0x4d, 0x4d, 0x00, 0x2a] },
  { type: "image/vnd.microsoft.icon", magic: [0x00, 0x00, 0x01, 0x00] },
  { type: "application/pdf", magic: ascii("%PDF-") },
  { type: "application/zip", magic: [0x50, 0x4b, 0x03, 0x04] },
  { type: "application/gzip", magic: [0x1f, 0x8b] },
  { type: "video/mp4", magic: ascii("ftyp"), offset: 4 },
  { type: "video/webm", magic: [0x1a, 0x45, 0xdf, 0xa3] },
  { type: "audio/ogg", magic: ascii("OggS") },
  { type: "audio/mpeg", magic: ascii("ID3") },
];

// MP4 and its relatives share the "ftyp" box, and its brands tell them apart
const BRANDS: [RegExp, string][] = [
  [/^avi[fs]/, "image/avif"],
  [/^he[iv][cmsx]/, "image/heic"],
  [/^qt/, "video/quicktime"],
  [/^M4[ABP]/, "audio/mp4"],
  [/^M4V/, "video/x-m4v"],
  [/^3g2/, "video/3gpp2"],
  [/^3g/, "video/3gpp"],
];

const brandType = (brand: string): string | undefined =>
  BRANDS.find(([regex]) => regex.test(brand))?.[1];

function mp4Type(head: Uint8Array): string {
  const size = new DataView(head.buffer, head.byteOffset).getUint32(0);
  const text = String.fromCharCode(
    ...head.subarray(0, Math.min(size, HEAD_SIZE)),
  );
  const main = text.slice(8, 12);
  // Any HEIF image can use these, and then lists the specific one after them
  if (/^m[is]f1/.test(main)) {
    const others = text.slice(16).match(/.{4}/gs) ?? [];
    const image = others.map(brandType).find((t) => t?.startsWith("image/"));
    return image ?? "image/heif";
  }
  return brandType(main) ?? "video/mp4";
}

// WebM is a kind of Matroska, and only the name in its header differs
const mkvType = (head: Uint8Array): string =>
  String.fromCharCode(...head.subarray(0, HEAD_SIZE)).includes("matroska")
    ? "video/x-matroska"
    : "video/webm";

// How many bytes are needed before any of the above can be decided
export const HEAD_SIZE = 64;

const matches = (
  head: Uint8Array,
  { magic, offset = 0 }: Signature,
): boolean => {
  if (head.length < offset + magic.length) return false;
  return magic.every((byte, i) => byte === null || head[offset + i] === byte);
};

export default function sniff(head: Uint8Array): string | null {
  for (const signature of SIGNATURES) {
    if (!matches(head, signature)) continue;
    if (signature.type === "video/mp4") return mp4Type(head);
    if (signature.type === "video/webm") return mkvType(head);
    return signature.type;
  }
  return null;
}

// Whether a claimed type is one the signatures above can confirm. A claim we
// could have verified but did not match is a lie; one we cannot verify at all
// (every text format) has to be taken at face value.
const KNOWN = new Set([
  ...SIGNATURES.map((s) => s.type),
  ...BRANDS.map(([, type]) => type),
  "image/heif",
  "video/x-matroska",
  "audio/webm",
]);
// Old QuickTime files can lack the "ftyp" box
KNOWN.delete("video/quicktime");

export const isSniffable = (type: string): boolean =>
  KNOWN.has((type || "").split(";")[0].trim().toLowerCase());

// Some formats are a container with something specific inside: every Office
// and OpenDocument file is a ZIP, so the bytes only ever say "zip" while the
// client's own claim carries the part that matters. When the claim is a known
// tenant of the container we keep it; anything else still loses to the bytes.
const CONTAINED: Record<string, (type: string) => boolean> = {
  "application/zip": (type) =>
    type.endsWith("+zip") ||
    type.startsWith("application/vnd.openxmlformats-officedocument.") ||
    type.startsWith("application/vnd.oasis.opendocument.") ||
    type === "application/java-archive" ||
    type === "application/vnd.android.package-archive",
  // Whether there is any video inside is not in the first bytes
  "video/mp4": (type) => type === "audio/mp4",
  "video/webm": (type) => type === "audio/webm",
};

const UNKNOWN = "application/octet-stream";

// "text/csv", also with parameters. Clouds refuse any that is not plain ASCII.
const TYPE = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+ *(;[\x20-\x7e]*)?$/;

// What to store a file as, given what the bytes say and what the client claimed
export function resolveType(sniffed: string | null, declared: string): string {
  if (!sniffed) return TYPE.test(declared) ? declared : UNKNOWN;
  const inside = CONTAINED[sniffed];
  const claim = (declared || "").split(";")[0].trim().toLowerCase();
  return inside?.(claim) ? claim : sniffed;
}
