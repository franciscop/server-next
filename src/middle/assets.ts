import { resolveCache } from "../http/cache";
import { mimeOf } from "../http/mimes";
import { headers } from "../reply";
import type { Context } from "../types";

// What an asset is cached for when the app hasn't said. A global `cache`
// replaces it, including `cache: false`, so turning caching off turns it off
// here too.
const DEFAULT_CACHE = "public, max-age=3600";

// `.env`, `.git/config` and `../`, but not `.well-known/security.txt`
const HIDDEN = /(?:^|[\\/])\.(?!well-known(?:[\\/]|$))/;

// Requests already looked up, since a `rateLimit` needs to know it earlier
const done = new WeakSet<Context>();

// Runs before the route handlers: an existing public file wins over a
// same-named route by design, and the route is the fallback.
export default async function assets(ctx: Context) {
  if (!ctx.options.public || done.has(ctx)) return;
  done.add(ctx);
  if (ctx.method !== "get" && ctx.method !== "head") return;
  // The homepage _cannot_ be a file by definition. We could consider sending
  // `index.html`, but that's easy with `.get('/', () => file('index.html'))
  if (ctx.url.pathname === "/") return;
  try {
    // Bucket keys are relative; strip the leading slash from the request path
    // (our built-in bucket tolerates it, but a real `bucket` treats "/x" != "x").
    // Decoded first, since "%2F" and "%2E" can hide a slash or a dot.
    const key = decodeURIComponent(ctx.url.pathname).replace(/^\/+/, "");
    if (HIDDEN.test(key)) return;
    const cache = resolveCache(ctx.options.cache) ?? DEFAULT_CACHE;
    // Our own MIME table wins over the bucket's, since it carries the charset
    const res = await headers("cache-control", cache)
      .type(mimeOf(key))
      .file(ctx.options.public.file(key), { seek: ctx.headers });
    if (res.status !== 404) return res;
  } catch {
    // NO-OP; with no file or a broken encoding, keep going the normal flow
  }
}
