import type { Context } from "..";
import ServerError from "../errors";
import { explained, matchOrigin } from "./cors";
import { headerValue } from "./parseHeaders";

const SAFE = ["get", "head", "options"];

const hostOf = (origin: string): string | undefined => {
  try {
    return new URL(origin).host;
  } catch {
    return undefined;
  }
};

// The visitor only sees a 403, so this says who was refused and how to fix it
function explain(ctx: Context, origin: string, listed: boolean): string {
  const { cors } = ctx.options;
  const method = ctx.method.toUpperCase();
  const known = origin && origin !== "null";
  const from = known ? origin : "a page that hides its origin";
  let fix =
    "It cannot be added to `cors` by name, since it is a sandboxed iframe, " +
    "a local file or a page with `Referrer-Policy: no-referrer`.";
  if (listed) {
    fix = `\`cors\` allows that site, but not ${method}: add it to \`methods\` in \`cors\`.`;
  } else if (known) {
    fix = cors
      ? `If you trust that site, add '${origin}' to the origins in \`cors\`.`
      : `If you trust that site, allow it with \`cors: '${origin}'\`.`;
  }
  // Without `Sec-Fetch-Site` it was our own address that did not match
  const proxy = ctx.headers["sec-fetch-site"]
    ? ""
    : `\n  If your app is not at ${ctx.url.origin}, your proxy is not passing its ` +
      "real address: check `security.trustProxy` and the `Host` header.";
  return (
    `[server:csrf] Refused ${method} ${ctx.url.pathname} from ${from}, since ` +
    `this app is ${ctx.url.origin} and another site could be acting as your ` +
    `visitor.\n  ${fix}${proxy}\n` +
    "  https://server-js.com/documentation/errors#cross_site"
  );
}

// Another site can make a browser send a form here with the visitor's cookies.
// Browsers say where a request comes from, and pages cannot change that.
export function checkCsrf(ctx: Context): void {
  if (!ctx.options.security.csrf || SAFE.includes(ctx.method)) return;

  const site = headerValue(ctx.headers["sec-fetch-site"]);
  if (site === "same-origin" || site === "none") return;

  // Neither header: a script, a webhook or a mobile app, not a browser
  const origin = headerValue(ctx.headers.origin);
  if (!site && !origin) return;

  // Only the host, since a proxy may not say that the visitor is on https
  if (!site && hostOf(origin) === ctx.url.host) return;

  // These routes do their own check, with their own list of sites
  const own = ctx.app.settings.auth?.basePath;
  if (own && ctx.url.pathname.startsWith(`${own}/`)) return;

  const { cors } = ctx.options;
  const listed = Boolean(cors && matchOrigin(cors.origin, origin));
  const methods = cors?.methods.toLowerCase().split(/\s*,\s*/) ?? [];
  if (listed && methods.includes(ctx.method)) return;

  explained.add(ctx);
  console.warn(explain(ctx, origin, listed));
  throw ServerError.CROSS_SITE();
}
