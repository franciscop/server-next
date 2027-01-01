import type { Context, Method } from "..";
import { isArray, isBoolean, isString, isTrue, shape } from "../boot/shape";

export type CorsSettings = {
  origin: string | boolean;
  methods: string;
  headers: string;
  credentials?: boolean;
};

type CorsObject = {
  origin?: string | string[];
  methods?: string | Method[];
  headers?: string | string[];
  credentials?: boolean;
};

export type CorsOptions = boolean | string | string[] | CorsObject;

const checkCors = shape<CorsObject>("cors", {
  // `true` is what Express calls any origin
  origin: [isTrue, isString, isArray],
  methods: [isString, isArray],
  headers: [isString, isArray],
  credentials: [isBoolean],
});

const DEFAULT_METHODS = "GET,POST,PUT,DELETE,PATCH,HEAD,OPTIONS";
const csv = (value: string | string[]): string =>
  Array.isArray(value) ? value.join(",") : value;

// Every accepted form of the `cors` option resolved into one shape: origins
// as a lowercase CSV, or `true` to reflect the request's own origin.
export function resolveCors(
  option?: CorsOptions | null,
): CorsSettings | undefined {
  if (!option) return undefined;
  const settings: CorsSettings = {
    origin: "",
    methods: DEFAULT_METHODS,
    headers: "*",
  };

  if (option === true) {
    settings.origin = true;
  } else if (typeof option === "string" || Array.isArray(option)) {
    settings.origin = csv(option);
  } else if (typeof option === "object") {
    checkCors(option);
    // Likely an unset variable, and leaving it out means every site
    if ("origin" in option && !option.origin) {
      throw new Error(
        "`origin` in `cors` is empty. Set the sites allowed, or '*' for any.",
      );
    }
    // An object with no origin is still "CORS on", for every origin
    settings.origin = option.origin ? csv(option.origin) : "*";
    if (option.methods) settings.methods = csv(option.methods);
    if (option.headers) settings.headers = csv(option.headers);
    if (option.credentials) settings.credentials = true;
  }

  // Reflecting any origin with credentials lets every website make logged-in
  // requests and read the answers
  const origins = String(settings.origin).split(/\s*,\s*/);
  const any = settings.origin === true || origins.includes("*");
  if (settings.credentials && any) {
    throw new Error(
      "CORS `credentials: true` needs the exact origins allowed, like " +
        "`cors: { origin: 'https://app.example.com', credentials: true }`; " +
        "with any origin, every website could make logged-in requests.",
    );
  }

  if (typeof settings.origin === "string") {
    settings.origin = settings.origin.toLowerCase();
  }
  return settings;
}

// Based on https://expressjs.com/en/resources/middleware/cors.html#configuration-options
// Arrays never arrive here: resolveCors() joins every array form to a CSV.
export function matchOrigin(
  config: boolean | string,
  origin: string = "",
): string | null {
  origin = origin?.toLowerCase();

  // When it's true, reflect the origin
  if (config === true) return origin || null;

  // A star should always return a star
  if (config === "*") return "*";

  // No origin, it's okay since that means we don't need CORS
  if (!origin) return null;

  const arr = typeof config === "string" ? config.split(/\s*,\s*/g) : [];
  return arr.includes(origin) ? origin : null;
}

// Requests refused by `csrf`, which already logged why
export const explained = new WeakSet<Context>();

// Set the CORS headers on a response based on the request context. Called from
// finalize(), which every response goes through, so that browsers can always
// read the response (a CORS error response with no headers is opaque).
export function applyCors(res: Response, ctx: Context): void {
  const settings = ctx.options.cors;
  if (!settings) return;

  // Also without an `Origin`, or a cache would give that answer to other sites
  if (settings.origin !== "*") res.headers.append("Vary", "Origin");

  const requestOrigin = (ctx.headers.origin as string) || "";
  const origin = matchOrigin(settings.origin, requestOrigin);
  if (!origin) {
    if (requestOrigin && !explained.has(ctx)) {
      console.warn(
        `CORS: Origin "${requestOrigin}" not allowed. Allowed "${settings.origin}"`,
      );
    }
    return;
  }

  res.headers.set("Access-Control-Allow-Origin", origin);
  res.headers.set("Access-Control-Allow-Methods", settings.methods);

  // A "*" leaves out `Authorization`, so the headers asked for are sent back
  const asked = ctx.headers["access-control-request-headers"] as string;
  const reflect = settings.headers === "*" && asked;
  res.headers.set(
    "Access-Control-Allow-Headers",
    reflect ? asked : settings.headers,
  );
  if (reflect) res.headers.append("Vary", "Access-Control-Request-Headers");

  if (settings.credentials) {
    res.headers.set("Access-Control-Allow-Credentials", "true");
  }

  // Cache the preflight result to avoid an OPTIONS round-trip on every request
  if (ctx.method === "options") {
    res.headers.set("Access-Control-Max-Age", "86400");
  }
}
