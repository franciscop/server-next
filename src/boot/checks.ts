import type { Middleware, Options, RouteOptions, RouteSchema } from "../types";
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
  params: [isSchema],
  parser: [is("auto"), is("raw"), is("stream")],
  query: [isSchema],
  response: [isSchema],
  schema: [isObject, isFalse],
  uploads: [],
});

const checkRouteSchema = shape<RouteSchema>("schema", {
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

export function checkRoute(
  where: string,
  options: RouteOptions,
  fns: Middleware[],
): void {
  checkRouteOptions(options, where);
  if (options.schema) {
    checkRouteSchema(options.schema, `the \`schema\` of ${where}`);
  }
  if (!fns.length) throw new Error(`${where} needs a function to run.`);
  for (const fn of fns) checkMiddleware(fn, where);
}
