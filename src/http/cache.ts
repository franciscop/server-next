import type { Context } from "..";
import type { CacheOption } from "../types";
import { parse } from "../util/duration";
import { toClear } from "./createCookies";
import etag, { fileTagged, hasTag } from "./etag";
import setIfAbsent from "./setIfAbsent";

// Turn the `cache` value into a Cache-Control string, or null when there's
// nothing to set. A duration ('1h') or number of seconds becomes a public
// max-age, any other string is the literal header, and `false`/`0` is an
// explicit no-store, to punch through a global default.
export function resolveCache(
  value: CacheOption | undefined | null,
): string | null {
  if (value === false || value === 0) return "no-store";
  if (typeof value === "number") return `public, max-age=${Math.round(value)}`;
  if (typeof value !== "string") return null;
  const seconds = parse(value);
  if (seconds !== null && seconds >= 0) {
    return `public, max-age=${Math.round(seconds)}`;
  }
  // No directive starts with a number, so this was meant as a duration
  if (/^\s*-?\.?\d/.test(value))
    throw new Error(`Invalid \`cache\`: "${value}"`);
  return value.trim() || null;
}

// Made for one person, so a CDN must not store it for the others
const isPersonal = (out: Response, ctx: Context): boolean =>
  Boolean(
    ctx.user ||
    ctx.headers.authorization ||
    out.headers.has("set-cookie") ||
    toClear(ctx),
  );

// A literal `cache: 'public, ...'` is sent as written, even when personal
function cacheFor(out: Response, ctx: Context): string | null {
  const { cache } = ctx.options;
  const value = resolveCache(cache);
  if (!value || value === cache || !isPersonal(out, ctx)) return value;
  return value.replace(/^public/, "private");
}

function notModified(from: Headers): Response {
  const headers = new Headers(from);
  headers.delete("content-length");
  return new Response(null, { status: 304, headers });
}

// Applies caching to a finished response. Two independent things:
//
//  1. The Cache-Control default from the route/global `cache` option, set only
//     if the route didn't set one itself (via cache()/headers()), so explicit
//     always wins, the same "set if absent" rule as the security headers.
//  2. A 304 when the client already has that exact body (If-None-Match), by
//     the ETag of the response (a file's, or your own) or a strong one hashed
//     from a buffered body. Streaming bodies have no content-length and are
//     not hashed, since that would mean buffering the whole thing in memory.
//
// Only successful GET/HEAD responses are touched, so mutations and errors are
// never cached. HEAD is included so its headers match the GET exactly (the
// body is stripped after finalize). Returns the response to send (possibly a
// rebuilt one or a 304).
export async function applyCache(
  out: Response,
  ctx: Context,
): Promise<Response> {
  const automatic = ctx.options.security.etag;
  if (!automatic && fileTagged.has(out)) out.headers.delete("etag");

  if (ctx.method !== "get" && ctx.method !== "head") return out;
  if (out.status !== 200 && out.status !== 206) return out;

  setIfAbsent(out.headers, "cache-control", cacheFor(out, ctx));

  // Part of a file, which file() already matched against the request
  if (out.status === 206) return out;

  const known = ctx.headers["if-none-match"];
  const own = out.headers.get("etag");
  if (own) {
    if (!hasTag(known, own)) return out;
    out.body?.cancel().catch(() => {});
    return notModified(out.headers);
  }

  // content-length present ⇒ a buffered body we can hash; streams don't set it.
  if (!automatic || !out.headers.has("content-length")) return out;

  // arrayBuffer() consumes the body, so the response is rebuilt from the bytes.
  const bytes = new Uint8Array(await out.arrayBuffer());
  const tag = etag(bytes);
  const headers = new Headers(out.headers);
  headers.set("etag", tag);

  // The client already holds this exact body: reply 304 with no body.
  if (hasTag(known, tag)) return notModified(headers);

  return new Response(bytes, { status: 200, headers });
}
