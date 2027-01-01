import { type Login, logins } from "./auth/login";
import { describe } from "./boot/shape";
import localBucket, { bunStream, isBucketFile } from "./body/bucket";
import { resolveCache } from "./http/cache";
import createCookies from "./http/createCookies";
import mimes from "./http/mimes";
import setIfAbsent from "./http/setIfAbsent";
import { buffered, fileTag, fileTagged } from "./http/etag";
import type { HeaderMap } from "./http/parseHeaders";
import requestedPart from "./http/requestedPart";
import disposition from "./http/disposition";
import fileType from "./http/fileType";
import wholeFile from "./http/wholeFile";
import { CLIMBS } from "./http/security";
import serialize from "./pipeline/serialize";
import { createSse, type SseStart } from "./http/sse";
import type { Readable } from "node:stream";
import type {
  BucketFile,
  CacheOption,
  Cookie,
  SerializableValue,
} from "./types";

type CookieOptions = string | string[] | Cookie | Cookie[] | null;

// Everything `send()` accepts, which is everything a route can return,
// promises included (they are awaited, so `send(fetch(url))` works)
type SendBody =
  | SerializableValue
  | (() => string) // JSX
  | Uint8Array
  | ReadableStream
  | Readable
  | Response
  | Reply
  | BucketFile
  | Promise<SendBody>;
const EXPIRED = new Date(0).toUTCString();

// What fetch() decodes on its own, in both Node and Bun
const DECODED = /^(br|deflate|gzip|x-gzip|zstd)$/i;

interface ResponseData {
  headers: Headers;
  status?: number;
}

// A path on disk as a bucket file, so both kinds are served the same way
const diskFile = async (path: string): Promise<BucketFile> => {
  const { basename, dirname, resolve } = await import("node:path");
  const full = resolve(path);
  return localBucket(dirname(full))!.file(basename(full));
};

class Reply {
  res: ResponseData;
  // The type came from download()'s name, so a file's own type replaces it
  private guessed = false;
  private pending?: Login;

  constructor() {
    this.res = {
      headers: new Headers(),
    };
  }

  status(status: number): this {
    this.res.status = status;
    return this;
  }

  type(type?: string): this {
    if (!type) return this;
    type = mimes[type.replace(/^\./, "")] || type;
    this.res.headers.set("content-type", type);
    this.guessed = false;
    return this;
  }

  download(name?: string): this {
    const ext = name?.split(".").pop();
    if (ext && !this.res.headers.get("content-type")) {
      this.type(ext);
      this.guessed = true;
    }
    return this.headers("content-disposition", disposition(name));
  }

  headers(
    key: string | Record<string, string | string[]>,
    value?: string | string[],
  ): this {
    if (typeof key !== "string") {
      Object.entries(key).map(([key, value]) => this.headers(key, value));
      return this;
    }

    // Nothing to set, rather than the literal string "undefined"
    if (value === undefined) return this;
    if (key.toLowerCase() === "content-type") this.guessed = false;

    // An array sends the header once per value, for list headers like `Link`
    if (Array.isArray(value)) {
      this.res.headers.delete(key);
      for (const val of value) this.res.headers.append(key, val);
      return this;
    }

    // Set-Cookie is the one header that must stack (cookies can't be merged
    // into one line); any other header replaces, so the last write wins
    if (key.toLowerCase() === "set-cookie") {
      this.res.headers.append(key, value);
    } else {
      this.res.headers.set(key, value);
    }
    return this;
  }

  cache(value: CacheOption): this {
    const resolved = resolveCache(value);
    if (resolved) this.res.headers.set("cache-control", resolved);
    return this;
  }

  cookies(
    key: string | Record<string, CookieOptions>,
    value?: CookieOptions,
  ): this {
    // cookies({ hello: ... })
    if (typeof key === "object") {
      Object.entries(key).map(([key, value]) => this.cookies(key, value));
      return this;
    }

    // cookies("hello", [...])
    if (Array.isArray(value)) {
      Object.values(value).map((val) => this.cookies(key, val));
      return this;
    }

    // cookies("hello", null)
    if (value === null) return this.cookies(key, { expires: EXPIRED });

    // cookies("hello", "world")
    if (typeof value !== "object") return this.cookies(key, { value });

    // Actually create the cookies
    return this.headers("set-cookie", createCookies(key, value));
  }

  // Signs someone in: sends the credential that `auth` reads afterwards. The
  // data is only answered, never stored in it.
  login(id: string | number | bigint, data?: object): this {
    const valid = ["string", "number", "bigint"].includes(typeof id);
    if (!valid || id === "" || Number.isNaN(id)) {
      throw new Error(
        `\`login()\` needs the id of a user, got ${describe(id)}`,
      );
    }
    if (data !== undefined && (!data || data.constructor !== Object)) {
      throw new Error(
        `The data of \`login()\` must be a plain object, got ${describe(data)}`,
      );
    }
    this.pending = { id: String(id), data };
    return this;
  }

  // login() sends the body, so a second one would replace it
  private checkBody(name: string): void {
    if (!this.pending) return;
    throw new Error(
      `\`.${name}()\` cannot follow \`login()\`. To send data, use its second ` +
        "argument: `login(user.id, { name: user.name })`.",
    );
  }

  json(body: unknown): Promise<Response> {
    this.checkBody("json");
    // `undefined` stringifies to undefined, which would send an empty body
    // labelled as JSON and throw on the client's res.json()
    if (body === undefined) body = null;
    // Fill-if-absent, so an explicit type()/headers() content-type always wins.
    // Bare `application/json`, no charset. JSON is always UTF-8 by spec, and its
    // media type defines no charset parameter (RFC 8259: "Adding one really has
    // no effect on compliant recipients"), so it's redundant. Text types (text/*)
    // do carry `; charset=utf-8`; JSON deliberately doesn't, matching Hono/Elysia
    // and the fetch spec.
    setIfAbsent(this.res.headers, "content-type", "application/json");
    return this.send(JSON.stringify(body));
  }

  // Server-sent events: an open stream the start callback pushes into
  sse(start: SseStart): Response {
    this.checkBody("sse");
    const { status = 200, headers } = this.res;
    setIfAbsent(headers, "content-type", "text/event-stream");
    setIfAbsent(headers, "cache-control", "no-cache");
    // Stops nginx from holding events back in its buffer
    setIfAbsent(headers, "x-accel-buffering", "no");
    return createSse(start, { status, headers });
  }

  redirect(path: string): Promise<Response> {
    // 302 is only the default: an explicitly set status (301/307/308) wins
    this.headers("location", path);
    if (this.res.status == null) this.res.status = 302;
    if (this.pending) {
      if (this.pending.data) {
        throw new Error("A redirect cannot send the data of `login()`.");
      }
      this.pending.redirect = true;
    }
    return this.send();
  }

  // A type set explicitly wins over the file's; an unknown one sets nothing
  private typeOfFile(type?: string): this {
    const explicit = this.res.headers.has("content-type") && !this.guessed;
    return explicit ? this : this.type(type);
  }

  async file(
    path: string | BucketFile,
    { name, seek }: { name?: string; seek?: HeaderMap } = {},
  ): Promise<Response> {
    this.checkBody("file");
    if (name) {
      // Only the filename changes: after download() it stays an attachment
      const current = this.res.headers.get("content-disposition");
      const saved = /^attachment/i.test(current || "");
      const value = disposition(name, saved ? "attachment" : "inline");
      this.headers("content-disposition", value);
    }

    // A '..' segment means the path was built from input that climbed out of
    // where it was meant to stay; `send` (Express) refuses these too. Normal
    // paths are already resolved, since path.join() collapses the dots.
    if (typeof path === "string" && CLIMBS.test(path)) {
      return new Response(null, { status: 404 });
    }
    const source = typeof path === "string" ? await diskFile(path) : path;

    // Buckets without info() only get the existence check
    const info = source.info ? await source.info() : null;
    if (!info && (source.info || !(await source.exists()))) {
      return new Response(null, { status: 404 });
    }
    // The type it was stored with covers the extensions we do not know
    const ctype = fileType(source) || info?.type || undefined;
    this.typeOfFile(ctype);

    const { status = 200, headers } = this.res;
    if (!info || status !== 200) return this.send(source.stream());
    const { size, modified } = info;
    const key = typeof path === "string" ? path : path.path;
    const own = headers.has("etag");
    setIfAbsent(headers, "etag", fileTag(key, size, modified));
    const send = async (body?: ReadableStream) => {
      const res = await this.send(body);
      if (!own) fileTagged.add(res);
      return res;
    };

    const tag = headers.get("etag")!;
    const whole = async () => {
      const { body, length } = await wholeFile(source, size, tag, seek);
      if (length != null) this.headers("content-length", String(length));
      return send(body);
    };

    if (!seek || !source.slice) return whole();
    this.headers("accept-ranges", "bytes");
    const part = requestedPart(seek, tag, size);
    if (!part) return whole();
    if (part === "unsatisfiable") {
      this.status(416).headers("content-range", `bytes */${size}`);
      return send();
    }
    const { start, end } = part;
    this.status(206).headers({
      "content-range": `bytes ${start}-${end}/${size}`,
      "content-length": String(end - start + 1),
    });
    const native = bunStream(source, start, end + 1);
    return send(native ?? source.slice(start, end + 1).stream());
  }

  // Accepts everything a route can return, so `send(x)` and `return x` agree.
  // Async because a bucket file has to be read before its status is known;
  // routes await whatever they return, so this is invisible in normal use.
  async send(input: SendBody = ""): Promise<Response> {
    const { status = 200, headers } = this.res;
    if (this.pending) {
      if (input !== "") this.checkBody("send");
      const res = new Response(null, { status, headers });
      logins.set(res, this.pending);
      return res;
    }
    // The branches below identify the body by duck-typing (thenables, streams,
    // byte views), which the parameter's union cannot express, so widen here
    let body: any = input;

    // 101/204/205/304 are "null body status" codes: a Response carrying any body
    // (even "") throws in spec-compliant runtimes like Node/undici (Bun is
    // lenient), so send nothing regardless of what was passed.
    if (status === 101 || status === 204 || status === 205 || status === 304) {
      return new Response(null, { status, headers });
    }

    // `null` means no body, as with `new Response(null)`; without this it would
    // fall through to the JSON default and send the string "null"
    if (body === null) body = "";

    // A promise resolves first, the same as returning one from a route does,
    // so `send(fetch(url))` works without awaiting it yourself.
    if (typeof body?.then === "function") body = await body;

    // A JSX element is a thunk: call it for the HTML, the same as returning it
    // from a route does. Only an element is markup; a plain function is a lazy
    // value, and the string it returns is text like any other.
    if (typeof body === "function") {
      const markup = body.html === true;
      body = body();
      // Absent-only, so an explicit `type('text')` on the chain still wins
      if (markup) setIfAbsent(headers, "content-type", mimes.html);
    }

    // A thunk that returns a promise is an async component. The renderer has no
    // async support anywhere (a nested one renders nothing), so say so.
    if (typeof body?.then === "function") {
      throw new Error(
        "Cannot render an async component: components must be synchronous. " +
          "Await the data before rendering and pass it in as props.",
      );
    }

    // A Reply resolves to its own Response first, then merges below
    if (body instanceof Reply) body = await body.send();

    // A Response carries its own body and status; anything set on this chain
    // (headers, cookies, an explicit status) is applied on top of it.
    if (body instanceof Response) {
      const merged = new Headers(body.headers);
      for (const [key, value] of headers) {
        if (key === "set-cookie") continue;
        merged.set(key, value);
      }
      for (const cookie of headers.getSetCookie?.() ?? []) {
        merged.append("set-cookie", cookie);
      }
      // fetch() already decoded the body but kept the headers that describe the
      // compressed one, and its length would cut the decoded body short
      if (body.url && DECODED.test(merged.get("content-encoding") || "")) {
        merged.delete("content-encoding");
        merged.delete("content-length");
      }
      const res = new Response(body.body, {
        status: this.res.status ?? body.status,
        headers: merged,
      });
      const login = logins.get(body);
      if (login) logins.set(res, login);
      if (buffered.has(body)) buffered.add(res);
      return res;
    }

    // A bucket file: same handling as returning one, including the 404
    if (isBucketFile(body)) {
      return this.file(body);
    }

    // Everything else serializes by shape: Blob, string, bytes, streams,
    // iterables, and JSON as the default.
    const payload = serialize(body, headers);
    const res = new Response(payload, { status, headers });
    if (typeof payload === "string" || payload instanceof Uint8Array) {
      buffered.add(res);
    }
    return res;
  }
}

type Params<K extends keyof Reply> = Reply[K] extends (...args: infer A) => any
  ? A
  : never;

const r = () => new Reply();
export const status = (...args: Params<"status">) => r().status(...args);
export const headers = (...args: Params<"headers">) => r().headers(...args);
export const type = (...args: Params<"type">) => r().type(...args);
export const cache = (...args: Params<"cache">) => r().cache(...args);
export const download = (...args: Params<"download">) => r().download(...args);
export const cookies = (...args: Params<"cookies">) => r().cookies(...args);
export const login = (...args: Params<"login">) => r().login(...args);
export const send = (...args: Params<"send">) => r().send(...args);
export const json = (...args: Params<"json">) => r().json(...args);
export const file = (...args: Params<"file">) => r().file(...args);
export const redirect = (...args: Params<"redirect">) => r().redirect(...args);
export const sse = (...args: Params<"sse">) => r().sse(...args);
