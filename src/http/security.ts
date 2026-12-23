import ServerError from "../errors";
import { INF, resolveMax } from "../body/bodyLimit";
import setIfAbsent from "./setIfAbsent";
import type { Context, Options } from "..";

// Whether the X-Forwarded-* headers can be believed, and where the client IP
// is read from. `true` (the default) believes them when the peer is on a
// private network, which is where your own proxy connects from; `false` never
// does. A header name ('cf-connecting-ip') is `true` plus reading the IP from
// there rather than from the chain, for a CDN in front of your proxy.
export type TrustProxy = boolean | (string & {});

export type SecurityOptions = {
  // Whether to believe X-Forwarded-* for ctx.ip and ctx.url (on by default)
  trustProxy?: TrustProxy;
  // Secure-by-default response headers. Each accepts `false` to turn it off, or
  // a string to override the value. The first group is on by default.
  frameguard?: boolean | string; // X-Frame-Options, default 'SAMEORIGIN'
  noSniff?: boolean; // X-Content-Type-Options: nosniff, default on
  referrerPolicy?: boolean | string; // default 'strict-origin-when-cross-origin'
  hsts?: boolean | string; // Strict-Transport-Security
  xssProtection?: boolean; // X-XSS-Protection: 0, default on
  // Reject route params that climb the path ('../'), default on
  traversalProtection?: boolean;
  // Cap on the request bytes buffered in memory (default '1mb'; false = none).
  // Files are exempt: they stream to `uploads` and follow its own maxFileSize.
  maxBodySize?: number | string | false;
  // The automatic ETag, and the 304 it allows, default on
  etag?: boolean;
  // Opt-in (off unless set):
  csp?: boolean | string; // Content-Security-Policy
  coop?: boolean | string; // Cross-Origin-Opener-Policy
  corp?: boolean | string; // Cross-Origin-Resource-Policy
  permissionsPolicy?: string; // Permissions-Policy
};

export type SecuritySettings = {
  trustProxy: TrustProxy;
  // Reject route params containing a '..' path segment
  traversalProtection: boolean;
  // Resolved byte cap for buffered request bytes (Infinity when disabled)
  maxBodySize: number;
  // Add an ETag to responses without one
  etag: boolean;
  // Resolved static headers applied to every response
  headers: Record<string, string>;
  // Resolved HSTS value, applied only on production (HTTPS) responses
  hsts: string | null;
};

// Resolves the `security` option into the static headers to set on every
// response (plus HSTS, which is applied only on production/HTTPS responses).
// The first group is secure-by-default; CSP/COOP/CORP/Permissions-Policy are
// opt-in since a wrong value there breaks apps. `security: false` disables all.
export function resolveSecurity(
  security: Options["security"],
): SecuritySettings {
  const off = security === false;
  const o = security && typeof security === "object" ? security : {};

  // `false` off, `true`/absent uses the default, a string overrides it
  const val = (v: boolean | string | undefined, def: string | null) =>
    v === false ? null : v === true || v == null ? def : v;

  const map: Record<string, string | null> = off
    ? {}
    : {
        "x-frame-options": val(o.frameguard, "SAMEORIGIN"),
        "x-content-type-options": o.noSniff === false ? null : "nosniff",
        "referrer-policy": val(
          o.referrerPolicy,
          "strict-origin-when-cross-origin",
        ),
        "x-xss-protection": o.xssProtection === false ? null : "0",
        // Opt-in: default off
        "content-security-policy": val(o.csp, null),
        "cross-origin-opener-policy": val(o.coop, null),
        "cross-origin-resource-policy": val(o.corp, null),
        "permissions-policy": o.permissionsPolicy ?? null,
      };

  const headers: Record<string, string> = {};
  for (const key in map) {
    const value = map[key];
    if (value) headers[key] = value;
  }

  return {
    // 'true'/'false' arrive from an environment variable, which has no booleans
    trustProxy:
      o.trustProxy === "true"
        ? true
        : o.trustProxy === "false"
          ? false
          : (o.trustProxy ?? true),
    traversalProtection: off ? false : o.traversalProtection !== false,
    // Cap on the bytes buffered per request (see bodyLimit). `false` (or
    // turning security off entirely) resolves to Infinity, meaning no limit.
    maxBodySize: off ? INF : resolveMax(o.maxBodySize),
    etag: off ? false : o.etag !== false,
    headers,
    hsts: off ? null : val(o.hsts, "max-age=15552000; includeSubDomains"),
  };
}

// Two ways a decoded route param can point outside where it's meant to: a '..'
// segment that climbs (the check Express's `send` runs), and an absolute path,
// which escapes without any dots since resolving against a root just returns
// it. Route params are resource identifiers, so neither is ever legitimate;
// they only show up when a value is meant to be re-read as a path.
// Shared with reply.file(), which refuses these paths the same way
export const CLIMBS = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const ABSOLUTE = /^(?:[\\/]|[a-zA-Z]:)/;

// Rejects params like '../../.env' or '/etc/hosts' with a 400. Only route
// params are checked: query strings and bodies carry free-form data (a search
// for '..' is valid), and their values aren't paths. Anything that resolves an
// id to a real path (a bucket, the filesystem) still has to enforce its own
// containment, since ids also arrive from those other sources.
export function checkTraversal(
  params: Record<string, any>,
  ctx: Context,
): void {
  if (!ctx.options.security?.traversalProtection) return;
  for (const param in params) {
    const value = params[param];
    if (typeof value !== "string") continue;
    if (CLIMBS.test(value) || ABSOLUTE.test(value)) {
      throw ServerError.PATH_TRAVERSAL({ param, value });
    }
  }
}

// Sets the resolved security headers on the response. Mirrors applyCors: called
// from finalize(), so every response (routes, static assets, 404s, errors)
// gets them. Existing headers win, so a route that sets its own CSP or frame
// policy is not overridden.
export function applySecurity(res: Response, ctx: Context): void {
  const security = ctx.options.security;
  if (!security) return;

  for (const key in security.headers) {
    setIfAbsent(res.headers, key, security.headers[key]);
  }

  // Browsers ignore it over plain HTTP, so it needs no gate
  setIfAbsent(res.headers, "strict-transport-security", security.hsts);
}
