// Characters that mean something else once decoded, so they stay as they are
const RESERVED = /[/\\%?#]/;

// Gives a path the one spelling that routes are written in, so a middleware
// checking `ctx.url.pathname` sees what the router matched: `/%61dmin` and
// `/admin//` are both `/admin`. The URL encodes again whatever needs it.
export default function normalizePath(path: string): string {
  return path
    .replace(/%[0-9a-f]{2}/gi, (escape) => {
      const code = Number.parseInt(escape.slice(1), 16);
      const char = String.fromCharCode(code);
      const plain = code >= 0x20 && code < 0x7f && !RESERVED.test(char);
      return plain ? char : escape.toUpperCase();
    })
    .replace(/(?<!\/)\/+$/, "");
}
