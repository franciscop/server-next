const alphabet =
  "useandom26T198340PX75pxJACKVERYMINDBUSHWOLFGQZbfghjklqvwyzrict";

const random = (bytes: number): Uint8Array =>
  crypto.getRandomValues(new Uint8Array(bytes));

// The largest multiple of 62 in a byte; bytes at or past it are skipped, so
// every char is equally likely. Same as nanoid's customAlphabet.
const cutoff = 256 - (256 % alphabet.length);

// A random, URL-safe id (file names, OAuth state, fallback secrets)
export default function createId(size: number = 16): string {
  let id = "";
  // Extra bytes up front, so the rejections rarely need a second round
  const step = Math.ceil((1.6 * 256 * size) / cutoff);
  while (id.length < size) {
    for (const byte of random(step)) {
      if (byte >= cutoff) continue;
      id += alphabet[byte % alphabet.length];
      if (id.length >= size) break;
    }
  }
  return id;
}
