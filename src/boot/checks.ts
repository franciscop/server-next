import type { Middleware, Options, RouteOptions, RouteOpenapi } from "../types";
import { parseRateLimit } from "../http/rateLimit";
import {
  describe,
  is,
  isArray,
  isBoolean,
  isFalse,
  isFunction,
  isNumber,
  isObject,
  isString,
  type Kind,
  shape,
} from "./shape";

const isRateLimit: Kind = [
  'a limit like "100/minute"',
  (v) => parseRateLimit(v) !== null,
];

export const checkOptions = shape<Options>("server()", {
  auth: [],
  cache: [isString, isNumber, isFalse],
  cors: [isBoolean, isString, isArray, isObject],
  onError: [isFunction],
  onResponse: [isFunction],
  openapi: [isBoolean, isString, isObject],
  parser: [is("auto"), is("raw"), is("stream")],
  // Also as text, since that is what `process.env.PORT` is
  port: [
    isNumber,
    ["a numeric string", (v) => typeof v === "string" && /^\d*$/.test(v)],
  ],
  public: [],
  rateLimit: [isRateLimit, isFalse],
  secrets: [isString, isArray],
  security: [],
  uploads: [],
});

const isSchema: Kind = [
  "a Standard Schema, like one from zod (3.24 or later), valibot or arktype",
  (v) => typeof v?.["~standard"]?.validate === "function",
];

const checkRouteOptions = shape<RouteOptions>("a route", {
  body: [isSchema],
  cache: [isString, isNumber, isFalse],
  openapi: [isObject, isFalse],
  params: [isSchema],
  parser: [is("auto"), is("raw"), is("stream")],
  query: [isSchema],
  rateLimit: [isRateLimit, isFalse],
  response: [isSchema],
  uploads: [],
});

const checkRouteOpenapi = shape<RouteOpenapi>("openapi", {
  tags: [isString, isArray],
  title: [isString],
  description: [isString],
});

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

// What follows `:name`: nothing, or a type we can cast to
const PARAM = /^:[^()]+(\((string|number|date)\))?\??$/;

export function checkPath(method: string, path: string): void {
  const where = `.${method}("${path}")`;
  if (method === "socket") {
    if (["open", "message", "close"].includes(path)) return;
    throw new Error(
      `${where} never runs. The events are "open", "message" and "close".`,
    );
  }
  for (const part of path.split("/")) {
    if (!part.startsWith(":") || PARAM.test(part)) continue;
    throw new Error(
      `Invalid parameter "${part}" in ${where}. Use \`:name\`, ` +
        "`:name(number)` or `:name(date)`, and a `params` schema for the rest.",
    );
  }
}

// Options that are valid somewhere, but that this method never reads
export function checkUnused(method: string, options: RouteOptions): void {
  if (
    method === "socket" &&
    (options.rateLimit || options.cache !== undefined)
  ) {
    const key = options.rateLimit ? "rateLimit" : "cache";
    throw new Error(`Sockets are not requests, so they take no \`${key}\`.`);
  }
  if ((method === "get" || method === "head") && options.body) {
    throw new Error(
      `A .${method}() request has no body, so its \`body\` schema cannot run. ` +
        "Use a `query` schema for what comes in the URL.",
    );
  }
}

export function checkRoute(
  where: string,
  options: RouteOptions,
  fns: Middleware[],
): void {
  if ("schema" in options) {
    throw new Error(`The \`schema\` option of ${where} is now \`openapi\`.`);
  }
  checkRouteOptions(options, where);
  if (options.openapi) {
    checkRouteOpenapi(options.openapi, `the \`openapi\` of ${where}`);
  }
  if (!fns.length) throw new Error(`${where} needs a function to run.`);
  for (const fn of fns) checkMiddleware(fn, where);
}
