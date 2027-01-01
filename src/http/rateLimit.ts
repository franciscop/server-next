import type { Context, Server } from "..";
import type { Route } from "../types";
import ServerError from "../errors";
import { parse } from "../util/duration";
import setIfAbsent from "./setIfAbsent";

// '100/minute' or '5/15m', or null when it's not one
export function parseRateLimit(
  value: unknown,
): { max: number; seconds: number } | null {
  if (typeof value !== "string") return null;
  const [, max, amount = "1", unit] =
    /^\s*(\d+)\s*\/\s*(\d+(?:\.\d+)?)?\s*([a-z]+)\s*$/i.exec(value) || [];
  const seconds = parse(`${amount}${unit}`);
  return Number(max) && seconds ? { max: Number(max), seconds } : null;
}

// One IPv6 visitor is usually given a whole /64, so it counts as one address
function group(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [start, end] = ip.split("::");
  const parts = start ? start.split(":") : [];
  if (end !== undefined) {
    const last = end ? end.split(":") : [];
    while (parts.length + last.length < 8) parts.push("0");
    parts.push(...last);
  }
  return parts
    .slice(0, 4)
    .map((part) => part.replace(/^0+(?=.)/, ""))
    .join(":");
}

let warned = false;

function visitor(ctx: Context): string {
  const id = ctx.user?.id ?? ctx.auth?.id ?? ctx.user?.sub;
  if (id !== undefined && id !== null) return `user:${id}`;
  if (!ctx.ip && !warned) {
    warned = true;
    console.warn(
      "[server:rateLimit] This platform does not give the visitor's IP, so " +
        "all the logged out visitors share one limit.",
    );
  }
  return `ip:${group(ctx.ip)}`;
}

// The time is shared by all the visitors of a limit, so that forgetting them
// is dropping the whole Map
type Window = { ends: number; counts: Map<string, number> };

const windows = new WeakMap<Server | Route, Window>();
const retryAfter = new WeakMap<Context, number>();

// Counts this request, and throws when its visitor has made too many. A route
// with its own limit has its own count, and the others share the server's.
export function checkRateLimit(ctx: Context, route: Route): void {
  const limit = parseRateLimit(ctx.options.rateLimit);
  if (!limit) return;

  const owner = route.options.rateLimit === undefined ? ctx.app : route;
  const now = Date.now();
  let window = windows.get(owner);
  if (!window || now >= window.ends) {
    window = { ends: now + limit.seconds * 1000, counts: new Map() };
    windows.set(owner, window);
  }

  const key = visitor(ctx);
  const count = window.counts.get(key) ?? 0;
  if (count >= limit.max) {
    const seconds = Math.ceil((window.ends - now) / 1000);
    retryAfter.set(ctx, seconds);
    throw ServerError.RATE_LIMITED({ seconds: String(seconds) });
  }
  window.counts.set(key, count + 1);
}

// Set at the end, so that a custom `onError` sends it too
export function applyRetryAfter(res: Response, ctx: Context): void {
  const seconds = retryAfter.get(ctx);
  if (!seconds || res.status !== 429) return;
  setIfAbsent(res.headers, "retry-after", String(seconds));
}
