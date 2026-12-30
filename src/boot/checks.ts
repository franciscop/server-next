import type { Middleware, Options, RouteOptions } from "../types";

// Typed as records so a new option cannot be added without listing it here
const ROOT: Record<keyof Options, true> = {
  auth: true,
  cache: true,
  cors: true,
  log: true,
  onError: true,
  onResponse: true,
  openapi: true,
  parser: true,
  port: true,
  public: true,
  secrets: true,
  security: true,
  uploads: true,
};
const ROUTE: Record<keyof RouteOptions, true> = {
  body: true,
  cache: true,
  params: true,
  parser: true,
  query: true,
  response: true,
  schema: true,
  uploads: true,
};

function checkKeys(options: object, known: object, where: string): void {
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined || Object.hasOwn(known, key)) continue;
    const valid = Object.keys(known).join("`, `");
    throw new Error(`Unknown option \`${key}\` in ${where}. Use \`${valid}\`.`);
  }
}

// How an error names what it was given instead of what it expected
function describe(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  if (value === null || typeof value !== "object") return String(value);
  if (Array.isArray(value)) return "an array";
  const name = value.constructor?.name;
  return !name || name === "Object" ? "an object" : `a ${name}`;
}

export function checkOptions(options: Options): void {
  checkKeys(options, ROOT, "server()");
}

export function checkMiddleware(fn: unknown, where: string): void {
  if (typeof fn !== "function") {
    throw new Error(`${where} takes functions, got ${describe(fn)}.`);
  }
  // Only 3 or more: a second argument may be an optional one of the app's own
  if (fn.length > 2) {
    throw new Error(
      `${where} got a function with ${fn.length} arguments, like an Express ` +
        "middleware. It is only given `ctx`: return a reply to answer the " +
        "request, or nothing to continue to the next function." +
        (fn.length === 4 ? " To handle errors, use the `onError` option." : ""),
    );
  }
}

export function checkUse(args: unknown[]): void {
  if (typeof args[0] !== "string") return;
  throw new Error(
    `.use() takes no path, got "${args[0]}". Write the full path in each ` +
      "route of the router, and put a middleware for only some routes in a " +
      "router with them.",
  );
}

export function checkRoute(
  where: string,
  options: RouteOptions,
  fns: Middleware[],
): void {
  checkKeys(options, ROUTE, where);
  for (const key of ["body", "query", "params", "response"] as const) {
    const schema = options[key];
    if (schema === undefined) continue;
    if (typeof schema?.["~standard"]?.validate === "function") continue;
    throw new Error(
      `\`${key}\` in ${where} must be a Standard Schema, like one from zod ` +
        `(3.24 or later), valibot or arktype, got ${describe(schema)}.`,
    );
  }
  if (!fns.length) throw new Error(`${where} needs a function to run.`);
  for (const fn of fns) checkMiddleware(fn, where);
}
