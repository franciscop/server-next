// src/errors/index.ts
var registry = {};
var definition = (code) => registry[code];
var ServerError = class _ServerError extends Error {
  code;
  status;
  hint;
  constructor(code, status2, message = registry[code]?.message ?? code, vars = {}) {
    let messageStr = message;
    if (typeof messageStr !== "string")
      throw Error(`Invalid error ${messageStr}`);
    for (const key in vars) {
      let value = vars[key];
      value = Array.isArray(value) ? value.join(",") : value;
      const regex = new RegExp(`\\{${key}\\}`, "g");
      messageStr = messageStr.replace(regex, () => value);
    }
    super(messageStr);
    this.code = code;
    this.message = messageStr;
    this.status = status2;
    this.hint = registry[code]?.hint;
  }
  static extend(errors) {
    for (const code in errors) {
      const raw = errors[code];
      const def = typeof raw === "string" ? { status: 500, message: raw } : raw;
      registry[code] = def;
      _ServerError[code] = (vars = {}) => new _ServerError(code, def.status, def.message, vars);
    }
    return errors;
  }
};
ServerError.extend({
  NOT_FOUND: {
    status: 404,
    message: "Not Found",
    hint: "No route matched. Register a catch-all last to answer with your own page: `.get(() => <MissingPage />)`, since routes are tried in the order they were added and the first match wins."
  },
  METHOD_NOT_ALLOWED: {
    status: 405,
    message: 'The HTTP method "{method}" is not supported',
    hint: "Only GET, POST, PUT, PATCH, DELETE, HEAD and OPTIONS are routed. A client sending anything else is usually a proxy or a scanner."
  },
  INVALID_URL: {
    status: 400,
    message: "The URL is not validly encoded",
    hint: "The path has a broken percent-encoding ('%E0%A4%A', a bare '%'), so it cannot be decoded to match a route. The client built the URL wrong."
  },
  INVALID_PARAM: {
    status: 400,
    message: 'Invalid parameter "{name}": expected {type}, got "{value}"',
    hint: "A typed route parameter (':id(number)', ':day(date)') is cast from the URL, and a value that cannot be cast is refused here instead of reaching the handler as `undefined`. Drop the type to accept it as a string."
  },
  PATH_TRAVERSAL: {
    status: 400,
    message: "The route param '{param}' tries to climb the path ('{value}')",
    hint: "A route param pointed outside where it belongs. If this route legitimately receives paths, set `security: { traversalProtection: false }`."
  },
  INVALID_REQUEST: {
    status: 422,
    message: "Invalid request {source}",
    hint: "The route's schema rejected the request. The failing fields are on `error.issues`, which a custom `onError` can shape into an API response."
  },
  VALIDATION_FAILED: {
    status: 500,
    message: "Server Error",
    hint: "The handler returned something its own `response` schema rejects, so this is a bug in the route rather than in the request."
  },
  CROSS_SITE: {
    status: 403,
    message: "This request cannot be sent from another site",
    hint: "A page on another site sent this request, and it could be acting as your visitor. If you trust that site, add its origin to `cors`. The log says which one it was."
  },
  RATE_LIMITED: {
    status: 429,
    message: "Too many requests, try again in {seconds}s",
    hint: "This visitor went over the `rateLimit` of the server or of this route. If everyone is refused at once, `ctx.ip` is probably your proxy's address: see `security.trustProxy`."
  },
  BODY_TOO_LARGE: {
    status: 413,
    message: "Request body exceeds the {limit} limit",
    hint: "Raise it with `security: { maxBodySize: '10mb' }`, or `maxBodySize: false` to disable the cap. It only bounds what is held in memory; uploaded files stream to `uploads` and have their own limits."
  },
  BODY_INVALID_JSON: {
    status: 400,
    message: "The request body is not valid JSON",
    hint: "The client sent `Content-Type: application/json` with a body that does not parse. To accept it as it comes, set `parser: 'raw'` on the route."
  },
  BODY_INVALID_MULTIPART: {
    status: 400,
    message: "A multipart/form-data body needs a boundary",
    hint: "The client set `Content-Type: multipart/form-data` by hand. Let it be set automatically (send a FormData and omit the header) so the boundary is included."
  },
  UPLOAD_NOT_CONFIGURED: {
    status: 500,
    message: 'A file ("{name}") was uploaded but `uploads` is not configured',
    hint: "Set `uploads: './uploads'` (or a Bucket) to store files, or `uploads: false` to ignore file fields on purpose."
  },
  UPLOAD_TOO_LARGE: {
    status: 413,
    message: 'File "{name}" is too large ({size} bytes, limit is {limit})',
    hint: "Raise it with `uploads: { bucket, maxFileSize: '50mb' }`. `maxTotalSize` bounds one request's files together, and both default to 10mb and 100mb."
  },
  UPLOAD_TOO_MANY_FILES: {
    status: 413,
    message: "Too many files in one request (the limit is {limit})",
    hint: "Raise it with `uploads: { bucket, maxFiles: 500 }`. It defaults to 100, which bounds how many objects one request can create."
  },
  UPLOAD_TOO_SMALL: {
    status: 400,
    message: 'File "{name}" is too small ({size} bytes, minimum is {limit})',
    hint: "Set or lower `uploads: { bucket, minFileSize: '1kb' }`."
  },
  UPLOAD_NOT_ALLOWED: {
    status: 403,
    message: "Not allowed to upload files here",
    hint: "`uploads: { bucket, validate }` refused this request. Throw your own error from `validate` to say more, or return `true` to allow it."
  },
  UPLOAD_TYPE_NOT_ALLOWED: {
    status: 415,
    message: 'File type not allowed for "{name}" (got "{type}", allowed: {allowed})',
    hint: "`fileType` accepts extensions ('.jpg') and MIME types ('image/jpeg'). It is checked against the file's real format when the bytes identify one, so a mislabelled file is refused even if its name matches."
  },
  AUTH_INVALID_TOKEN: {
    status: 401,
    message: "Invalid Authorization token",
    hint: "The bearer token did not verify: check the issuer and audience, and that the token has not expired."
  },
  AUTH_INVALID_HEADER: {
    status: 401,
    message: "Invalid authorization header {type}, must send 'Bearer {TOKEN}' (with space)",
    hint: "The Authorization header must read `Bearer <token>`, with a space."
  },
  AUTH_INVALID_STATE: {
    status: 403,
    message: "Invalid OAuth state",
    hint: "The OAuth state cookie was missing or did not match. It is signed with `secrets`, lives for 10 minutes, and needs the callback to be on the same origin as the login."
  },
  AUTH_ISSUER_UNREACHABLE: {
    status: 502,
    message: "Cannot reach the OIDC issuer at {url}",
    hint: "The issuer's discovery document or keys could not be fetched. Check the `issuer` URL (it must serve /.well-known/openid-configuration) and that this server has network access to it."
  },
  AUTH_CROSS_SITE: {
    status: 403,
    message: "Cannot sign in from another site",
    hint: "A page on another site sent this login, which could leave the visitor in someone else's account. Put the form on your own site, or use the `token` or `jwt` strategy for a frontend on another one."
  },
  AUTH_NO_CODE: {
    status: 400,
    message: "Missing the OAuth 'code' in the callback URL",
    hint: "The provider redirected back without a `code`. Check the callback URL registered with the provider matches /auth/callback/<name>."
  }
});
var TypedServerError = ServerError;
var errors_default = TypedServerError;

// src/boot/polyfill.ts
var runtime = globalThis;
runtime.env = {};
if (typeof runtime.Netlify !== "undefined") {
  Object.assign(runtime.env, runtime.Netlify.env.toObject());
}
if (typeof process !== "undefined") {
  Object.assign(runtime.env, process.env);
}
if (runtime.navigator?.userAgent === "Cloudflare-Workers") {
  const name = "cloudflare:workers";
  const { env: workers } = await import(name);
  Object.assign(runtime.env, workers);
}

// src/util/duration.ts
var times = /^(-?(?:\d+\.?\d*|\d*\.?\d+)(?:e[-+]?\d+)?)\s*([\p{L}]*)$/iu;
var units = /* @__PURE__ */ Object.create(null);
units.millisecond = units.msec = units.ms = 1e-3;
units.second = units.sec = units.s = units[""] = 1;
units.minute = units.min = units.m = units.s * 60;
units.hour = units.hr = units.h = units.m * 60;
units.day = units.d = units.h * 24;
units.week = units.wk = units.w = units.d * 7;
units.year = units.yr = units.y = units.d * 365.25;
units.month = units.b = units.y / 12;
function parse(str) {
  if (str === null || str === void 0) return null;
  if (typeof str === "number") return str;
  if (typeof str !== "string") {
    throw new Error(`Not a string: ${str} (${typeof str})`);
  }
  const cleaned = str.trim().toLowerCase().replace(/[,_]/g, "");
  const [, value, unit] = times.exec(cleaned) || [];
  if (value === void 0 || unit === void 0) return null;
  const seconds2 = units[unit] ?? units[unit.replace(/s$/, "")];
  if (seconds2 === void 0) return null;
  return Math.round(seconds2 * parseFloat(value) * 1e3) / 1e3;
}

// src/http/createCookies.ts
var EXPIRED = (/* @__PURE__ */ new Date(0)).toUTCString();
function normalizeExpires(expires) {
  if (expires instanceof Date) return expires.toUTCString();
  if (typeof expires === "string" && expires.includes(":")) return expires;
  const seconds2 = parse(expires);
  if (seconds2 === null) {
    throw new Error(`Invalid cookie \`expires\`: "${expires}"`);
  }
  if (seconds2 === 0) return EXPIRED;
  return new Date(Date.now() + seconds2 * 1e3).toUTCString();
}
var clearCookie = (name, domain) => `${name}=; Path=/; Max-Age=0; HttpOnly${domain ? `; Domain=${domain}` : ""}`;
var pendingClear = /* @__PURE__ */ new WeakMap();
var clearOnSend = (ctx, name) => {
  pendingClear.set(ctx, name);
};
var toClear = (ctx) => pendingClear.get(ctx);
function createCookies(key, val) {
  if (val.value === null) val.expires = EXPIRED;
  const { value, path, domain, expires, maxAge, httpOnly, secure, sameSite } = val;
  let str = `${key}=${encodeURIComponent(value ?? "")};Path=${path || "/"}`;
  if (domain) str += `;Domain=${domain}`;
  if (expires !== void 0 && expires !== null)
    str += `;Expires=${normalizeExpires(expires)}`;
  if (typeof maxAge === "number") str += `;Max-Age=${maxAge}`;
  if (httpOnly) str += ";HttpOnly";
  if (secure) str += ";Secure";
  if (sameSite) str += `;SameSite=${sameSite}`;
  return str;
}

// src/http/setIfAbsent.ts
function setIfAbsent(headers2, key, value) {
  if (value && !headers2.has(key)) headers2.set(key, value);
}

// src/boot/devLog.ts
function devLog(scope, message) {
  if (env.NODE_ENV !== "development") return;
  console.log(`[server:${scope}] ${message}`);
}

// src/util/toArray.ts
function toArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? [...value] : [value];
}

// src/auth/jwt.ts
var enc = new TextEncoder();
var dec = new TextDecoder();
var b64url = (data) => {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
var unb64url = (seg) => {
  let b64 = seg.replace(/-/g, "+").replace(/_/g, "/");
  b64 += "=".repeat((4 - b64.length % 4) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};
var decodeJwt = (token) => {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  try {
    return {
      head,
      body,
      sig: unb64url(sig),
      header: JSON.parse(dec.decode(unb64url(head))),
      claims: JSON.parse(dec.decode(unb64url(body)))
    };
  } catch {
    return null;
  }
};
var hmacKey = (secret) => crypto.subtle.importKey(
  "raw",
  enc.encode(secret),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign", "verify"]
);
async function signJwt(payload, secret, expires) {
  const now = Math.floor(Date.now() / 1e3);
  const claims2 = {
    iat: now,
    ...expires ? { exp: now + expires } : {},
    ...payload
  };
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(claims2));
  const data = `${head}.${body}`;
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return `${data}.${b64url(new Uint8Array(sig))}`;
}
async function verifyJwt(token, secret) {
  const t = decodeJwt(token);
  if (!t) return null;
  if (t.header?.alg !== "HS256") return null;
  let ok = false;
  for (const candidate of toArray(secret)) {
    const key = await hmacKey(candidate);
    ok = await crypto.subtle.verify(
      "HMAC",
      key,
      t.sig,
      enc.encode(`${t.head}.${t.body}`)
    );
    if (ok) break;
  }
  if (!ok) return null;
  const payload = t.claims;
  if (payload?.exp && Math.floor(Date.now() / 1e3) >= payload.exp) return null;
  return payload;
}

// src/auth/credential.ts
var NAME = "session";
var inCookie = (s) => s === "session" || s === "cookie";
var isSigned = (s) => s === "cookie" || s === "jwt";
function seconds(expires) {
  const value = Math.round(parse(expires) ?? 0);
  if (value <= 0) throw new Error(`Invalid \`expires\`: "${expires}"`);
  return value;
}
var looksLikeOurs = (token) => decodeJwt(token)?.header?.alg === "HS256";
var authCookie = (ctx, value, expires) => ({
  value,
  path: "/",
  domain: ctx.app.settings.auth?.domain,
  expires,
  httpOnly: true,
  secure: ctx.platform.production,
  sameSite: "Lax"
});
var bearer = (ctx) => {
  const header = ctx.headers.authorization;
  if (!header) return;
  const [type2, token] = header.trim().split(" ");
  if (type2?.toLowerCase() !== "bearer") return;
  if (!token) throw errors_default.AUTH_INVALID_HEADER({ type: type2 });
  return token;
};
async function read(ctx, strategy) {
  const token = inCookie(strategy) ? ctx.cookies[NAME] : bearer(ctx);
  if (!token) return;
  const payload = await verifyJwt(token, ctx.options.secrets);
  const holds = isSigned(strategy) ? payload?.user : payload?.sub;
  if (!payload || !holds) {
    if (!inCookie(strategy)) throw errors_default.AUTH_INVALID_TOKEN();
    clearOnSend(ctx, NAME);
    devLog(
      "auth",
      payload ? `discarded a session cookie that the \`${strategy}\` strategy did not issue` : looksLikeOurs(token) ? "discarded a session cookie signed with a key that is not in SECRETS. If you rotated it, keep the previous value: secrets: [current, previous]" : "discarded a session cookie that was not issued by this app"
    );
    return;
  }
  return payload;
}
var meta = (payload, strategy) => ({
  id: payload.sub,
  issuedAt: new Date(payload.iat * 1e3),
  expiresAt: payload.exp ? new Date(payload.exp * 1e3) : void 0,
  strategy,
  provider: payload.provider
});
var issue = (ctx, payload, expires) => signJwt(payload, ctx.options.secrets[0], seconds(expires));
function validate(strategy, expires, config2) {
  if (!["session", "cookie", "token", "jwt"].includes(strategy)) {
    throw new Error(
      `Unknown strategy "${strategy}"; it takes 'session', 'cookie', 'token' or 'jwt'.`
    );
  }
  seconds(expires);
  const { providers: providers2, onLogin, getUser, toPublicUser } = config2;
  if (onLogin && !providers2) {
    throw new Error(
      "`onLogin` only runs for `providers`, and there are none. With your own login route, do it there before `login(user.id)`."
    );
  }
  if (providers2 && getUser && !onLogin) {
    throw new Error(
      "`providers` with a `getUser` need an `onLogin`: something has to turn the profile into the id that it receives."
    );
  }
  if (onLogin && !getUser) {
    throw new Error(
      "`onLogin` needs a `getUser`: something has to resolve the id it returns."
    );
  }
  if (isSigned(strategy)) {
    if (getUser && !toPublicUser) {
      throw new Error(
        `The \`${strategy}\` strategy signs the user into the credential, so it needs a \`toPublicUser\` to say what goes in. Signing the whole row would publish whatever else is on it.`
      );
    }
  } else if (!getUser) {
    throw new Error(
      `The \`${strategy}\` strategy puts an id in the credential, so it needs a \`getUser\` to resolve it. With no database, use \`cookie\` or \`jwt\`.`
    );
  }
}
var publicProfile = ({
  id,
  provider,
  email,
  emailVerified,
  name,
  username,
  avatar
}) => ({
  id,
  provider,
  email,
  emailVerified,
  name,
  username,
  avatar
});
async function idPayload({ getUser, toPublicUser }, strategy, ctx, id) {
  if (!isSigned(strategy)) return { sub: id };
  const user = await getUser(id, ctx);
  if (user === void 0 || user === null) {
    throw new Error(`getUser returned nothing for the id "${id}" signing in`);
  }
  return { user: await toPublicUser(user) };
}
async function credentialPayload(config2, strategy, ctx, profile) {
  const { onLogin, getUser } = config2;
  if (!getUser) return { user: publicProfile(profile) };
  const id = await onLogin(profile, ctx);
  if (id === void 0 || id === null) {
    throw new Error("`onLogin` must return the id the credential points at");
  }
  return idPayload(config2, strategy, ctx, String(id));
}

// src/auth/login.ts
var logins = /* @__PURE__ */ new WeakMap();
var fromOtherSite = ({ method, headers: headers2 }) => method !== "get" && headers2["sec-fetch-site"] === "cross-site";
async function applyLogin(res, ctx) {
  const login2 = logins.get(res);
  if (!login2) return res;
  const issue2 = ctx.app.settings.auth?.login;
  if (!issue2) {
    throw new Error(
      "`login()` needs `auth: { getUser }`, to turn the id back into your user on the next requests."
    );
  }
  const { id, data, redirect: redirect2 } = login2;
  const { token, cookie } = await issue2(ctx, id);
  if (cookie && fromOtherSite(ctx)) {
    const error = errors_default.AUTH_CROSS_SITE();
    const from = ctx.headers.origin ?? "another site";
    console.warn(
      `[server:auth] Refused the login at ${ctx.url.pathname} from ${from}.
  ${error.hint}`
    );
    throw error;
  }
  if (!cookie && data && "token" in data) {
    throw new Error("`token` in the data of `login()` is reserved, rename it.");
  }
  const { status: status2, headers: headers2 } = res;
  setIfAbsent(headers2, "cache-control", "no-store");
  if (cookie) headers2.append("set-cookie", createCookies(NAME, cookie));
  if (redirect2) {
    if (!cookie) {
      headers2.set("location", `${headers2.get("location")}#token=${token}`);
    }
    return new Response(null, { status: status2, headers: headers2 });
  }
  const body = cookie ? data : { token, ...data };
  if (!body) return new Response(null, { status: status2, headers: headers2 });
  if ([204, 205, 304].includes(status2)) {
    throw new Error(
      `A ${status2} has no body, and \`login()\` has to send one here.`
    );
  }
  setIfAbsent(headers2, "content-type", "application/json");
  return new Response(JSON.stringify(body), { status: status2, headers: headers2 });
}

// src/boot/shape.ts
var isString = ["a string", (v) => typeof v === "string"];
var isNumber = [
  "a number",
  (v) => typeof v === "number" && !Number.isNaN(v)
];
var isBoolean = ["true or false", (v) => typeof v === "boolean"];
var isTrue = ["true", (v) => v === true];
var isFalse = ["false", (v) => v === false];
var isFunction = ["a function", (v) => typeof v === "function"];
var isArray = ["an array", Array.isArray];
var isObject = [
  "an object",
  (v) => typeof v === "object" && v !== null && !Array.isArray(v)
];
var is = (text) => [`"${text}"`, (v) => v === text];
function describe(value) {
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "function") return "a function";
  if (value === null || typeof value !== "object") return String(value);
  if (Array.isArray(value)) return "an array";
  const name = value.constructor?.name;
  return !name || name === "Object" ? "an object" : `a ${name}`;
}
function shape(name, kinds) {
  const list = Object.entries(kinds);
  return (options, where = `\`${name}\``) => {
    for (const [key, value] of Object.entries(options)) {
      if (value === void 0 || Object.hasOwn(kinds, key)) continue;
      const valid = Object.keys(kinds).join("`, `");
      throw new Error(
        `Unknown option \`${key}\` in ${where}. Use \`${valid}\`.`
      );
    }
    for (const [key, accepted] of list) {
      const value = options[key];
      if (value === void 0 || !accepted.length) continue;
      if (accepted.some(([, test]) => test(value))) continue;
      const names = accepted.map(([one]) => one);
      const last = names.pop();
      const expected = names.length ? `${names.join(", ")} or ${last}` : last;
      throw new Error(
        `\`${key}\` in ${where} must be ${expected}, got ${describe(value)}.`
      );
    }
  };
}

// src/body/bucket.ts
import { FS } from "bucket";
var isBucketFile = (value) => Boolean(value) && typeof value.stream === "function" && typeof value.bytes === "function" && typeof value.exists === "function" && typeof value.name === "string";
var paths = /* @__PURE__ */ new WeakMap();
function folder(root) {
  const bucket2 = FS(root);
  if (typeof Bun === "undefined") return bucket2;
  const base3 = Bun.fileURLToPath(Bun.pathToFileURL(root));
  const open = bucket2.file.bind(bucket2);
  bucket2.file = (name) => {
    const file2 = open(name);
    paths.set(file2, `${base3}/${file2.path}`);
    return file2;
  };
  return bucket2;
}
function bunStream(file2, start, end) {
  const path = paths.get(file2);
  return path ? Bun.file(path).slice(start, end).stream() : void 0;
}
function bucket(root, option = "bucket") {
  if (!root) return;
  if (typeof root === "string") return folder(root);
  if (typeof root.file === "function") return root;
  throw new Error(
    `\`${option}\` must be a folder path or a bucket, got ${describe(root)}.`
  );
}

// src/http/etag.ts
function etag(bytes) {
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `"${bytes.length.toString(16)}-${(h >>> 0).toString(16)}"`;
}
var fileTagged = /* @__PURE__ */ new WeakSet();
var buffered = /* @__PURE__ */ new WeakSet();
function fileTag(path, size, modified) {
  const name = etag(new TextEncoder().encode(path)).slice(1, -1);
  const stamp = (modified?.getTime() ?? 0).toString(16);
  return `"${size.toString(16)}-${stamp}-${name}"`;
}
function hasTag(known = "", tag) {
  const bare2 = (value) => value.trim().replace(/^W\//, "");
  return String(known).split(",").map(bare2).includes(bare2(tag));
}

// src/http/cache.ts
function resolveCache(value) {
  if (value === false || value === 0) return "no-store";
  if (typeof value === "number") return `public, max-age=${Math.round(value)}`;
  if (typeof value !== "string") return null;
  const seconds2 = parse(value);
  if (seconds2 !== null && seconds2 >= 0) {
    return `public, max-age=${Math.round(seconds2)}`;
  }
  if (/^\s*-?\.?\d/.test(value))
    throw new Error(`Invalid \`cache\`: "${value}"`);
  return value.trim() || null;
}
var isPersonal = (out, ctx) => Boolean(
  ctx.user || ctx.headers.authorization || out.headers.has("set-cookie") || toClear(ctx)
);
function cacheFor(out, ctx) {
  const { cache: cache3 } = ctx.options;
  const value = resolveCache(cache3);
  if (!value || value === cache3 || !isPersonal(out, ctx)) return value;
  return value.replace(/^public/, "private");
}
function notModified(from) {
  const headers2 = new Headers(from);
  headers2.delete("content-length");
  return new Response(null, { status: 304, headers: headers2 });
}
async function applyCache(out, ctx) {
  const automatic = ctx.options.security.etag;
  if (!automatic && fileTagged.has(out)) out.headers.delete("etag");
  if (ctx.method !== "get" && ctx.method !== "head") return out;
  if (out.status !== 200 && out.status !== 206) return out;
  setIfAbsent(out.headers, "cache-control", cacheFor(out, ctx));
  if (out.status === 206) return out;
  const known = ctx.headers["if-none-match"];
  const own = out.headers.get("etag");
  if (own) {
    if (!hasTag(known, own)) return out;
    out.body?.cancel().catch(() => {
    });
    return notModified(out.headers);
  }
  if (!automatic || !buffered.has(out)) return out;
  const bytes = new Uint8Array(await out.arrayBuffer());
  const tag = etag(bytes);
  const headers2 = new Headers(out.headers);
  headers2.set("etag", tag);
  if (hasTag(known, tag)) return notModified(headers2);
  return new Response(bytes, { status: 200, headers: headers2 });
}

// src/http/mimes.ts
import { mimes as base } from "bucket";
var mimes = {};
for (const ext in base) {
  const type2 = base[ext];
  mimes[ext] = type2.startsWith("text/") ? `${type2}; charset=utf-8` : type2;
}
var mimes_default = mimes;
var mimeOf = (path) => {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext ? mimes[ext] : void 0;
};

// src/http/parseHeaders.ts
var headerValue = (value) => (Array.isArray(value) ? value[0] : value) || "";
var parseHeaders_default = (raw) => {
  const headers2 = {};
  raw.forEach((value, originalKey) => {
    const key = originalKey.toLowerCase();
    if (headers2[key]) {
      if (!Array.isArray(headers2[key])) {
        headers2[key] = [headers2[key]];
      }
      headers2[key].push(value);
    } else {
      headers2[key] = value;
    }
  });
  return headers2;
};

// src/http/parseRange.ts
function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;
  let start;
  let end;
  if (rawStart === "") {
    const n = Number(rawEnd);
    if (n <= 0) return "unsatisfiable";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? size - 1 : Number(rawEnd);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (size === 0 || start > end || start >= size) return "unsatisfiable";
  return { start, end: Math.min(end, size - 1) };
}

// src/http/requestedPart.ts
function requestedPart(headers2, tag, size) {
  if (hasTag(headers2["if-none-match"], tag)) return null;
  const version = headerValue(headers2["if-range"]);
  if (version && version !== tag) return null;
  return parseRange(headerValue(headers2.range), size);
}

// src/http/disposition.ts
var encodeExt = (name) => encodeURIComponent(name).replace(
  /['()*]/g,
  (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
);
function disposition(name, type2 = "attachment") {
  if (!name) return type2;
  const clean2 = name.replace(/[\r\n]/g, "").split(/[\\/]/).pop() || "";
  if (!clean2) return type2;
  const ascii2 = clean2.replace(/[^\x20-\x7e]/g, "?");
  const value = `${type2}; filename="${ascii2.replace(/["\\]/g, "\\$&")}"`;
  if (clean2 === ascii2) return value;
  return `${value}; filename*=UTF-8''${encodeExt(clean2)}`;
}

// src/http/fileType.ts
function fileType(file2) {
  return file2.type || mimeOf(file2.path || file2.name || "");
}

// src/http/wholeFile.ts
async function wholeFile(file2, size, tag, request = {}) {
  const known = hasTag(request["if-none-match"], tag);
  if (!file2.slice || known) return { body: file2.stream() };
  const native = bunStream(file2, 0, size);
  if (native) return { body: native, length: size };
  const reader = file2.slice(0, size).stream().getReader();
  let first;
  try {
    first = await reader.read();
  } catch (error) {
    if (error.code !== "INVALID_CONTENT") throw error;
    return { body: file2.stream() };
  }
  const body = new ReadableStream({
    async pull(controller) {
      const { done: done3, value } = first ?? await reader.read();
      first = void 0;
      if (done3) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason)
  });
  return { body, length: size };
}

// src/util/bytes.ts
var UNITS = ["b", "kb", "mb", "gb", "tb"];
function parseBytes(value) {
  if (typeof value === "number") return value;
  const units2 = {
    b: 1,
    kb: 1024,
    mb: 1024 ** 2,
    gb: 1024 ** 3,
    tb: 1024 ** 4
  };
  const match = value.toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|tb)$/);
  if (!match) throw new Error(`Invalid size: "${value}"`);
  return parseFloat(match[1]) * (units2[match[2]] ?? 1);
}
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0b";
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    UNITS.length - 1
  );
  const value = bytes / 1024 ** i;
  const rounded = i === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded}${UNITS[i]}`;
}

// src/body/bodyLimit.ts
var INF = Number.POSITIVE_INFINITY;
var DEFAULT_MAX = "1mb";
var resolveMax = (max) => max === false ? INF : parseBytes(max == null ? DEFAULT_MAX : max);
var tooLarge = (max) => errors_default.BODY_TOO_LARGE({ limit: formatBytes(max) });

// src/http/security.ts
var checkSecurity = shape("security", {
  trustProxy: [isBoolean, isString],
  frameGuard: [isBoolean, isString],
  noSniff: [isBoolean],
  referrerPolicy: [isBoolean, isString],
  hsts: [isBoolean, isString],
  csrf: [isBoolean],
  traversalProtection: [isBoolean],
  maxBodySize: [isNumber, isString, isFalse],
  etag: [isBoolean],
  // Off by default, so there is nothing that `true` could turn on
  csp: [isString, isFalse],
  coop: [isString, isFalse],
  corp: [isString, isFalse],
  permissionsPolicy: [isString, isFalse]
});
function resolveSecurity(security) {
  if (typeof (security ?? {}) !== "object") {
    throw new Error(
      `\`security\` takes an object, got ${security}. The defaults are always on: turn off only what you need, like \`security: { hsts: false }\`.`
    );
  }
  const o = security ?? {};
  checkSecurity(o);
  const val = (v, def) => v === false ? null : v === true || v == null ? def : v;
  const map = {
    "x-frame-options": val(o.frameGuard, "SAMEORIGIN"),
    "x-content-type-options": o.noSniff === false ? null : "nosniff",
    "referrer-policy": val(o.referrerPolicy, "strict-origin-when-cross-origin"),
    // Opt-in: default off
    "content-security-policy": val(o.csp, null),
    "cross-origin-opener-policy": val(o.coop, null),
    "cross-origin-resource-policy": val(o.corp, null),
    "permissions-policy": o.permissionsPolicy || null
  };
  const headers2 = {};
  for (const key in map) {
    const value = map[key];
    if (value) headers2[key] = value;
  }
  return {
    // 'true'/'false' arrive from an environment variable, which has no booleans
    trustProxy: o.trustProxy === "true" ? true : o.trustProxy === "false" ? false : o.trustProxy ?? true,
    csrf: o.csrf !== false,
    traversalProtection: o.traversalProtection !== false,
    // Cap on the bytes buffered per request (see bodyLimit); `false` is Infinity
    maxBodySize: resolveMax(o.maxBodySize),
    etag: o.etag !== false,
    headers: headers2,
    hsts: val(o.hsts, "max-age=15552000; includeSubDomains")
  };
}
var CLIMBS = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
var ABSOLUTE = /^(?:[\\/]|[a-zA-Z]:)/;
function checkTraversal(params, ctx) {
  if (!ctx.options.security?.traversalProtection) return;
  for (const param in params) {
    const value = params[param];
    if (typeof value !== "string") continue;
    if (CLIMBS.test(value) || ABSOLUTE.test(value)) {
      throw errors_default.PATH_TRAVERSAL({ param, value });
    }
  }
}
function applySecurity(res, ctx) {
  const security = ctx.options.security;
  if (!security) return;
  for (const key in security.headers) {
    setIfAbsent(res.headers, key, security.headers[key]);
  }
  setIfAbsent(res.headers, "strict-transport-security", security.hsts);
}

// src/util/isReadableStream.ts
function isReadableStream(obj) {
  return obj !== null && typeof obj === "object" && typeof obj.pipe === "function" && typeof obj.read === "function" && typeof obj.on === "function";
}

// src/util/iteratorToReadable.ts
var enc2 = new TextEncoder();
function iteratorToReadable(iterable) {
  const iterator = iterable[Symbol.asyncIterator]?.() ?? iterable[Symbol.iterator]();
  let cancelled = false;
  return new ReadableStream({
    async pull(controller) {
      try {
        const { value, done: done3 } = await iterator.next();
        if (cancelled) return;
        if (done3) {
          controller.close();
          return;
        }
        controller.enqueue(
          value instanceof Uint8Array ? value : enc2.encode(typeof value === "string" ? value : String(value))
        );
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel(reason) {
      cancelled = true;
      await iterator.return?.(reason);
    }
  });
}

// src/util/toWeb.ts
function toWeb(nodeStream) {
  if (typeof ReadableStream === "undefined") {
    throw new Error("Environment not supported, please report this as a bug");
  }
  return new ReadableStream({
    start(controller) {
      let done3 = false;
      const finish = (error) => {
        if (done3) return;
        done3 = true;
        if (error) controller.error(error);
        else controller.close();
      };
      const closed = () => {
        if (nodeStream.destroyed) {
          finish(new Error("The stream was destroyed before it ended"));
        }
      };
      nodeStream.on("data", (chunk) => {
        if (done3) return;
        controller.enqueue(chunk);
        if ((controller.desiredSize ?? 0) <= 0) nodeStream.pause();
      });
      nodeStream.on("end", () => finish());
      nodeStream.on("error", finish);
      nodeStream.on("close", closed);
      closed();
    },
    pull() {
      nodeStream.resume();
    },
    cancel() {
      nodeStream.destroy();
    }
  });
}

// src/pipeline/serialize.ts
function fill(headers2, type2, length) {
  setIfAbsent(headers2, "content-type", type2);
  if (length != null) setIfAbsent(headers2, "content-length", String(length));
}
function serialize(body, headers2) {
  if (body instanceof Blob) {
    fill(headers2, body.type);
    return body;
  }
  if (typeof body === "string") {
    fill(headers2, mimes_default.text, Buffer.byteLength(body));
    return body;
  }
  if (body instanceof Uint8Array) {
    fill(headers2, null, body.length);
    return body;
  }
  if (typeof body?.getReader === "function") return body;
  if (isReadableStream(body)) return toWeb(body);
  if (body?.[Symbol.asyncIterator] || !Array.isArray(body) && body?.[Symbol.iterator]) {
    return iteratorToReadable(body);
  }
  const payload = JSON.stringify(body);
  fill(headers2, "application/json", Buffer.byteLength(payload));
  return payload;
}

// src/http/sse.ts
var PING = 15e3;
var ENDED = "server-sse-ended";
var isEnded = (ctx) => ctx.headers["last-event-id"] === ENDED;
var encoder = new TextEncoder();
function format(event, data) {
  if (event !== void 0 && /[\r\n]/.test(event)) {
    throw new Error(`An SSE event name cannot have line breaks: "${event}"`);
  }
  const text = typeof data === "string" ? data : JSON.stringify(data) ?? "";
  let out = event === void 0 ? "" : `event: ${event}
`;
  for (const line of text.split(/\r\n|\r|\n/)) out += `data: ${line}
`;
  return `${out}
`;
}
var streams = /* @__PURE__ */ new WeakMap();
function createSse(start, init) {
  let controller;
  let closed = false;
  let cleanup;
  const run2 = (fn) => {
    if (typeof fn !== "function") return;
    Promise.resolve().then(fn).catch((error) => console.error("[server:error] sse cleanup:", error));
  };
  const write = (chunk) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(chunk));
    } catch {
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(ping);
    try {
      controller.close();
    } catch {
    }
    run2(cleanup);
  };
  const end = () => {
    write(`id: ${ENDED}

`);
    close();
  };
  const fail = (error) => {
    console.error("[server:error] sse:", error);
    close();
  };
  const body = new ReadableStream({
    start(c) {
      controller = c;
    },
    cancel: close
  });
  const ping = setInterval(() => write(": ping\n\n"), PING);
  const send2 = ((...args) => {
    const [event, data] = args.length > 1 ? [args[0], args[1]] : [void 0, args[0]];
    write(format(event, data));
  });
  try {
    const result = start(send2, end);
    Promise.resolve(result).then((fn) => {
      if (closed) run2(fn ?? void 0);
      else cleanup = fn ?? void 0;
    }, fail);
  } catch (error) {
    fail(error);
  }
  const res = new Response(body, init);
  streams.set(res, close);
  return res;
}
function wireSse(res, ctx) {
  const close = streams.get(res);
  if (!close) return;
  if (ctx.signal.aborted) return close();
  ctx.signal.addEventListener("abort", close, { once: true });
}

// src/reply.ts
var EXPIRED2 = (/* @__PURE__ */ new Date(0)).toUTCString();
var DECODED = /^(br|deflate|gzip|x-gzip|zstd)$/i;
var diskFile = async (path) => {
  const { basename, dirname, resolve } = await import("path");
  const full = resolve(path);
  return bucket(dirname(full)).file(basename(full));
};
var Reply = class _Reply {
  res;
  // The type came from download()'s name, so a file's own type replaces it
  guessed = false;
  pending;
  constructor() {
    this.res = {
      headers: new Headers()
    };
  }
  status(status2) {
    this.res.status = status2;
    return this;
  }
  type(type2) {
    if (!type2) return this;
    type2 = mimes_default[type2.replace(/^\./, "")] || type2;
    this.res.headers.set("content-type", type2);
    this.guessed = false;
    return this;
  }
  download(name) {
    const ext = name?.split(".").pop();
    if (ext && !this.res.headers.get("content-type")) {
      this.type(ext);
      this.guessed = true;
    }
    return this.headers("content-disposition", disposition(name));
  }
  headers(key, value) {
    if (typeof key !== "string") {
      Object.entries(key).map(([key2, value2]) => this.headers(key2, value2));
      return this;
    }
    if (value === void 0) return this;
    if (key.toLowerCase() === "content-type") this.guessed = false;
    if (Array.isArray(value)) {
      this.res.headers.delete(key);
      for (const val of value) this.res.headers.append(key, val);
      return this;
    }
    if (key.toLowerCase() === "set-cookie") {
      this.res.headers.append(key, value);
    } else {
      this.res.headers.set(key, value);
    }
    return this;
  }
  cache(value) {
    const resolved = resolveCache(value);
    if (resolved) this.res.headers.set("cache-control", resolved);
    return this;
  }
  cookies(key, value) {
    if (typeof key === "object") {
      Object.entries(key).map(([key2, value2]) => this.cookies(key2, value2));
      return this;
    }
    if (Array.isArray(value)) {
      Object.values(value).map((val) => this.cookies(key, val));
      return this;
    }
    if (value === null) return this.cookies(key, { expires: EXPIRED2 });
    if (typeof value !== "object") return this.cookies(key, { value });
    return this.headers("set-cookie", createCookies(key, value));
  }
  // Signs someone in: sends the credential that `auth` reads afterwards. The
  // data is only answered, never stored in it.
  login(id, data) {
    const valid = ["string", "number", "bigint"].includes(typeof id);
    if (!valid || id === "" || Number.isNaN(id)) {
      throw new Error(
        `\`login()\` needs the id of a user, got ${describe(id)}`
      );
    }
    if (data !== void 0 && (!data || data.constructor !== Object)) {
      throw new Error(
        `The data of \`login()\` must be a plain object, got ${describe(data)}`
      );
    }
    this.pending = { id: String(id), data };
    return this;
  }
  // login() sends the body, so a second one would replace it
  checkBody(name) {
    if (!this.pending) return;
    throw new Error(
      `\`.${name}()\` cannot follow \`login()\`. To send data, use its second argument: \`login(user.id, { name: user.name })\`.`
    );
  }
  json(body) {
    this.checkBody("json");
    if (body === void 0) body = null;
    setIfAbsent(this.res.headers, "content-type", "application/json");
    return this.send(JSON.stringify(body));
  }
  // Server-sent events: an open stream the start callback pushes into
  sse(start) {
    this.checkBody("sse");
    const { status: status2 = 200, headers: headers2 } = this.res;
    setIfAbsent(headers2, "content-type", "text/event-stream");
    setIfAbsent(headers2, "cache-control", "no-cache");
    setIfAbsent(headers2, "x-accel-buffering", "no");
    return createSse(start, { status: status2, headers: headers2 });
  }
  redirect(path) {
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
  typeOfFile(type2) {
    const explicit = this.res.headers.has("content-type") && !this.guessed;
    return explicit ? this : this.type(type2);
  }
  async file(path, { name, seek } = {}) {
    this.checkBody("file");
    if (name) {
      const current = this.res.headers.get("content-disposition");
      const saved = /^attachment/i.test(current || "");
      const value = disposition(name, saved ? "attachment" : "inline");
      this.headers("content-disposition", value);
    }
    if (typeof path === "string" && CLIMBS.test(path)) {
      return new Response(null, { status: 404 });
    }
    const source = typeof path === "string" ? await diskFile(path) : path;
    const info = source.info ? await source.info() : null;
    if (!info && (source.info || !await source.exists())) {
      return new Response(null, { status: 404 });
    }
    const ctype = fileType(source) || info?.type || void 0;
    this.typeOfFile(ctype);
    const { status: status2 = 200, headers: headers2 } = this.res;
    if (!info || status2 !== 200) return this.send(source.stream());
    const { size, modified } = info;
    const key = typeof path === "string" ? path : path.path;
    const own = headers2.has("etag");
    setIfAbsent(headers2, "etag", fileTag(key, size, modified));
    const send2 = async (body) => {
      const res = await this.send(body);
      if (!own) fileTagged.add(res);
      return res;
    };
    const tag = headers2.get("etag");
    const whole = async () => {
      const { body, length } = await wholeFile(source, size, tag, seek);
      if (length != null) this.headers("content-length", String(length));
      return send2(body);
    };
    if (!seek || !source.slice) return whole();
    this.headers("accept-ranges", "bytes");
    const part = requestedPart(seek, tag, size);
    if (!part) return whole();
    if (part === "unsatisfiable") {
      this.status(416).headers("content-range", `bytes */${size}`);
      return send2();
    }
    const { start, end } = part;
    this.status(206).headers({
      "content-range": `bytes ${start}-${end}/${size}`,
      "content-length": String(end - start + 1)
    });
    const native = bunStream(source, start, end + 1);
    return send2(native ?? source.slice(start, end + 1).stream());
  }
  // Accepts everything a route can return, so `send(x)` and `return x` agree.
  // Async because a bucket file has to be read before its status is known;
  // routes await whatever they return, so this is invisible in normal use.
  async send(input = "") {
    const { status: status2 = 200, headers: headers2 } = this.res;
    if (this.pending) {
      if (input !== "") this.checkBody("send");
      const res2 = new Response(null, { status: status2, headers: headers2 });
      logins.set(res2, this.pending);
      return res2;
    }
    let body = input;
    if (status2 === 101 || status2 === 204 || status2 === 205 || status2 === 304) {
      return new Response(null, { status: status2, headers: headers2 });
    }
    if (body === null) body = "";
    if (typeof body?.then === "function") body = await body;
    if (typeof body === "function") {
      const markup = body.html === true;
      body = body();
      if (markup) setIfAbsent(headers2, "content-type", mimes_default.html);
    }
    if (typeof body?.then === "function") {
      throw new Error(
        "Cannot render an async component: components must be synchronous. Await the data before rendering and pass it in as props."
      );
    }
    if (body instanceof _Reply) body = await body.send();
    if (body instanceof Response) {
      const merged = new Headers(body.headers);
      for (const [key, value] of headers2) {
        if (key === "set-cookie") continue;
        merged.set(key, value);
      }
      for (const cookie of headers2.getSetCookie?.() ?? []) {
        merged.append("set-cookie", cookie);
      }
      if (body.url && DECODED.test(merged.get("content-encoding") || "")) {
        merged.delete("content-encoding");
        merged.delete("content-length");
      }
      const res2 = new Response(body.body, {
        status: this.res.status ?? body.status,
        headers: merged
      });
      const login2 = logins.get(body);
      if (login2) logins.set(res2, login2);
      if (buffered.has(body)) buffered.add(res2);
      return res2;
    }
    if (isBucketFile(body)) {
      return this.file(body);
    }
    const payload = serialize(body, headers2);
    const res = new Response(payload, { status: status2, headers: headers2 });
    if (typeof payload === "string" || payload instanceof Uint8Array) {
      buffered.add(res);
    }
    return res;
  }
};
var r = () => new Reply();
var status = (...args) => r().status(...args);
var headers = (...args) => r().headers(...args);
var type = (...args) => r().type(...args);
var cache = (...args) => r().cache(...args);
var download = (...args) => r().download(...args);
var cookies = (...args) => r().cookies(...args);
var login = (...args) => r().login(...args);
var send = (...args) => r().send(...args);
var json = (...args) => r().json(...args);
var file = (...args) => r().file(...args);
var redirect = (...args) => r().redirect(...args);
var sse = (...args) => r().sse(...args);

// src/http/rateLimit.ts
function parseRateLimit(value) {
  if (typeof value !== "string") return null;
  const [, max, amount = "1", unit] = /^\s*(\d+)\s*\/\s*(\d+(?:\.\d+)?)?\s*([a-z]+)\s*$/i.exec(value) || [];
  const seconds2 = parse(`${amount}${unit}`);
  return Number(max) && seconds2 ? { max: Number(max), seconds: seconds2 } : null;
}
function group(ip) {
  if (!ip.includes(":")) return ip;
  const [start, end] = ip.split("::");
  const parts = start ? start.split(":") : [];
  if (end !== void 0) {
    const last = end ? end.split(":") : [];
    while (parts.length + last.length < 8) parts.push("0");
    parts.push(...last);
  }
  return parts.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":");
}
var warned = false;
function visitor(ctx) {
  const id = ctx.user?.id ?? ctx.auth?.id ?? ctx.user?.sub;
  if (id !== void 0 && id !== null) return `user:${id}`;
  if (!ctx.ip && !warned) {
    warned = true;
    console.warn(
      "[server:rateLimit] This platform does not give the visitor's IP, so all the logged out visitors share one limit."
    );
  }
  return `ip:${group(ctx.ip)}`;
}
var windows = /* @__PURE__ */ new WeakMap();
var retryAfter = /* @__PURE__ */ new WeakMap();
function checkRateLimit(ctx, route) {
  const limit = parseRateLimit(ctx.options.rateLimit);
  if (!limit) return;
  const owner = route.options.rateLimit === void 0 ? ctx.app : route;
  const now = Date.now();
  let window = windows.get(owner);
  if (!window || now >= window.ends) {
    window = { ends: now + limit.seconds * 1e3, counts: /* @__PURE__ */ new Map() };
    windows.set(owner, window);
  }
  const key = visitor(ctx);
  const count = window.counts.get(key) ?? 0;
  if (count >= limit.max) {
    const seconds2 = Math.ceil((window.ends - now) / 1e3);
    retryAfter.set(ctx, seconds2);
    throw errors_default.RATE_LIMITED({ seconds: String(seconds2) });
  }
  window.counts.set(key, count + 1);
}
function applyRetryAfter(res, ctx) {
  const seconds2 = retryAfter.get(ctx);
  if (!seconds2 || res.status !== 429) return;
  setIfAbsent(res.headers, "retry-after", String(seconds2));
}

// src/boot/checks.ts
var isRateLimit = [
  'a limit like "100/minute"',
  (v) => parseRateLimit(v) !== null
];
var checkOptions = shape("server()", {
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
    ["a numeric string", (v) => typeof v === "string" && /^\d*$/.test(v)]
  ],
  public: [],
  rateLimit: [isRateLimit, isFalse],
  secrets: [isString, isArray],
  security: [],
  uploads: []
});
var isSchema = [
  "a Standard Schema, like one from zod (3.24 or later), valibot or arktype",
  (v) => typeof v?.["~standard"]?.validate === "function"
];
var checkRouteOptions = shape("a route", {
  body: [isSchema],
  cache: [isString, isNumber, isFalse],
  openapi: [isObject, isFalse],
  params: [isSchema],
  parser: [is("auto"), is("raw"), is("stream")],
  query: [isSchema],
  rateLimit: [isRateLimit, isFalse],
  response: [isSchema],
  uploads: []
});
var checkRouteOpenapi = shape("openapi", {
  tags: [isString, isArray],
  title: [isString],
  description: [isString]
});
function checkMiddleware(fn, where) {
  if (typeof fn !== "function") {
    throw new Error(`${where} takes functions, got ${describe(fn)}.`);
  }
  if (fn.length > 2) {
    throw new Error(
      `${where} got a function with ${fn.length} arguments, like an Express middleware. It is only given \`ctx\`: return a reply to answer the request, or nothing to continue to the next function.` + (fn.length === 4 ? " To handle errors, use the `onError` option." : "")
    );
  }
}
function checkUse(args) {
  if (typeof args[0] !== "string") return;
  throw new Error(
    `.use() takes no path, got "${args[0]}". Write the full path in each route of the router, and put a middleware for only some routes in a router with them.`
  );
}
var PARAM = /^:[^()]+(\((string|number|date)\))?\??$/;
function checkPath(method, path) {
  const where = `.${method}("${path}")`;
  if (method === "socket") {
    if (["open", "message", "close"].includes(path)) return;
    throw new Error(
      `${where} never runs. The events are "open", "message" and "close".`
    );
  }
  for (const part of path.split("/")) {
    if (!part.startsWith(":") || PARAM.test(part)) continue;
    throw new Error(
      `Invalid parameter "${part}" in ${where}. Use \`:name\`, \`:name(number)\` or \`:name(date)\`, and a \`params\` schema for the rest.`
    );
  }
}
function checkUnused(method, options) {
  if (method === "socket" && (options.rateLimit || options.cache !== void 0)) {
    const key = options.rateLimit ? "rateLimit" : "cache";
    throw new Error(`Sockets are not requests, so they take no \`${key}\`.`);
  }
  if ((method === "get" || method === "head") && options.body) {
    throw new Error(
      `A .${method}() request has no body, so its \`body\` schema cannot run. Use a \`query\` schema for what comes in the URL.`
    );
  }
}
function checkRoute(where, options, fns) {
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

// src/body/sniff.ts
var ascii = (text) => [...text].map((char) => char.charCodeAt(0));
var SIGNATURES = [
  {
    type: "image/png",
    magic: [137, 80, 78, 71, 13, 10, 26, 10]
  },
  { type: "image/jpeg", magic: [255, 216, 255] },
  { type: "image/gif", magic: ascii("GIF87a") },
  { type: "image/gif", magic: ascii("GIF89a") },
  // RIFF containers: the format is at byte 8, so the whole thing is one match
  {
    type: "image/webp",
    magic: [...ascii("RIFF"), null, null, null, null, ...ascii("WEBP")]
  },
  {
    type: "audio/wav",
    magic: [...ascii("RIFF"), null, null, null, null, ...ascii("WAVE")]
  },
  { type: "image/bmp", magic: ascii("BM") },
  { type: "image/tiff", magic: [73, 73, 42, 0] },
  { type: "image/tiff", magic: [77, 77, 0, 42] },
  { type: "image/vnd.microsoft.icon", magic: [0, 0, 1, 0] },
  { type: "application/pdf", magic: ascii("%PDF-") },
  { type: "application/zip", magic: [80, 75, 3, 4] },
  { type: "application/gzip", magic: [31, 139] },
  { type: "video/mp4", magic: ascii("ftyp"), offset: 4 },
  { type: "video/webm", magic: [26, 69, 223, 163] },
  { type: "audio/ogg", magic: ascii("OggS") },
  { type: "audio/mpeg", magic: ascii("ID3") }
];
var BRANDS = [
  [/^avi[fs]/, "image/avif"],
  [/^he[iv][cmsx]/, "image/heic"],
  [/^qt/, "video/quicktime"],
  [/^M4[ABP]/, "audio/mp4"],
  [/^M4V/, "video/x-m4v"],
  [/^3g2/, "video/3gpp2"],
  [/^3g/, "video/3gpp"]
];
var brandType = (brand) => BRANDS.find(([regex]) => regex.test(brand))?.[1];
function mp4Type(head) {
  const size = new DataView(head.buffer, head.byteOffset).getUint32(0);
  const text = String.fromCharCode(
    ...head.subarray(0, Math.min(size, HEAD_SIZE))
  );
  const main = text.slice(8, 12);
  if (/^m[is]f1/.test(main)) {
    const others = text.slice(16).match(/.{4}/gs) ?? [];
    const image = others.map(brandType).find((t) => t?.startsWith("image/"));
    return image ?? "image/heif";
  }
  return brandType(main) ?? "video/mp4";
}
var mkvType = (head) => String.fromCharCode(...head.subarray(0, HEAD_SIZE)).includes("matroska") ? "video/x-matroska" : "video/webm";
var HEAD_SIZE = 64;
var matches = (head, { magic, offset = 0 }) => {
  if (head.length < offset + magic.length) return false;
  return magic.every((byte, i) => byte === null || head[offset + i] === byte);
};
function sniff(head) {
  for (const signature of SIGNATURES) {
    if (!matches(head, signature)) continue;
    if (signature.type === "video/mp4") return mp4Type(head);
    if (signature.type === "video/webm") return mkvType(head);
    return signature.type;
  }
  return null;
}
var KNOWN = /* @__PURE__ */ new Set([
  ...SIGNATURES.map((s) => s.type),
  ...BRANDS.map(([, type2]) => type2),
  "image/heif",
  "video/x-matroska",
  "audio/webm"
]);
KNOWN.delete("video/quicktime");
var isSniffable = (type2) => KNOWN.has((type2 || "").split(";")[0].trim().toLowerCase());
var CONTAINED = {
  "application/zip": (type2) => type2.endsWith("+zip") || type2.startsWith("application/vnd.openxmlformats-officedocument.") || type2.startsWith("application/vnd.oasis.opendocument.") || type2 === "application/java-archive" || type2 === "application/vnd.android.package-archive",
  // Whether there is any video inside is not in the first bytes
  "video/mp4": (type2) => type2 === "audio/mp4",
  "video/webm": (type2) => type2 === "audio/webm"
};
var UNKNOWN = "application/octet-stream";
var TYPE = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+ *(;[\x20-\x7e]*)?$/;
function resolveType(sniffed, declared) {
  if (!sniffed) return TYPE.test(declared) ? declared : UNKNOWN;
  const inside = CONTAINED[sniffed];
  const claim = (declared || "").split(";")[0].trim().toLowerCase();
  return inside?.(claim) ? claim : sniffed;
}

// src/body/upload.ts
var checkUploads = shape("uploads", {
  bucket: [],
  maxFileSize: [isNumber, isString],
  maxTotalSize: [isNumber, isString],
  maxFiles: [isNumber],
  minFileSize: [isNumber, isString],
  fileType: [isString, isArray],
  validate: [isFunction]
});
var UploadedFile = class {
  // The filename the client sent
  name;
  // Where it's stored: its key within the bucket, to read or serve it later
  path;
  type;
  size;
  constructor(file2) {
    this.name = file2.name;
    this.path = file2.path;
    this.type = file2.type;
    this.size = file2.size;
  }
};
var DEFAULT_FILE_SIZE = "10mb";
var DEFAULT_TOTAL_SIZE = "100mb";
var DEFAULT_FILES = 100;
function resolveUploads(up) {
  if (up === false) return false;
  if (!up) return null;
  if (typeof up === "object" && "bucket" in up) {
    checkUploads(up);
    const {
      bucket: bucket2,
      maxFileSize,
      maxTotalSize,
      maxFiles,
      minFileSize,
      fileType: fileType2,
      validate: validate2
    } = up;
    if (maxFileSize != null) parseBytes(maxFileSize);
    if (maxTotalSize != null) parseBytes(maxTotalSize);
    if (minFileSize != null) parseBytes(minFileSize);
    return {
      bucket: bucket(bucket2),
      maxFileSize: maxFileSize ?? DEFAULT_FILE_SIZE,
      maxTotalSize: maxTotalSize ?? DEFAULT_TOTAL_SIZE,
      maxFiles: maxFiles ?? DEFAULT_FILES,
      minFileSize,
      fileType: typeof fileType2 === "string" ? [fileType2] : fileType2,
      validate: validate2
    };
  }
  return {
    bucket: bucket(up, "uploads"),
    maxFileSize: DEFAULT_FILE_SIZE,
    maxTotalSize: DEFAULT_TOTAL_SIZE,
    maxFiles: DEFAULT_FILES
  };
}
function validateFile(originalName, contentType, limits, sniffed) {
  const { fileType: fileType2 } = limits;
  if (sniffed === null && isSniffable(contentType)) {
    throw errors_default.UPLOAD_TYPE_NOT_ALLOWED({
      name: originalName,
      type: contentType,
      allowed: fileType2 ?? [contentType]
    });
  }
  if (!fileType2 || fileType2.length === 0) return;
  const base3 = (value) => value.split(";")[0].trim().toLowerCase();
  const type2 = base3(contentType);
  const allowed = fileType2.some((one) => {
    const entry = one.trim().toLowerCase();
    if (entry.endsWith("/*")) return type2.startsWith(entry.slice(0, -1));
    if (entry.includes("/")) return base3(entry) === type2;
    const mapped = mimes_default[entry.replace(/^\./, "")];
    return Boolean(mapped) && base3(mapped) === type2;
  });
  if (!allowed) {
    throw errors_default.UPLOAD_TYPE_NOT_ALLOWED({
      name: originalName,
      type: contentType,
      allowed: fileType2
    });
  }
}

// src/router.ts
function checkParserConflict(options, globalParser) {
  const parser = options.parser ?? globalParser ?? "auto";
  if (options.body && (parser === "raw" || parser === "stream")) {
    throw new Error(
      `A \`parser: '${parser}'\` route never parses the body, so its \`body\` schema cannot run. Remove one, or set \`parser: 'auto'\` on the route.`
    );
  }
}
var isPlain = (value) => {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
};
var Router = class _Router {
  // Assigned by the Server subclass; a bare router has none. Declared here so
  // route registration can check options against the global config.
  /** @internal */
  settings;
  // Cross-cutting middleware added with .use(); they run on every request
  /** @internal */
  middleware = [];
  // Routes per method, each carrying its own (already-flattened) chain of fns
  /** @internal */
  handlers = {
    socket: [],
    get: [],
    head: [],
    post: [],
    put: [],
    patch: [],
    delete: [],
    options: []
  };
  // Registers one route: bakes the current middleware + the route's own
  // functions into a single flat `fns` list. A plain options object may sit
  // between the path and the handlers, and it's pulled out here.
  /** @internal */
  handle(method, ...args) {
    const path = typeof args[0] === "string" ? args.shift() : "*";
    const options = isPlain(args[0]) ? args.shift() : {};
    checkRoute(`.${method}("${path}")`, options, args);
    checkPath(method, path);
    checkUnused(method, options);
    checkParserConflict(options, this.settings?.parser);
    resolveCache(options.cache);
    if (options.uploads !== void 0) {
      options.uploads = resolveUploads(options.uploads);
    }
    const base3 = method === "socket" ? [] : this.middleware;
    const fns = [...base3, ...args];
    this.handlers[method].push({
      path,
      options,
      fns
    });
    return this;
  }
  socket(...args) {
    return this.handle("socket", ...args);
  }
  get(...args) {
    return this.handle("get", ...args);
  }
  head(...args) {
    return this.handle("head", ...args);
  }
  post(...args) {
    return this.handle("post", ...args);
  }
  put(...args) {
    return this.handle("put", ...args);
  }
  patch(...args) {
    return this.handle("patch", ...args);
  }
  delete(...args) {
    return this.handle("delete", ...args);
  }
  options(...args) {
    return this.handle("options", ...args);
  }
  use(...args) {
    checkUse(args);
    for (const arg of args) {
      if (arg instanceof _Router) {
        for (const m of Object.keys(arg.handlers)) {
          for (const route of arg.handlers[m]) {
            checkParserConflict(route.options, this.settings?.parser);
            const base3 = m === "socket" ? [] : this.middleware;
            this.handlers[m].push({
              path: route.path,
              options: route.options,
              fns: [...base3, ...route.fns]
            });
          }
        }
      } else {
        checkMiddleware(arg, ".use()");
        this.middleware.push(arg);
      }
    }
    return this;
  }
};
function router() {
  return new Router();
}

// src/auth/providers/index.ts
import {
  AmazonCognito,
  AniList,
  Apple,
  Atlassian,
  Auth0,
  Authentik,
  Autodesk,
  BattleNet,
  Bitbucket,
  Box,
  Bungie,
  Coinbase,
  Discord,
  DonationAlerts,
  Dribbble,
  Dropbox,
  Etsy,
  EpicGames,
  Facebook,
  Figma,
  Gitea,
  GitHub,
  GitLab,
  Google,
  Intuit,
  Kakao,
  Kick,
  KeyCloak,
  Lichess,
  Line,
  Linear,
  LinkedIn,
  Mastodon,
  MercadoLibre,
  MercadoPago,
  MicrosoftEntraId,
  MyAnimeList,
  Naver,
  Notion,
  Okta,
  Osu,
  Patreon,
  Polar,
  Reddit,
  Roblox,
  Salesforce,
  Shikimori,
  Slack,
  Spotify,
  StartGG,
  Strava,
  TikTok,
  Tiltify,
  Tumblr,
  Twitch,
  Twitter,
  VK,
  Withings,
  WorkOS,
  Yahoo,
  Yandex,
  Zoom,
  FortyTwo
} from "antarctic";

// src/auth/providers/oauth.ts
var credentials = (name, options) => ({
  id: options.clientId ?? env[`${name.toUpperCase()}_CLIENT_ID`],
  secret: options.clientSecret ?? env[`${name.toUpperCase()}_CLIENT_SECRET`]
});
var passthrough = (options) => {
  const {
    clientId: _id,
    clientSecret: _secret,
    scopes: _scopes,
    issuer: _issuer,
    ...rest
  } = options;
  return rest;
};
var scopeOf = (options, fallback) => toArray(options.scopes ?? fallback).join(" ");
var callbackPath = (name) => `/auth/callback/${name}`;
var callbackUrl = (ctx, name) => `${ctx.url.origin}${callbackPath(name)}`;
var search = (base3, params) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, String(value));
  }
  return `${base3}?${query}`;
};

// src/auth/providers/antarctic.ts
function antarcticProvider(name, Client) {
  const build = (options, redirectURI) => new Client({
    // Whatever that provider needs beyond the standard four: Auth0 takes a
    // `domain`, Keycloak a `realm`, Gitea a `baseURL`, Mastodon an
    // `instance`. Unknown keys go straight through.
    ...passthrough(options),
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    redirectURI,
    // One list whether given as an array or a space-separated string
    scopes: options.scopes ? toArray(options.scopes).flatMap((s) => s.split(" ")) : void 0
  });
  const client = (ctx, options) => build(options, callbackUrl(ctx, name));
  return {
    // The real callback URL needs a request; any valid one proves the config
    check(options) {
      build(
        options,
        callbackUrl({ url: new URL("http://localhost") }, name)
      );
    },
    async authorize(ctx, options) {
      const { url, state, payload } = await client(
        ctx,
        options
      ).getAuthorizationURL();
      return { url: String(url), state, payload };
    },
    async exchange(ctx, options, code, pending) {
      const user = await client(ctx, options).getUser(
        { code, state: pending.state },
        pending
      );
      return {
        provider: name,
        id: String(user.id),
        email: user.email ?? void 0,
        emailVerified: user.emailVerified === true,
        name: user.name ?? void 0,
        username: user.username ?? void 0,
        avatar: user.image ?? void 0,
        accessToken: user.accessToken,
        refreshToken: user.refreshToken ?? void 0,
        raw: user.raw ?? {}
      };
    }
  };
}

// src/util/createId.ts
var alphabet = "useandom26T198340PX75pxJACKVERYMINDBUSHWOLFGQZbfghjklqvwyzrict";
var random = (bytes) => crypto.getRandomValues(new Uint8Array(bytes));
var cutoff = 256 - 256 % alphabet.length;
function createId(size = 16) {
  let id = "";
  const step = Math.ceil(1.6 * 256 * size / cutoff);
  while (id.length < size) {
    for (const byte of random(step)) {
      if (byte >= cutoff) continue;
      id += alphabet[byte % alphabet.length];
      if (id.length >= size) break;
    }
  }
  return id;
}

// src/auth/discovery.ts
var bare = (url) => url.replace(/\/+$/, "");
var discovered = /* @__PURE__ */ new Map();
function discover(issuer) {
  const base3 = bare(issuer);
  let doc = discovered.get(base3);
  if (!doc) {
    const url = `${base3}/.well-known/openid-configuration`;
    doc = fetch(url).catch(() => null).then((r2) => {
      if (!r2?.ok) throw errors_default.AUTH_ISSUER_UNREACHABLE({ url });
      return r2.json();
    });
    doc.catch(() => discovered.delete(base3));
    discovered.set(base3, doc);
  }
  return doc;
}

// src/auth/providers/oidc.ts
var claims = (token) => {
  const t = token ? decodeJwt(token) : null;
  if (!t) throw new Error("The issuer returned no usable id_token");
  return t.claims;
};
function oidcProvider(name) {
  return {
    check(options) {
      if (credentials(name, options).id) return;
      const key = name.toUpperCase();
      throw new Error(
        `Missing 'clientId': pass it in the options or set ${key}_CLIENT_ID (usually along ${key}_CLIENT_SECRET)`
      );
    },
    async authorize(ctx, options) {
      const doc = await discover(options.issuer);
      const state = createId();
      const url = search(doc.authorization_endpoint, {
        client_id: credentials(name, options).id,
        response_type: "code",
        scope: scopeOf(options, "openid email profile"),
        redirect_uri: callbackUrl(ctx, name),
        state,
        ...passthrough(options)
      });
      return { url, state };
    },
    async exchange(ctx, options, code) {
      const doc = await discover(options.issuer);
      const { id, secret } = credentials(name, options);
      const body = new URLSearchParams({
        client_id: id,
        code,
        grant_type: "authorization_code"
      });
      if (secret) body.set("client_secret", secret);
      body.set("redirect_uri", callbackUrl(ctx, name));
      const res = await fetch(doc.token_endpoint, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded"
        },
        body
      });
      if (!res.ok) throw new Error(`${name}: token exchange failed`);
      const token = await res.json();
      const raw = claims(token.id_token);
      return {
        provider: name,
        id: String(raw.sub),
        email: raw.email,
        // Some issuers send the claim as a string
        emailVerified: raw.email_verified === true || raw.email_verified === "true",
        name: raw.name,
        avatar: raw.picture,
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        raw
      };
    }
  };
}

// src/auth/providers/index.ts
var CLASSES = {
  amazoncognito: AmazonCognito,
  anilist: AniList,
  apple: Apple,
  atlassian: Atlassian,
  auth0: Auth0,
  authentik: Authentik,
  autodesk: Autodesk,
  battlenet: BattleNet,
  bitbucket: Bitbucket,
  box: Box,
  bungie: Bungie,
  coinbase: Coinbase,
  discord: Discord,
  donationalerts: DonationAlerts,
  dribbble: Dribbble,
  dropbox: Dropbox,
  etsy: Etsy,
  epicgames: EpicGames,
  facebook: Facebook,
  figma: Figma,
  gitea: Gitea,
  github: GitHub,
  gitlab: GitLab,
  google: Google,
  intuit: Intuit,
  kakao: Kakao,
  kick: Kick,
  keycloak: KeyCloak,
  lichess: Lichess,
  line: Line,
  linear: Linear,
  linkedin: LinkedIn,
  mastodon: Mastodon,
  mercadolibre: MercadoLibre,
  mercadopago: MercadoPago,
  microsoftentraid: MicrosoftEntraId,
  myanimelist: MyAnimeList,
  naver: Naver,
  notion: Notion,
  okta: Okta,
  osu: Osu,
  patreon: Patreon,
  polar: Polar,
  reddit: Reddit,
  roblox: Roblox,
  salesforce: Salesforce,
  shikimori: Shikimori,
  slack: Slack,
  spotify: Spotify,
  startgg: StartGG,
  strava: Strava,
  tiktok: TikTok,
  tiltify: Tiltify,
  tumblr: Tumblr,
  twitch: Twitch,
  twitter: Twitter,
  vk: VK,
  withings: Withings,
  workos: WorkOS,
  yahoo: Yahoo,
  yandex: Yandex,
  zoom: Zoom,
  fortytwo: FortyTwo
};
var ALIASES = {
  cognito: "amazoncognito",
  entra: "microsoftentraid",
  microsoft: "microsoftentraid"
};
var providers = Object.fromEntries(
  Object.entries(CLASSES).map(([name, Client]) => [
    name,
    antarcticProvider(name, Client)
  ])
);
for (const [alias, target2] of Object.entries(ALIASES)) {
  providers[alias] = antarcticProvider(alias, CLASSES[target2]);
}
var ISSUERS = {
  paypal: "https://www.paypal.com"
};
function normalizeProviders(given) {
  if (typeof given === "string") return { [given]: {} };
  if (Array.isArray(given)) {
    return Object.fromEntries(given.map((name) => [name, {}]));
  }
  const map = {};
  for (const [name, raw] of Object.entries(given)) {
    map[name] = typeof raw === "string" ? { issuer: raw } : { ...raw };
  }
  return map;
}
function resolveProvider(name, options) {
  if (!options.issuer && !providers[name] && ISSUERS[name]) {
    options.issuer = ISSUERS[name];
  }
  if (options.issuer) return oidcProvider(name);
  if (providers[name]) return providers[name];
  throw new Error(
    `Unknown provider "${name}". Give it an \`issuer\` to use any OIDC provider, or pick one of "${Object.keys(providers).join('", "')}".`
  );
}
var RENAMED = {
  id: "clientId",
  secret: "clientSecret",
  scope: "scopes"
};
function parseProviders(given) {
  const map = normalizeProviders(given);
  const list = Object.entries(map).map(([name, options]) => {
    for (const [from, to] of Object.entries(RENAMED)) {
      if (options[from] !== void 0) {
        throw new Error(`Provider "${name}": \`${from}\` is now \`${to}\`.`);
      }
    }
    const provider = resolveProvider(name, options);
    try {
      provider.check(options);
    } catch (error) {
      const old = `${name.toUpperCase()}_ID`;
      const renamed = env[old] ? ` ${old} and ${name.toUpperCase()}_SECRET are no longer read; rename them.` : "";
      const message = error.message.replace(
        "in the constructor options",
        "in this provider's options"
      );
      throw new Error(`Provider "${name}": ${message}.${renamed}`);
    }
    return { name, options, provider };
  });
  if (!list.length) throw new Error("Auth needs at least one provider");
  return list;
}

// src/auth/state.ts
var NAME2 = "oauth_state";
var EXPIRES = "10m";
async function startState(ctx, pending) {
  const value = await signJwt(pending, ctx.options.secrets[0], 10 * 60);
  return authCookie(ctx, value, EXPIRES);
}
async function readState(ctx, received) {
  const cookie = ctx.cookies[NAME2];
  if (!cookie || !received) throw errors_default.AUTH_INVALID_STATE();
  const pending = await verifyJwt(cookie, ctx.options.secrets);
  if (!pending || pending.state !== received) {
    throw errors_default.AUTH_INVALID_STATE();
  }
  return pending;
}

// src/auth/flow.ts
var SPEC = { openapi: { tags: "auth" } };
var wantsPage = (ctx) => String(ctx.headers.accept || "").includes("text/html");
var wantsJson = (ctx) => String(ctx.headers.accept || "").includes("application/json");
var target = async (where, fallback, user, ctx) => typeof where === "function" ? where(user, ctx) : where ?? fallback;
var errorRedirect = async (redirects, ctx, code) => {
  const to = await target(redirects.error, "/", null, ctx);
  return redirect(`${to}${to.includes("?") ? "&" : "?"}error=${code}`);
};
var CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
function failureCode(error, name) {
  if (error instanceof errors_default && CODE.test(error.code)) return error.code;
  console.error(`[server:auth] ${name} callback failed:`, error);
  return "LOGIN_FAILED";
}
var PROVIDER_CODES = /* @__PURE__ */ new Set([
  "invalid_request",
  "unauthorized_client",
  "access_denied",
  "unsupported_response_type",
  "invalid_scope",
  "server_error",
  "temporarily_unavailable",
  "interaction_required",
  "login_required",
  "account_selection_required",
  "consent_required"
]);
var providerCode = (value) => PROVIDER_CODES.has(value) ? value.toUpperCase() : "LOGIN_FAILED";
var spendState = (res, ctx) => {
  const domain = ctx.app.settings.auth?.domain;
  res.headers.append("set-cookie", clearCookie(NAME2, domain));
  return res;
};
var loginRoute = ({ provider, options }) => async (ctx) => {
  const { url, state, payload } = await provider.authorize(ctx, options);
  const cookie = await startState(ctx, { state, payload });
  if (wantsJson(ctx)) {
    return cookies(NAME2, cookie).json({ url });
  }
  return cookies(NAME2, cookie).redirect(url);
};
var callbackRoute = ({ name, options, provider }, redirects, finish) => async (ctx) => {
  const query = ctx.url.query;
  if (query.error) {
    return errorRedirect(redirects, ctx, providerCode(query.error));
  }
  const pending = await readState(ctx, query.state);
  if (!query.code) throw errors_default.AUTH_NO_CODE();
  try {
    const profile = await provider.exchange(
      ctx,
      options,
      query.code,
      pending
    );
    return spendState(await finish(ctx, profile), ctx);
  } catch (error) {
    const code = failureCode(error, name);
    return spendState(await errorRedirect(redirects, ctx, code), ctx);
  }
};
var formCallback = (ctx) => {
  const body = ctx.body ?? {};
  const query = new URLSearchParams();
  for (const key of ["code", "state", "error"]) {
    if (typeof body[key] === "string") query.set(key, body[key]);
  }
  return status(303).redirect(`${ctx.url.pathname}?${query}`);
};
var checkAuth = shape("auth", {
  providers: [isString, isArray, isObject],
  strategy: [],
  // validate() has a longer explanation
  expires: [isString],
  domain: [isString],
  redirect: [isString, isFunction, isObject],
  onLogin: [isFunction],
  getUser: [isFunction],
  toPublicUser: [isFunction],
  onLogout: [isFunction]
});
var checkRedirect = shape("auth.redirect", {
  login: [isString, isFunction],
  logout: [isString],
  error: [isString]
});
function flowEntry(config2) {
  checkAuth(config2);
  if (typeof config2.redirect === "object") checkRedirect(config2.redirect);
  const list = config2.providers ? parseProviders(config2.providers) : [];
  const strategy = config2.strategy ?? "session";
  const expires = config2.expires ?? "30d";
  validate(strategy, expires, config2);
  const { getUser, onLogout } = config2;
  const redirects = typeof config2.redirect === "object" ? config2.redirect : { login: config2.redirect };
  const finish = async (ctx, profile) => {
    const payload = await credentialPayload(config2, strategy, ctx, profile);
    const signed = { ...payload, provider: profile.provider };
    const token = await issue(ctx, signed, expires);
    const user = signed.user ?? await getUser(signed.sub, ctx);
    const to = await target(redirects.login, "/", user, ctx);
    if (inCookie(strategy)) {
      return cookies(NAME, authCookie(ctx, token, expires)).redirect(to);
    }
    return redirect(`${to}#token=${token}`);
  };
  return {
    name: "flow",
    domain: config2.domain,
    openPath: callbackPath("").replace(/\/$/, ""),
    login: getUser && (async (ctx, id) => {
      const payload = await idPayload(config2, strategy, ctx, id);
      const token = await issue(ctx, payload, expires);
      if (!inCookie(strategy)) return { token };
      return { token, cookie: authCookie(ctx, token, expires) };
    }),
    async user(ctx) {
      const payload = await read(ctx, strategy);
      if (!payload) return;
      ctx.auth = meta(payload, strategy);
      if (payload.user) return payload.user;
      return getUser(payload.sub, ctx);
    },
    routes() {
      const r2 = router();
      for (const one of list) {
        r2.get(`/auth/login/${one.name}`, SPEC, loginRoute(one));
        r2.get(
          callbackPath(one.name),
          SPEC,
          callbackRoute(one, redirects, finish)
        );
        r2.post(
          callbackPath(one.name),
          { openapi: false, parser: "auto" },
          formCallback
        );
      }
      r2.post("/auth/logout", SPEC, async (ctx) => {
        const payload = await read(ctx, strategy).catch(() => void 0);
        const id = payload?.sub ?? payload?.user?.id;
        if (onLogout && id != null) await onLogout(String(id), ctx);
        if (!inCookie(strategy)) return status(204);
        const reply = cookies(NAME, { value: null, domain: config2.domain });
        if (!wantsPage(ctx)) return reply.status(204);
        return reply.redirect(await target(redirects.logout, "/", null, ctx));
      });
      return r2;
    }
  };
}

// src/auth/instance.ts
function instanceEntry(instance) {
  const path = (instance.options?.basePath ?? "/api/auth").replace(/\/$/, "");
  const raw = { parser: "stream" };
  const forward = (ctx) => instance.handler(
    new Request(ctx.url.href, {
      method: ctx.method.toUpperCase(),
      headers: ctx.headers,
      body: ctx.body,
      // Required by fetch whenever a body is a stream
      ...ctx.body ? { duplex: "half" } : {}
    })
  );
  return {
    name: `instance:${path}`,
    // It checks the origin itself, with its own list
    openPath: path,
    user: async (ctx) => {
      const headers2 = new Headers();
      for (const [key, value] of Object.entries(ctx.headers)) {
        headers2.set(
          key,
          Array.isArray(value) ? value.join(", ") : String(value)
        );
      }
      const session = await instance.api.getSession({ headers: headers2 });
      return session?.user ?? void 0;
    },
    routes: () => {
      const wildcard = `${path}/*`;
      return router().get(wildcard, raw, forward).post(wildcard, raw, forward).put(wildcard, raw, forward).patch(wildcard, raw, forward).delete(wildcard, raw, forward);
    }
  };
}

// src/auth/verify.ts
var enc3 = new TextEncoder();
var ALGS = {
  RS256: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
  RS384: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-384" },
  RS512: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" },
  ES256: { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" },
  ES384: { name: "ECDSA", namedCurve: "P-384", hash: "SHA-384" }
};
var fits = (jwk, alg) => {
  if (jwk.use && jwk.use !== "sig") return false;
  if (jwk.alg) return jwk.alg === alg;
  const { namedCurve } = ALGS[alg];
  return namedCurve ? jwk.crv === namedCurve : jwk.kty === "RSA";
};
var cache2 = /* @__PURE__ */ new Map();
function keysOf(issuer, refresh = false) {
  let entry = cache2.get(issuer);
  if (!entry || refresh && Date.now() - entry.at > 6e4) {
    const keys = (async () => {
      const discovery = await discover(issuer);
      const url = discovery.jwks_uri;
      const set = await fetch(url).then((r2) => r2.ok ? r2.json() : null).catch(() => null);
      if (!set) throw errors_default.AUTH_ISSUER_UNREACHABLE({ url });
      const out = /* @__PURE__ */ new Map();
      for (const jwk of set.keys ?? []) {
        for (const alg in ALGS) {
          if (!fits(jwk, alg)) continue;
          out.set(
            `${alg}:${jwk.kid}`,
            await crypto.subtle.importKey("jwk", jwk, ALGS[alg], false, [
              "verify"
            ])
          );
        }
      }
      return out;
    })();
    keys.catch(() => cache2.delete(issuer));
    entry = { at: Date.now(), keys };
    cache2.set(issuer, entry);
  }
  return entry.keys;
}
var checkVerify = shape("auth", {
  issuer: [isString],
  audience: [isString, isArray],
  cookie: [isString],
  audienceClaim: [isString, isArray],
  getUser: [isFunction]
});
function verifyEntry(options) {
  checkVerify(options);
  const issuer = bare(options.issuer);
  const { audience } = options;
  const claimNames = toArray(options.audienceClaim ?? "aud");
  if (!audience) {
    throw new Error(
      "`issuer` needs an `audience`: one issuer serves many applications, and without it a token minted for another one is accepted here."
    );
  }
  const allowed = toArray(audience);
  return {
    name: `verify:${issuer}`,
    async user(ctx) {
      const token = options.cookie ? ctx.cookies[options.cookie] : bearer(ctx);
      if (!token) return;
      let claims2;
      try {
        claims2 = await check(token, issuer, allowed, claimNames);
      } catch (error) {
        if (error?.code === "AUTH_ISSUER_UNREACHABLE") throw error;
        if (!options.cookie) throw error;
        clearOnSend(ctx, options.cookie);
        devLog(
          "auth",
          `discarded a ${options.cookie} cookie that ${issuer} did not sign, or that has expired`
        );
        return;
      }
      ctx.auth = meta(
        { iat: claims2.iat ?? 0, exp: claims2.exp, provider: issuer },
        options.cookie ? "cookie" : "jwt"
      );
      if (!options.getUser) return claims2;
      return options.getUser(claims2.sub, ctx);
    }
  };
}
async function check(token, issuer, allowed, claimNames) {
  const t = decodeJwt(token);
  if (!t) throw errors_default.AUTH_INVALID_TOKEN();
  const { head, body, sig, header, claims: claims2 } = t;
  const alg = String(header?.alg);
  if (!Object.hasOwn(ALGS, alg)) throw errors_default.AUTH_INVALID_TOKEN();
  const algorithm = ALGS[alg];
  const id = `${alg}:${header.kid}`;
  let key = (await keysOf(issuer)).get(id);
  if (!key) key = (await keysOf(issuer, true)).get(id);
  if (!key) throw errors_default.AUTH_INVALID_TOKEN();
  const ok = await crypto.subtle.verify(
    algorithm.name === "ECDSA" ? { name: "ECDSA", hash: algorithm.hash } : algorithm,
    key,
    sig,
    enc3.encode(`${head}.${body}`)
  );
  if (!ok) throw errors_default.AUTH_INVALID_TOKEN();
  const now = Math.floor(Date.now() / 1e3);
  if (claims2.exp && now >= claims2.exp) throw errors_default.AUTH_INVALID_TOKEN();
  if (claims2.nbf && now < claims2.nbf) throw errors_default.AUTH_INVALID_TOKEN();
  if (bare(claims2.iss ?? "") !== issuer) throw errors_default.AUTH_INVALID_TOKEN();
  const name = claimNames.find((one) => claims2[one] !== void 0);
  if (!name) throw errors_default.AUTH_INVALID_TOKEN();
  const aud = toArray(claims2[name]);
  if (!aud.some((one) => allowed.includes(one))) {
    throw errors_default.AUTH_INVALID_TOKEN();
  }
  return claims2;
}

// src/auth/vendors.ts
var VENDORS = {
  clerk: {
    cookie: "__session",
    // Clerk session tokens carry no `aud`: the authorized party (your
    // frontend origin) is in `azp`, which is what their own SDK checks
    audience: "your frontend origin, like https://app.example.com",
    claim: "azp",
    docs: "https://clerk.com/docs/backend-requests/resources/session-tokens"
  },
  firebase: {
    // The client SDK holds the token and sends it as a header, so no cookie.
    // Both halves are the project id: the issuer is per-project, and it is
    // what Firebase puts in `aud`.
    audience: "your Firebase project id",
    docs: "https://firebase.google.com/docs/auth/admin/verify-id-tokens"
  },
  // Google Cloud Identity Platform is the same service, and the same tokens,
  // under its enterprise name
  gcip: {
    audience: "your Google Cloud project id",
    docs: "https://cloud.google.com/identity-platform/docs/how-to-verify-tokens"
  },
  supabase: {
    audience: '"authenticated"',
    docs: "https://supabase.com/docs/guides/auth/jwts"
  }
};
function vendorEntry(strategy, name) {
  const vendor = VENDORS[name];
  const KEY = name.toUpperCase();
  if (strategy !== "jwt" && strategy !== "cookie") {
    throw new Error(
      `"${strategy}:${name}" is not possible: ${name} issues a signed token, and "${strategy}" means an opaque id resolved through a \`getUser\` of yours. Use "jwt:${name}", or "cookie:${name}" for a same-origin app.`
    );
  }
  if (strategy === "cookie" && !vendor.cookie) {
    throw new Error(
      `"cookie:${name}" is not possible: ${name} does not store its token in a cookie with a fixed name. Use "jwt:${name}", or name the cookie yourself with { verify, audience, cookie }.`
    );
  }
  const issuer = globalThis.env[`${KEY}_ISSUER`];
  if (!issuer) {
    throw new Error(
      `${KEY}_ISSUER is not set, and it differs per account, so it cannot be guessed. See ${vendor.docs}`
    );
  }
  const audience = globalThis.env[`${KEY}_AUDIENCE`];
  if (!audience) {
    throw new Error(
      `${KEY}_AUDIENCE is not set. It should be ${vendor.audience}. One issuer serves many applications, all signed with the same keys, so without it a token minted for another one is accepted here.`
    );
  }
  return verifyEntry({
    issuer,
    audience,
    ...vendor.claim ? { audienceClaim: vendor.claim } : {},
    ...strategy === "cookie" ? { cookie: vendor.cookie } : {}
  });
}

// src/auth/parse.ts
function parseAuth(auth2) {
  if (!auth2) return;
  if (Array.isArray(auth2)) {
    throw new Error(
      "`auth` takes one method. For several login options, list them under `providers` instead: auth: { providers: ['github', 'google'], ... }."
    );
  }
  return toEntry(auth2);
}
function fromString(auth2) {
  const [strategy, name] = auth2.split(":");
  if (!name) {
    throw new Error(
      `Invalid auth "${auth2}": the string form is "<strategy>:<name>", like "cookie:github" to log people in, or "jwt:clerk" to check a token a vendor issued.`
    );
  }
  if (VENDORS[name]) return vendorEntry(strategy, name);
  return flowEntry({ strategy, providers: name });
}
function toEntry(auth2) {
  if (typeof auth2 === "string") return fromString(auth2);
  if (typeof auth2 === "function") {
    return {
      name: "function",
      user: async (ctx) => auth2(ctx)
    };
  }
  if (auth2 && typeof auth2 === "object") {
    if ("issuer" in auth2) return verifyEntry(auth2);
    if ("providers" in auth2) return flowEntry(auth2);
    if ("handler" in auth2) return instanceEntry(auth2);
    if ("getUser" in auth2) return flowEntry(auth2);
  }
  throw new Error(
    "Invalid `auth`: it takes a string, a function, `{ providers }`, `{ getUser }`, `{ issuer, audience }`, or a Better Auth instance."
  );
}

// src/boot/secrets.ts
function resolveSecrets(option) {
  const given = option ?? globalThis.env.SECRETS?.split(",");
  return toArray(given).map((one) => one?.trim()).filter(Boolean);
}
function fallbackSecrets() {
  let list;
  return () => list ??= [`unsafe-${createId()}`];
}

// src/http/cors.ts
var checkCors = shape("cors", {
  // `true` is what Express calls any origin
  origin: [isTrue, isString, isArray],
  methods: [isString, isArray],
  headers: [isString, isArray],
  credentials: [isBoolean]
});
var DEFAULT_METHODS = "GET,POST,PUT,DELETE,PATCH,HEAD,OPTIONS";
var csv = (value) => Array.isArray(value) ? value.join(",") : value;
function resolveCors(option) {
  if (!option) return void 0;
  const settings = {
    origin: "",
    methods: DEFAULT_METHODS,
    headers: "*"
  };
  if (option === true) {
    settings.origin = true;
  } else if (typeof option === "string" || Array.isArray(option)) {
    settings.origin = csv(option);
  } else if (typeof option === "object") {
    checkCors(option);
    if ("origin" in option && !option.origin) {
      throw new Error(
        "`origin` in `cors` is empty. Set the sites allowed, or '*' for any."
      );
    }
    settings.origin = option.origin ? csv(option.origin) : "*";
    if (option.methods) settings.methods = csv(option.methods);
    if (option.headers) settings.headers = csv(option.headers);
    if (option.credentials) settings.credentials = true;
  }
  const origins = String(settings.origin).split(/\s*,\s*/);
  const any = settings.origin === true || origins.includes("*");
  if (settings.credentials && any) {
    throw new Error(
      "CORS `credentials: true` needs the exact origins allowed, like `cors: { origin: 'https://app.example.com', credentials: true }`; with any origin, every website could make logged-in requests."
    );
  }
  if (typeof settings.origin === "string") {
    settings.origin = settings.origin.toLowerCase();
  }
  return settings;
}
function matchOrigin(config2, origin = "") {
  origin = origin?.toLowerCase();
  if (config2 === true) return origin || null;
  if (config2 === "*") return "*";
  if (!origin) return null;
  const arr = typeof config2 === "string" ? config2.split(/\s*,\s*/g) : [];
  return arr.includes(origin) ? origin : null;
}
var explained = /* @__PURE__ */ new WeakSet();
function applyCors(res, ctx) {
  const settings = ctx.options.cors;
  if (!settings) return;
  if (settings.origin !== "*") res.headers.append("Vary", "Origin");
  const requestOrigin = ctx.headers.origin || "";
  const origin = matchOrigin(settings.origin, requestOrigin);
  if (!origin) {
    if (requestOrigin && !explained.has(ctx)) {
      console.warn(
        `CORS: Origin "${requestOrigin}" not allowed. Allowed "${settings.origin}"`
      );
    }
    return;
  }
  res.headers.set("Access-Control-Allow-Origin", origin);
  res.headers.set("Access-Control-Allow-Methods", settings.methods);
  const asked = ctx.headers["access-control-request-headers"];
  const reflect = settings.headers === "*" && asked;
  res.headers.set(
    "Access-Control-Allow-Headers",
    reflect ? asked : settings.headers
  );
  if (reflect) res.headers.append("Vary", "Access-Control-Request-Headers");
  if (settings.credentials) {
    res.headers.set("Access-Control-Allow-Credentials", "true");
  }
  if (ctx.method === "options") {
    res.headers.set("Access-Control-Max-Age", "86400");
  }
}

// src/errors/render.ts
var DOCS = "https://server-js.com/documentation/errors";
var wantsHtml = (ctx) => String(ctx?.headers?.accept || "").includes("text/html");
var escapeHtml = (str) => String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
var safeCode = (code) => typeof code === "string" && /^[A-Za-z0-9_]{1,64}$/.test(code) ? code : null;
var inline = (str) => escapeHtml(str).replace(/`([^`]+)`/g, "<code>$1</code>");
function logLines(error, ctx) {
  const code = error?.code ? `${error.code}: ` : "";
  const hint = error?.hint ? `
  ${error.hint}` : "";
  const valid = safeCode(error?.code);
  const docs = valid ? `
  ${DOCS}#${valid.toLowerCase()}` : "";
  const at = ctx ? ` (${ctx.method.toUpperCase()} ${ctx.url.pathname})` : "";
  const frames = String(error?.stack ?? "").match(/^\s+at .+$/gm) ?? [];
  const stack = frames.map((frame) => `
${frame}`).join("");
  return `${code}${error?.message ?? error}${at}${hint}${docs}${stack}`;
}
function devPage(error, ctx, status2) {
  const code = safeCode(error?.code);
  const link = code ? `${DOCS}#${code.toLowerCase()}` : null;
  const title = code ?? error?.name ?? "Error";
  const stack = error?.stack ? escapeHtml(String(error.stack)) : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>${status2} ${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 3rem 1.5rem; font: 15px/1.6 ui-sans-serif, system-ui, sans-serif; }
  main { max-width: 46rem; margin: 0 auto; }
  .status { font-size: .8rem; letter-spacing: .08em; text-transform: uppercase; opacity: .6; }
  h1 { font-size: 1.5rem; }
  code { font-family: ui-monospace, monospace; font-size: .9em; background: color-mix(in srgb, currentColor 10%, transparent); padding: .1em .3em; border-radius: .2em; }
  pre { overflow-x: auto; font-size: .8rem; opacity: .7; background: light-dark(#eee, #1a1a1a); padding: 1rem; border-radius: .3rem; }
  footer { font-size: .8rem; opacity: .6; margin-top: 2rem; }
</style></head>
<body><main>
  <p class="status">${status2}${code ? ` &middot; ${escapeHtml(code)}` : ""} &middot; ${escapeHtml(ctx.method.toUpperCase())} ${escapeHtml(ctx.url.pathname)}</p>
  <h1>${escapeHtml(String(error?.message ?? error))}</h1>
  ${error?.hint ? `<p>${inline(error.hint)}</p>` : ""}
  ${link ? `<p><a href="${link}">${link}</a></p>` : ""}
  ${stack ? `<pre>${stack}</pre>` : ""}
  <footer>You are seeing this because the app is in development. In production this is a plain ${status2}.</footer>
</main></body></html>`;
}
function defaultOnError(thrown, ctx) {
  const error = thrown instanceof Response ? new Error("A Response was thrown; return it instead of throwing it") : thrown;
  const stored = error?.name === "BucketError";
  const missing = stored && error.code === "INVALID_PATH";
  const claimed = missing ? 404 : stored ? 500 : Number(error?.status);
  const status2 = Number.isInteger(claimed) && claimed >= 400 && claimed <= 599 ? claimed : 500;
  if (status2 >= 500 || missing)
    console.error(`[server:error] ${logLines(error, ctx)}`);
  if (ctx?.platform?.production === false && wantsHtml(ctx)) {
    return new Response(devPage(error, ctx, status2), {
      status: status2,
      headers: {
        "content-type": "text/html; charset=utf-8",
        // The page renders a message, a stack and a path, none of which
        // it controls. Nothing may execute or be fetched, so an escaping
        // miss is inert rather than exploitable.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
      }
    });
  }
  if (missing) return new Response("Not Found", { status: status2 });
  const body = status2 < 500 ? error?.message : "Server Error";
  return new Response(body || "Server Error", { status: status2 });
}

// src/boot/config.ts
function rejectMisplacedOptions(options) {
  const opts = options;
  if (typeof opts.body === "string") {
    throw new Error(
      `The root \`body: '${opts.body}'\` option is now \`parser: '${opts.body}'\`.`
    );
  }
  for (const key of ["body", "query", "params", "response"]) {
    if (opts[key] !== void 0) {
      throw new Error(
        `\`${key}\` is a route option, not a root one; pass it per route, like .post('/', { ${key} }, handler).`
      );
    }
  }
  const sec = opts.security;
  if (sec && typeof sec === "object" && sec.maxBody !== void 0) {
    throw new Error(
      "The `security.maxBody` option is now `security.maxBodySize`, to sit alongside the `uploads` limits `maxFileSize` and `maxTotalSize`."
    );
  }
  if (sec && typeof sec === "object" && sec.frameguard !== void 0) {
    throw new Error(
      "The `security.frameguard` option is now `security.frameGuard`."
    );
  }
  if (opts.secret !== void 0) {
    throw new Error(
      "The `secret` option is now `secrets`, and takes one key or several: `secrets: [current, previous]` signs with the first and verifies with any, so rotating a key no longer signs everyone out."
    );
  }
  if (opts.log !== void 0) {
    throw new Error(
      "The `log` option is gone. To log each request, use `onResponse: (res, ctx) => console.log(ctx.method, ctx.url.pathname, res.status)`."
    );
  }
  if (env.SECRET && !env.SECRETS) {
    throw new Error(
      "The SECRET environment variable is now SECRETS, a comma-separated list. Rename it, or every token signed with the old key breaks."
    );
  }
}
var checkOpenapi = shape("openapi", {
  path: [isString],
  title: [isString],
  description: [isString],
  version: [isString]
});
function resolveOpenapi(option) {
  if (!option) return void 0;
  if (option === true) return { path: "/openapi.json" };
  if (typeof option === "string") return { path: option };
  checkOpenapi(option);
  return { path: "/openapi.json", ...option };
}
function checkAuthSecret(settings, secrets, production) {
  if (settings.auth?.name !== "flow") return;
  if (secrets.length && !secrets[0].startsWith("unsafe-")) return;
  const message = "Auth needs a stable secret: credentials are signed with it, and the random per-process fallback breaks them on restart and across instances. Set the SECRETS environment variable (or the `secrets` option).";
  if (production) throw new Error(message);
  console.warn(`[server:auth] ${message}`);
}
function config(options, platform) {
  rejectMisplacedOptions(options);
  checkOptions(options);
  const publicDir = options.public ?? env.PUBLIC;
  const auth2 = options.auth ?? env.AUTH;
  const secrets = resolveSecrets(options.secrets);
  const fallback = fallbackSecrets();
  const settings = {
    // `env.PORT` is a string, so coerce it: `settings.port` is a number
    port: options.port || Number(env.PORT) || 3e3,
    get secrets() {
      return secrets.length ? secrets : fallback();
    },
    parser: options.parser ?? "auto",
    security: resolveSecurity(options.security),
    // Kept raw, resolved per request in applyCache, so a route can override it
    cache: options.cache,
    rateLimit: options.rateLimit,
    public: publicDir ? bucket(publicDir, "public") : void 0,
    uploads: resolveUploads(options.uploads),
    cors: resolveCors(options.cors ?? env.CORS),
    // The env string is validated (and rejected) inside parseAuth
    auth: auth2 ? parseAuth(auth2) : void 0,
    openapi: resolveOpenapi(options.openapi),
    onError: options.onError || defaultOnError,
    onResponse: options.onResponse
  };
  checkAuthSecret(settings, secrets, platform.production);
  resolveCache(settings.cache);
  return settings;
}

// src/ws/createWebsocket.ts
function createWebsocket(sockets, handlers) {
  const run2 = (event, socket, body) => {
    const routes = handlers.socket?.filter((r2) => r2.path === event) ?? [];
    const user = socket.user ?? socket.data?.user;
    const ctx = {
      socket,
      sockets,
      body,
      user
    };
    for (const route of routes) {
      for (const fn of route.fns) {
        (async () => fn(ctx))().catch((error) => {
          console.error(`[server:socket] ${event} handler failed:`, error);
        });
      }
    }
  };
  return {
    message: (socket, body) => run2("message", socket, body),
    open: (socket) => {
      sockets.push(socket);
      run2("open", socket);
    },
    close: (socket) => {
      sockets.splice(sockets.indexOf(socket), 1);
      run2("close", socket);
    }
  };
}

// src/boot/getMachine.ts
var runtime2 = globalThis;
function getProvider() {
  if (typeof runtime2.Netlify !== "undefined") return "netlify";
  if (runtime2.navigator?.userAgent === "Cloudflare-Workers")
    return "cloudflare";
  return null;
}
function getRuntime() {
  if (typeof Bun !== "undefined") return "bun";
  if (typeof runtime2.Deno !== "undefined") return "deno";
  if (runtime2.process?.versions?.node) return "node";
  return null;
}
function getProduction() {
  if (env.NETLIFY_DEV === "true") return false;
  return env.NODE_ENV !== "development" && env.NODE_ENV !== "test";
}
var announced = false;
function announceDefault(production) {
  if (announced || !production || env.NODE_ENV) return;
  announced = true;
  console.warn(
    "[server:app] Running in production mode. Set NODE_ENV=development for local dev."
  );
}
function getMachine() {
  const production = getProduction();
  announceDefault(production);
  return { provider: getProvider(), runtime: getRuntime(), production };
}

// src/boot/unserved.ts
var watching = false;
var served = false;
var markServed = () => {
  served = true;
};
function warnIfUnserved() {
  if (watching) return;
  watching = true;
  process.once("beforeExit", () => {
    if (served) return;
    console.warn(
      "[server:start] The app was created but never served. Bun serves the default export of the file it runs: `export default server()...`."
    );
  });
}

// src/auth/index.ts
var done = /* @__PURE__ */ new WeakSet();
async function resolveUser(app, ctx) {
  if (!app.settings.auth || done.has(ctx)) return;
  done.add(ctx);
  const user = await app.settings.auth.user(ctx);
  if (user) ctx.user = user;
}
function auth(app) {
  const entry = app.settings.auth;
  app.use(async function middle(ctx) {
    await resolveUser(app, ctx);
  });
  if (entry.routes) app.use(entry.routes());
}

// src/middle/assets.ts
var DEFAULT_CACHE = "public, max-age=3600";
var HIDDEN = /(?:^|[\\/])\.(?!well-known(?:[\\/]|$))/;
var done2 = /* @__PURE__ */ new WeakSet();
async function assets(ctx) {
  if (!ctx.options.public || done2.has(ctx)) return;
  done2.add(ctx);
  if (ctx.method !== "get" && ctx.method !== "head") return;
  if (ctx.url.pathname === "/") return;
  try {
    const key = decodeURIComponent(ctx.url.pathname).replace(/^\/+/, "");
    if (HIDDEN.test(key)) return;
    const cache3 = resolveCache(ctx.options.cache) ?? DEFAULT_CACHE;
    const res = await headers("cache-control", cache3).type(mimeOf(key)).file(ctx.options.public.file(key), { seek: ctx.headers });
    if (res.status !== 404) return res;
  } catch {
  }
}

// src/middle/openapi.ts
var FILE = { type: "string", format: "binary" };
var FILE_INFO = {
  type: "object",
  properties: {
    name: { type: "string" },
    path: { type: "string" },
    type: { type: "string" },
    size: { type: "number" }
  },
  required: ["name", "path", "type", "size"]
};
var getConfig = (options = {}) => {
  const config2 = { ...options };
  if (config2.tags) {
    if (typeof config2.tags === "string") {
      config2.tags = config2.tags.split(/\s*,\s*/g);
    }
    if (!Array.isArray(config2.tags)) {
      throw new Error("invalid tags");
    }
    config2.tags = config2.tags.map((t) => t.trim());
  }
  return config2;
};
var clean = (schema) => {
  const { $schema: _, ...rest } = schema;
  return rest;
};
async function toJsonSchema(schema, file2 = FILE) {
  try {
    if (typeof schema?.toJsonSchema === "function") {
      const fallback = (one) => {
        if (one.proto === UploadedFile) return file2;
        throw new Error(`No JSON Schema for "${one.code}"`);
      };
      return clean(schema.toJsonSchema({ fallback }));
    }
    const vendor = schema?.["~standard"]?.vendor;
    if (vendor === "zod") {
      const mod = await import("zod");
      const convert = mod.toJSONSchema ?? mod.z.toJSONSchema;
      let found = false;
      const override = ({ zodSchema, jsonSchema }) => {
        if (zodSchema._zod.bag?.Class !== UploadedFile) return;
        found = true;
        Object.assign(jsonSchema, file2);
      };
      const result = convert(schema, { unrepresentable: "any", override });
      return clean(found ? result : convert(schema));
    }
    if (vendor === "valibot") {
      const mod = await import("@valibot/to-json-schema");
      const overrideSchema = ({ valibotSchema: one }) => one.type === "instance" && one.class === UploadedFile ? file2 : void 0;
      return clean(mod.toJsonSchema(schema, { overrideSchema }));
    }
  } catch {
  }
  return void 0;
}
var bodyType = (schema) => {
  if (schema.format === "binary") return "application/octet-stream";
  const hasFile = JSON.stringify(schema).includes('"format":"binary"');
  return hasFile ? "multipart/form-data" : "application/json";
};
var pkgProm;
var getPkg = () => pkgProm ??= import("fs/promises").then((fsp) => fsp.readFile("package.json", "utf-8")).then((data) => JSON.parse(data)).catch(() => ({}));
var generateOpenApiPaths = async (handlers, specPath) => {
  const paths2 = {};
  for (const [method, routes] of Object.entries(handlers)) {
    if (method === "socket") continue;
    for (const route of routes) {
      const path = route.path;
      const meta2 = route.options ?? {};
      const config2 = getConfig(route.options?.openapi);
      if (typeof path !== "string" || path === "*" || path === specPath) {
        continue;
      }
      if (route.options?.openapi === false) continue;
      const normalizedPath = path.replace(/\(\w+\)/gi, "").replace(/:([a-zA-Z0-9_]+)/g, "{$1}");
      if (!paths2[normalizedPath]) {
        paths2[normalizedPath] = {};
      }
      let requestBody;
      if (meta2?.body) {
        const schema = await toJsonSchema(meta2.body);
        if (schema) {
          requestBody = { content: { [bodyType(schema)]: { schema } } };
        }
      }
      let responses;
      if (meta2?.response) {
        const schema = await toJsonSchema(meta2.response, FILE_INFO);
        if (schema) {
          responses = {
            200: {
              description: "OK",
              content: { "application/json": { schema } }
            }
          };
        }
      }
      const parameters = [];
      const matched = Array.from(path.matchAll(/:[\w()]+/gi));
      matched.forEach((match) => {
        const [name, type2 = "string"] = match[0].slice(1).replace(/\)/, "").split("(");
        parameters.push({
          name,
          in: "path",
          required: true,
          schema: { type: type2 }
        });
      });
      if (meta2?.query) {
        const schema = await toJsonSchema(meta2.query);
        for (const [name, prop] of Object.entries(schema?.properties ?? {})) {
          parameters.push({
            name,
            in: "query",
            required: schema.required?.includes(name) ?? false,
            schema: prop
          });
        }
      }
      paths2[normalizedPath][method] = {
        tags: config2.tags,
        summary: config2.title,
        description: config2.description,
        requestBody,
        parameters,
        responses
      };
    }
  }
  return paths2;
};
var openapi_default = async (ctx) => {
  const pkg = await getPkg();
  const { title, description, version } = ctx.options.openapi ?? {};
  const domain = pkg.homepage || ctx.url.origin;
  return {
    openapi: "3.0.0",
    info: {
      title: title || pkg.name || "API Documentation",
      version: version || pkg.version || "1.0.0",
      description: description ?? (pkg.description || "")
    },
    servers: domain ? [{ url: domain }] : [],
    paths: await generateOpenApiPaths(
      ctx.app.handlers,
      ctx.options.openapi?.path ?? ""
    )
  };
};

// src/pipeline/pathPattern.ts
var compiled = /* @__PURE__ */ new Map();
function compile(pattern) {
  const cached = compiled.get(pattern);
  if (cached) return cached;
  const path = `/${pattern.replace(/^\//, "")}`.replace(/\/$/, "") || "/";
  const segments = path.split("/").slice(1).map((text) => ({
    text,
    key: text.replace(/^:/, "").replace(/\?$/, "").replace(/\(\w*\)/, ""),
    param: text.startsWith(":"),
    optional: text.endsWith("?"),
    type: text.match(/\((\w+)\)/)?.[1]
  }));
  const result = {
    path,
    segments,
    // `/files/*` also takes every segment past its own end
    wildcardTail: segments[segments.length - 1]?.text === "*",
    literal: segments.every((one) => !one.param && one.text !== "*")
  };
  compiled.set(pattern, result);
  return result;
}
var decode = (segment) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw errors_default.INVALID_URL();
  }
};
function pathPattern(pattern, path, cast = true) {
  if (pattern === "*" && path === "/") return {};
  const {
    path: normalized,
    segments,
    wildcardTail,
    literal
  } = compile(pattern);
  path = path.replace(/\/$/, "") || "/";
  if (literal && normalized === path) return {};
  const params = {};
  const parts = path.split("/").slice(1).map(decode);
  let invalid = null;
  for (let i = 0; i < Math.max(parts.length, segments.length); i++) {
    const segment = segments[i];
    const text = segment?.text ?? "";
    const part = parts[i] || "";
    if (text === part && !segment?.param && text !== "*") continue;
    if (segment?.optional && !part) continue;
    if (segment?.param) {
      if (!part) return null;
      params[segment.key] = part;
      const { type: type2 } = segment;
      if (type2 === "number" || type2 === "date") {
        const value = type2 === "number" ? Number(part) : new Date(part);
        const failed = type2 === "number" ? Number.isNaN(value) : Number.isNaN(value.getTime());
        if (failed) {
          invalid ??= { name: segment.key, type: type2, value: part };
          continue;
        }
        params[segment.key] = value;
      }
      continue;
    }
    if (!text && wildcardTail && part || text === "*" && part) {
      params["*"] = [...params["*"] ?? [], part];
      continue;
    }
    return null;
  }
  if (invalid && cast) throw errors_default.INVALID_PARAM(invalid);
  return params;
}

// src/middle/preflight.ts
function preflight(ctx) {
  if (ctx.method !== "options") return;
  if (!ctx.headers["access-control-request-method"]) return;
  const handled = ctx.app.handlers.options.some(
    (route) => pathPattern(route.path, ctx.url.pathname, false)
  );
  if (handled) return;
  return status(204).send();
}

// src/auth/socketUser.ts
async function socketUser(app, headers2, cookies2) {
  if (!app.settings.auth) return void 0;
  const ctx = {
    options: app.settings,
    headers: headers2,
    cookies: cookies2,
    platform: app.platform,
    app
  };
  const user = await app.settings.auth.user(ctx);
  if (user) return user;
}

// src/body/bodyKind.ts
var base2 = (type2) => type2.split(";")[0].trim().toLowerCase();
var JSON_TYPE = base2(mimes_default.json);
function bodyKind(contentType) {
  const type2 = base2(contentType || "");
  if (!type2 || type2.startsWith("text/")) return "text";
  if (type2 === "multipart/form-data") return "multipart";
  if (type2 === "application/x-www-form-urlencoded") return "form";
  if (type2 === JSON_TYPE || type2.endsWith("+json")) return "json";
  return "file";
}

// src/body/bodyParts.ts
import { Memory } from "bucket";
var keyFor = async (type2) => (await Memory().create("", { type: type2 })).path;
async function discard(file2) {
  try {
    await file2.delete?.();
  } catch {
  }
}
var asIterable = (s) => s;
function getMatching(string, regex) {
  const matches2 = string.match(regex);
  return matches2?.[1] ?? "";
}
function isProbablyText(buffer) {
  for (let i = 0; i < Math.min(buffer.length, 512); i++) {
    const byte = buffer[i];
    if (byte === 0) return false;
    if (byte < 7 || byte > 13 && byte < 32) return false;
  }
  return true;
}
function addField(body, name, value) {
  if (body[name] === void 0) {
    body[name] = value;
    return;
  }
  if (!Array.isArray(body[name])) body[name] = [body[name]];
  body[name].push(value);
}
function makeFilePart(name, filename, declared, bucket2, limits, budget, signal) {
  return {
    kind: "file",
    name,
    filename,
    declared,
    bucket: bucket2,
    limits,
    budget,
    signal,
    head: [],
    headSize: 0,
    opened: null,
    size: 0
  };
}
function startPart(headerStr, bucket2, limits, budget, signal) {
  const name = getMatching(headerStr, /name="(.+?)"/).trim().replace(/\[\]$/, "");
  if (!name) return { kind: "skip" };
  const filename = getMatching(headerStr, /filename="(.+?)"/).trim();
  if (!filename) return { kind: "text", name, chunks: [] };
  const type2 = getMatching(headerStr, /Content-Type:\s*([^\r\n]+)/i).trim() || "application/octet-stream";
  if (bucket2 === false) return { kind: "drop" };
  if (!bucket2) throw errors_default.UPLOAD_NOT_CONFIGURED({ name: filename });
  budget.files++;
  const { maxFiles } = limits;
  if (maxFiles != null && budget.files > maxFiles) {
    throw errors_default.UPLOAD_TOO_MANY_FILES({ limit: String(maxFiles) });
  }
  return makeFilePart(name, filename, type2, bucket2, limits, budget, signal);
}
async function abortFile(part, error) {
  if (part.opened) {
    try {
      part.opened.controller.error(error);
      await part.opened.write.catch(() => {
      });
    } catch {
    }
    if (part.opened.handle) await discard(part.opened.handle);
  }
  throw error;
}
async function checkSize(part, added) {
  part.budget.used += added;
  const { maxFileSize, maxTotalSize } = part.limits;
  if (maxFileSize != null && part.size > parseBytes(maxFileSize)) {
    await abortFile(
      part,
      errors_default.UPLOAD_TOO_LARGE({
        name: part.filename,
        size: String(part.size),
        limit: String(maxFileSize)
      })
    );
  }
  if (maxTotalSize != null && part.budget.used > parseBytes(maxTotalSize)) {
    await abortFile(
      part,
      errors_default.UPLOAD_TOO_LARGE({
        name: part.filename,
        size: String(part.budget.used),
        limit: `${maxTotalSize} for the whole request`
      })
    );
  }
}
async function openFile(part) {
  const head = Buffer.concat(part.head);
  const sniffed = sniff(head);
  const type2 = resolveType(sniffed, part.declared);
  validateFile(part.filename, type2, part.limits, sniffed);
  let controller;
  const readable = new ReadableStream({
    start(c) {
      controller = c;
    }
  });
  const write = { type: type2, signal: part.signal };
  if (part.bucket.create) {
    part.opened = {
      type: type2,
      controller,
      write: part.bucket.create(readable, write)
    };
  } else {
    const key = await keyFor(type2);
    const handle = part.bucket.file(key);
    part.opened = {
      type: type2,
      controller,
      handle,
      key,
      write: handle.write(readable, write).then(() => handle)
    };
  }
  part.opened.write.catch(() => {
  });
}
async function push({ controller, write }, data) {
  try {
    if (data) controller.enqueue(data);
    else controller.close();
  } catch (error) {
    await write;
    throw error;
  }
}
async function feedPart(part, data) {
  if (data.length === 0) return;
  if (part.kind === "text") {
    part.chunks.push(data);
    return;
  }
  if (part.kind !== "file") return;
  if (!part.opened) {
    part.head.push(data);
    part.headSize += data.length;
    if (part.headSize < HEAD_SIZE) return;
    await openFile(part);
    const head = Buffer.concat(part.head);
    await push(part.opened, head);
    part.size += head.length;
    await checkSize(part, head.length);
    return;
  }
  await push(part.opened, data);
  part.size += data.length;
  await checkSize(part, data.length);
}
async function endPart(part, body) {
  if (part.kind === "text") {
    const buf = Buffer.concat(part.chunks);
    const value = isProbablyText(buf) ? buf.toString("utf-8").trim() : buf;
    addField(body, part.name, value);
    return;
  }
  if (part.kind !== "file") return;
  if (!part.opened) {
    await openFile(part);
    const head = Buffer.concat(part.head);
    if (head.length) {
      await push(part.opened, head);
      part.size += head.length;
      await checkSize(part, head.length);
    }
  }
  const opened = part.opened;
  await push(opened);
  const file2 = await opened.write;
  const { minFileSize } = part.limits;
  if (minFileSize != null && part.size < parseBytes(minFileSize)) {
    await discard(file2);
    throw errors_default.UPLOAD_TOO_SMALL({
      name: part.filename,
      size: String(part.size),
      limit: String(minFileSize)
    });
  }
  part.budget.stored.push(file2);
  const uploaded2 = new UploadedFile({
    name: part.filename,
    // Bun's S3 files have no `path`
    path: file2.path ?? opened.key,
    type: opened.type,
    size: part.size
  });
  addField(body, part.name, uploaded2);
}

// src/body/multipart.ts
function getBoundary(header) {
  if (!header) return null;
  for (const item of header.split(";")) {
    const part = item.trim();
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim().toLowerCase() !== "boundary") continue;
    const value = part.slice(eq + 1).trim().replace(/^"(.*)"$/, "$1");
    return value || null;
  }
  return null;
}
var BREAK = Buffer.from("\r\n\r\n");
async function parseMultipart(stream, boundary, bucket2, limits, max = INF, signal, stored = []) {
  const budget = { used: 0, max: INF, files: 0, stored };
  const delim = Buffer.from(`\r
--${boundary}`);
  const body = {};
  let buf = Buffer.from("\r\n");
  let state = "boundary";
  let part = null;
  let kept = 0;
  const keep = (bytes) => {
    kept += bytes;
    if (kept > max) throw tooLarge(max);
  };
  const feed = (p, data) => {
    if (p.kind === "text") keep(data.length);
    return feedPart(p, data);
  };
  for await (const chunk of asIterable(stream)) {
    buf = Buffer.concat([buf, Buffer.from(chunk)]);
    let advanced = true;
    while (advanced) {
      advanced = false;
      if (state === "boundary") {
        const i = buf.indexOf(delim);
        if (i === -1) {
          if (buf.length >= delim.length) {
            buf = buf.subarray(buf.length - delim.length + 1);
          }
          break;
        }
        if (buf.length < i + delim.length + 2) break;
        const after = i + delim.length;
        if (buf[after] === 45 && buf[after + 1] === 45) return body;
        buf = buf.subarray(after + 2);
        state = "headers";
        advanced = true;
      } else if (state === "headers") {
        const i = buf.indexOf(BREAK);
        if (i === -1) {
          if (kept + buf.length > max) throw tooLarge(max);
          break;
        }
        keep(i);
        part = startPart(
          buf.subarray(0, i).toString("utf-8"),
          bucket2,
          limits,
          budget,
          signal
        );
        buf = buf.subarray(i + BREAK.length);
        state = "body";
        advanced = true;
      } else {
        const i = buf.indexOf(delim);
        if (i === -1) {
          const safe = buf.length - (delim.length - 1);
          if (safe > 0 && part) {
            await feed(part, buf.subarray(0, safe));
            buf = buf.subarray(safe);
          }
          break;
        }
        if (part) {
          await feed(part, buf.subarray(0, i));
          await endPart(part, body);
          part = null;
        }
        buf = buf.subarray(i);
        state = "boundary";
        advanced = true;
      }
    }
  }
  if (part) await endPart(part, body);
  return body;
}

// src/body/parseBody.ts
function toStream(input) {
  if (input instanceof ReadableStream) return input;
  return new ReadableStream({
    start(controller) {
      controller.enqueue(input);
      controller.close();
    }
  });
}
async function toBuffer(input, max = INF) {
  if (!(input instanceof ReadableStream)) {
    if (input.length > max) throw tooLarge(max);
    return input;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of asIterable(input)) {
    total += chunk.byteLength;
    if (total > max) throw tooLarge(max);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
function parseUrlEncoded(text) {
  const out = {};
  for (const [raw, value] of new URLSearchParams(text)) {
    const key = raw.replace(/\[\]$/, "");
    const existing = out[key];
    if (existing === void 0) out[key] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else out[key] = [existing, value];
  }
  return out;
}
async function streamRawToBucket(stream, type2, bucket2, limits, signal, stored = []) {
  const part = makeFilePart(
    "body",
    "upload",
    type2,
    bucket2,
    limits,
    { used: 0, max: INF, files: 0, stored },
    signal
  );
  for await (const chunk of asIterable(stream)) {
    await feedPart(part, Buffer.from(chunk));
  }
  const body = {};
  await endPart(part, body);
  return part.size ? body.body : void 0;
}
async function parseBody(input, contentType, dest, max = INF, length, signal, stored = []) {
  const type2 = Array.isArray(contentType) ? contentType[0] : contentType;
  let bucket2;
  let limits = {};
  if (dest && typeof dest === "object" && "bucket" in dest) {
    bucket2 = dest.bucket;
    const { maxFileSize: maxFileSize2, maxTotalSize, maxFiles, minFileSize, fileType: fileType2 } = dest;
    limits = { maxFileSize: maxFileSize2, maxTotalSize, maxFiles, minFileSize, fileType: fileType2 };
  } else {
    bucket2 = dest;
  }
  const kind = bodyKind(type2);
  if (kind === "multipart") {
    const boundary = getBoundary(type2);
    if (!boundary) throw errors_default.BODY_INVALID_MULTIPART();
    return parseMultipart(
      toStream(input),
      boundary,
      bucket2,
      limits,
      max,
      signal,
      stored
    );
  }
  if (kind === "text") {
    const buf = await toBuffer(input, max);
    return buf.length ? buf.toString("utf-8") : void 0;
  }
  if (kind === "json") {
    const buf = await toBuffer(input, max);
    if (!buf.length) return void 0;
    try {
      return JSON.parse(buf.toString("utf-8"));
    } catch {
      throw errors_default.BODY_INVALID_JSON();
    }
  }
  if (kind === "form") {
    const buf = await toBuffer(input, max);
    return buf.length ? parseUrlEncoded(buf.toString("utf-8")) : void 0;
  }
  if (bucket2 === false) {
    const buf = await toBuffer(input, max);
    return buf.length ? buf : void 0;
  }
  if (!bucket2)
    throw errors_default.UPLOAD_NOT_CONFIGURED({ name: "the request body" });
  const { maxFileSize } = limits;
  if (length != null && maxFileSize != null && length > parseBytes(maxFileSize)) {
    throw errors_default.UPLOAD_TOO_LARGE({
      name: "the request body",
      size: String(length),
      limit: String(maxFileSize)
    });
  }
  return streamRawToBucket(
    toStream(input),
    type2,
    bucket2,
    limits,
    signal,
    stored
  );
}

// src/body/body.ts
var bodies = /* @__PURE__ */ new WeakMap();
function setBody(ctx, body) {
  if (body) bodies.set(ctx, body);
}
var uploaded = /* @__PURE__ */ new WeakMap();
async function discardUploads(ctx) {
  await Promise.all((uploaded.get(ctx) ?? []).map(discard));
}
async function resolveBody(ctx, mode = "auto", max = resolveMax(void 0)) {
  const stream = bodies.get(ctx);
  if (!stream) return void 0;
  if (mode === "stream") return stream;
  const contentType = String(ctx.headers["content-type"] || "");
  const isMultipart = bodyKind(contentType) === "multipart";
  const declared = Number(ctx.headers["content-length"]);
  const trustDeclared = !isMultipart && !ctx.options.uploads;
  if (max !== INF && trustDeclared && declared > max) throw tooLarge(max);
  if (mode === "raw") {
    const raw = await toBuffer(stream, max);
    if (!raw.length) return void 0;
    if (!ctx.headers["content-length"]) {
      ctx.headers["content-length"] = String(raw.length);
    }
    return raw;
  }
  let size = 0;
  const counted = stream.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        size += chunk.byteLength;
        controller.enqueue(chunk);
      }
    })
  );
  const stored = [];
  uploaded.set(ctx, stored);
  const parsed = await parseBody(
    counted,
    ctx.headers["content-type"],
    ctx.options.uploads,
    max,
    Number.isFinite(declared) ? declared : void 0,
    ctx.signal,
    stored
  );
  if (size && !ctx.headers["content-length"]) {
    ctx.headers["content-length"] = String(size);
  }
  return parsed;
}

// src/http/clientIp.ts
var normalize = (ip = "") => ip.trim().toLowerCase().replace(/^\[(.+)\](:\d+)?$/, "$1").replace(/^::ffff:/, "").replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1");
var PRIVATE = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
var isPrivate = (raw) => {
  const ip = normalize(raw);
  if (!ip) return false;
  if (PRIVATE.test(ip)) return true;
  return ip === "::1" || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip);
};
function isTrusted(peer, trustProxy) {
  return trustProxy === false ? false : isPrivate(peer);
}
function clientIp(headers2, opts = {}) {
  const { remoteAddress = "", trustProxy = true, platformHeader } = opts;
  const peer = normalize(remoteAddress);
  if (!peer && platformHeader) {
    const value = normalize(headerValue(headers2[platformHeader]));
    if (value) return value;
  }
  if (!isTrusted(peer, trustProxy)) return peer;
  if (typeof trustProxy === "string") {
    return normalize(headerValue(headers2[trustProxy])) || peer;
  }
  const chain = headerValue(headers2["x-forwarded-for"]).split(",").map(normalize).filter(Boolean);
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!isPrivate(chain[i])) return chain[i];
  }
  return peer;
}

// src/util/define.ts
function define(obj, key, cb) {
  Object.defineProperty(obj, key, {
    configurable: true,
    get() {
      const value = cb(obj);
      Object.defineProperty(obj, key, {
        configurable: true,
        writable: true,
        value
      });
      return obj[key];
    }
  });
}

// src/http/forwarded.ts
var firstHop = (value) => headerValue(value).split(",")[0].trim() || void 0;
function forwarded(url, headers2, trusted) {
  if (!trusted) return;
  const proto = firstHop(headers2["x-forwarded-proto"]);
  if (proto === "http" || proto === "https") url.protocol = `${proto}:`;
  const host = firstHop(headers2["x-forwarded-host"]);
  const port = firstHop(headers2["x-forwarded-port"]);
  if (host?.includes(":")) {
    url.host = host;
  } else if (host) {
    url.hostname = host;
    url.port = port ?? "";
  } else if (port) {
    url.port = port;
  }
}

// src/http/normalizePath.ts
var RESERVED = /[/\\%?#]/;
function normalizePath(path) {
  return path.replace(/%[0-9a-f]{2}/gi, (escape) => {
    const code = Number.parseInt(escape.slice(1), 16);
    const char = String.fromCharCode(code);
    const plain = code >= 32 && code < 127 && !RESERVED.test(char);
    return plain ? char : escape.toUpperCase();
  }).replace(/(?<!\/)\/+$/, "");
}

// src/http/parseCookies.ts
function parseCookies(cookies2) {
  if (!cookies2) return {};
  const cookieStr = Array.isArray(cookies2) ? cookies2[0] : cookies2;
  if (!cookieStr) return {};
  return Object.fromEntries(
    cookieStr.split(/;\s*/).map((part) => {
      const [key, ...rest] = part.split("=");
      const value = rest.join("=");
      try {
        return [key, decodeURIComponent(value)];
      } catch {
        return [key, value];
      }
    })
  );
}

// src/middle/timer.ts
function createTime() {
  const times2 = [["init", performance.now()]];
  const time = (name) => times2.push([name, performance.now()]);
  time.times = times2;
  time.headers = () => {
    const r2 = (t) => Math.round(t);
    const times3 = time.times;
    const timing = times3.slice(1).map(([name, time2], i) => `${name};dur=${r2(time2 - times3[i][1])}`).join(", ");
    return timing;
  };
  return time;
}

// src/context/createContext.ts
var PLATFORM_IP = {
  cloudflare: "cf-connecting-ip",
  netlify: "x-nf-client-connection-ip"
};
function createContext(app, {
  method: rawMethod,
  headers: rawHeaders,
  url: rawUrl,
  signal,
  remoteAddress,
  body
}) {
  const init = performance.now();
  const method = rawMethod?.toLowerCase() || "get";
  const headers2 = parseHeaders_default(rawHeaders);
  const cookies2 = parseCookies(headers2.cookie);
  const url = new URL(rawUrl);
  url.pathname = normalizePath(url.pathname);
  const { trustProxy } = app.settings.security;
  const platformHeader = PLATFORM_IP[app.platform.provider ?? ""];
  forwarded(url, headers2, isTrusted(normalize(remoteAddress), trustProxy));
  define(
    url,
    "query",
    (url2) => Object.fromEntries(url2.searchParams.entries())
  );
  const ctx = {
    options: app.settings,
    platform: app.platform,
    url,
    // Possibly not a real Method: handleRequest rejects it inside its boundary
    method,
    body: void 0,
    headers: headers2,
    cookies: cookies2,
    signal,
    init,
    time: createTime(),
    app,
    ip: clientIp(headers2, { remoteAddress, trustProxy, platformHeader })
  };
  setBody(ctx, body);
  return ctx;
}

// src/context/isValidMethod.ts
var methods = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
  "socket"
];
function isValidMethod(method) {
  return methods.includes(method);
}

// src/http/csrf.ts
var SAFE = ["get", "head", "options"];
var hostOf = (origin) => {
  try {
    return new URL(origin).host;
  } catch {
    return void 0;
  }
};
function explain(ctx, origin, listed) {
  const { cors } = ctx.options;
  const method = ctx.method.toUpperCase();
  const known = origin && origin !== "null";
  const from = known ? origin : "a page that hides its origin";
  let fix = "It cannot be added to `cors` by name, since it is a sandboxed iframe, a local file or a page with `Referrer-Policy: no-referrer`.";
  if (listed) {
    fix = `\`cors\` allows that site, but not ${method}: add it to \`methods\` in \`cors\`.`;
  } else if (known) {
    fix = cors ? `If you trust that site, add '${origin}' to the origins in \`cors\`.` : `If you trust that site, allow it with \`cors: '${origin}'\`.`;
  }
  const proxy = ctx.headers["sec-fetch-site"] ? "" : `
  If your app is not at ${ctx.url.origin}, your proxy is not passing its real address: check \`security.trustProxy\` and the \`Host\` header.`;
  return `[server:csrf] Refused ${method} ${ctx.url.pathname} from ${from}, since this app is ${ctx.url.origin} and another site could be acting as your visitor.
  ${fix}${proxy}
  https://server-js.com/documentation/errors#cross_site`;
}
function checkCsrf(ctx) {
  if (!ctx.options.security.csrf || SAFE.includes(ctx.method)) return;
  const site = headerValue(ctx.headers["sec-fetch-site"]);
  if (site === "same-origin" || site === "none") return;
  const origin = headerValue(ctx.headers.origin);
  if (!site && !origin) return;
  if (!site && hostOf(origin) === ctx.url.host) return;
  const open = ctx.app.settings.auth?.openPath;
  if (open && ctx.url.pathname.startsWith(`${open}/`)) return;
  const { cors } = ctx.options;
  const listed = Boolean(cors && matchOrigin(cors.origin, origin));
  const methods2 = cors?.methods.toLowerCase().split(/\s*,\s*/) ?? [];
  if (listed && methods2.includes(ctx.method)) return;
  explained.add(ctx);
  console.warn(explain(ctx, origin, listed));
  throw errors_default.CROSS_SITE();
}

// src/pipeline/parseResponse.ts
async function parseResponse(out, ctx) {
  if (!out && typeof out !== "string") return null;
  if (typeof out === "function") {
    const markup = out.html === true;
    out = await out(ctx);
    if (!out && typeof out !== "string") return null;
    if (markup) return await type("html").send(out);
  }
  if (typeof out === "number") {
    if (!Number.isInteger(out) || out < 200 || out > 599) {
      throw new Error(
        `\`return ${out}\` is read as a status code, which must be 200 to 599. To send the number itself as the body, return json(${out}).`
      );
    }
    return new Response(null, { status: out });
  }
  if (!(out instanceof Response) || out.url) {
    out = await send(out);
  }
  out = await applyLogin(out, ctx);
  wireSse(out, ctx);
  return out;
}
function writable(out) {
  try {
    out.headers.delete("x-frozen");
    return out;
  } catch {
    return new Response(out.body, out);
  }
}
async function finalize(out, ctx) {
  out = writable(out);
  applyCors(out, ctx);
  applySecurity(out, ctx);
  applyRetryAfter(out, ctx);
  out = await applyCache(out, ctx);
  const stale = toClear(ctx);
  const replaced = out.headers.getSetCookie().some((one) => one.startsWith(`${stale}=`));
  if (stale && !replaced) {
    out.headers.append(
      "set-cookie",
      clearCookie(stale, ctx.app.settings.auth?.domain)
    );
  }
  if (ctx.time.times.length > 1) {
    out.headers.set("Server-Timing", ctx.time.headers());
  }
  return out;
}

// src/errors/ValidationError.ts
var ValidationError = class extends errors_default {
  source;
  issues;
  constructor(source, issues) {
    const code = source === "response" ? "VALIDATION_FAILED" : "INVALID_REQUEST";
    const { status: status2, message } = definition(code);
    super(code, status2, message, { source });
    this.source = source;
    this.issues = issues;
  }
};

// src/pipeline/validate.ts
async function run(schema, value, source) {
  const result = await schema["~standard"].validate(value);
  if (result.issues) throw new ValidationError(source, result.issues);
  return result.value;
}
async function validateRequest(ctx, options) {
  if (options.body) {
    ctx.body = await run(options.body, ctx.body ?? {}, "body");
  }
  if (options.query) {
    const query = await run(options.query, ctx.url.query || {}, "query");
    replace(ctx.url.query, query);
  }
  if (options.params) {
    const params = await run(options.params, ctx.url.params || {}, "params");
    replace(ctx.url.params, params);
  }
}
async function validateResponse(out, options) {
  if (!options.response) return out;
  const isData = out?.constructor === Object || Array.isArray(out) || out instanceof UploadedFile;
  if (!isData) return out;
  return await run(options.response, out, "response");
}
function replace(target2, values) {
  for (const key of Object.keys(target2)) delete target2[key];
  Object.assign(target2, values);
}

// src/pipeline/handleRequest.ts
async function handleRequest(app, reqInfo) {
  const ctx = createContext(app, reqInfo);
  let res = await getResponse(app, ctx);
  if (ctx.signal.aborted) return res;
  res = await finalize(res, ctx);
  if (ctx.options.onResponse) {
    try {
      const replaced = await ctx.options.onResponse(res, ctx);
      if (replaced instanceof Response) res = replaced;
      else if (replaced != null) {
        console.error("[server:error] onResponse did not return a Response");
      }
    } catch (error) {
      res = await finalize(await runOnError(error, ctx), ctx);
    }
  }
  if (res.body && ctx.method === "head") {
    res.body.cancel().catch(() => {
    });
    res = new Response(null, { status: res.status, headers: res.headers });
  }
  return res;
}
function storesFiles(ctx) {
  const { uploads, parser } = ctx.options;
  if (!uploads || parser === "raw" || parser === "stream") return false;
  const kind = bodyKind(String(ctx.headers["content-type"] || ""));
  return kind === "multipart" || kind === "file";
}
async function checkUploads2(ctx) {
  const validate2 = ctx.options.uploads ? ctx.options.uploads.validate : null;
  if (!validate2 || !storesFiles(ctx)) return;
  const allowed = await validate2(ctx);
  if (typeof allowed !== "boolean") {
    throw new Error(
      `\`uploads.validate\` must return true or false, got ${typeof allowed}`
    );
  }
  if (!allowed) throw errors_default.UPLOAD_NOT_ALLOWED();
}
var ROUTE_SETTINGS = ["parser", "cache", "uploads", "rateLimit"];
function settingsFor(app, route) {
  const local = ROUTE_SETTINGS.filter(
    (key) => route.options[key] !== void 0
  );
  if (!local.length) return app.settings;
  const merged = { ...app.settings };
  for (const key of local) Object.assign(merged, { [key]: route.options[key] });
  return merged;
}
var isPreflight = (ctx) => ctx.method === "options" && Boolean(ctx.headers["access-control-request-method"]);
async function getResponse(app, ctx) {
  try {
    if (!isValidMethod(ctx.method)) {
      throw errors_default.METHOD_NOT_ALLOWED({ method: ctx.method });
    }
    checkCsrf(ctx);
    if (isEnded(ctx)) return new Response(null, { status: 204 });
    const routes = ctx.method === "head" ? [...app.handlers.head, ...app.handlers.get] : app.handlers[ctx.method];
    let route;
    for (const candidate of routes) {
      const params = pathPattern(candidate.path, ctx.url.pathname || "/");
      if (!params) continue;
      route = candidate;
      define(ctx.url, "params", () => params);
      ctx.url.route = route.path;
      ctx.options = settingsFor(app, route);
      checkTraversal(params, ctx);
      await resolveUser(app, ctx);
      if (ctx.options.rateLimit && !isPreflight(ctx)) {
        const asset = await parseResponse(await assets(ctx), ctx);
        if (asset) return asset;
        checkRateLimit(ctx, route);
      }
      await checkUploads2(ctx);
      break;
    }
    if (!route && storesFiles(ctx)) {
      await resolveUser(app, ctx);
      await checkUploads2(ctx);
    }
    try {
      ctx.body = await resolveBody(
        ctx,
        ctx.options.parser,
        ctx.options.security.maxBodySize
      );
      if (route) await validateRequest(ctx, route.options);
    } catch (error) {
      await discardUploads(ctx);
      throw error;
    }
    if (route) {
      for (const cb of route.fns) {
        const res = await validateResponse(await cb(ctx), route.options);
        const out = await parseResponse(res, ctx);
        if (out) return out;
      }
    } else {
      for (const mw of app.middleware) {
        const out = await parseResponse(await mw(ctx), ctx);
        if (out) return out;
      }
    }
    throw errors_default.NOT_FOUND();
  } catch (error) {
    if (ctx.signal.aborted) return new Response(null, { status: 499 });
    return runOnError(error, ctx);
  }
}
async function runOnError(error, ctx) {
  try {
    const out = await ctx.options.onError(error, ctx);
    if (out instanceof Response) return out;
    console.error("[server:error] onError did not return a Response");
  } catch (hookError) {
    console.error(
      `[server:error] onError itself threw: ${hookError?.message}`
    );
  }
  return defaultOnError(error, ctx);
}

// src/context/writeResponse.ts
var drained = (response) => new Promise((resolve) => {
  if (response.destroyed) return resolve();
  const done3 = () => {
    response.off("drain", done3);
    response.off("close", done3);
    resolve();
  };
  response.on("drain", done3);
  response.on("close", done3);
});
async function writeResponse(out, response) {
  if (response.destroyed || response.writableEnded) {
    out.body?.cancel().catch(() => {
    });
    return;
  }
  response.writeHead(out.status || 200, parseHeaders_default(out.headers));
  try {
    if (out.body instanceof ReadableStream) {
      const reader = out.body.getReader();
      response.on("close", () => reader.cancel().catch(() => {
      }));
      while (true) {
        const { value, done: done3 } = await reader.read();
        if (done3) break;
        if (!response.write(value)) await drained(response);
      }
    } else {
      response.write(out.body || "");
    }
    response.end();
  } catch {
    if (!response.destroyed) response.destroy();
  }
}

// src/ws/wsNode.ts
var GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
var MAX_MESSAGE = 16 * 1024 ** 2;
var CONTINUATION = 0;
var TEXT = 1;
var BINARY = 2;
var CLOSE = 8;
var PING2 = 9;
var PONG = 10;
function encodeFrame(payload, opcode) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([128 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 128 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 128 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}
var NodeWebSocket = class {
  socket;
  handlers;
  buffer;
  fragments;
  fragmentSize;
  fragmentOpcode;
  closed;
  readyState;
  // The auth user resolved from the upgrade request (see attachWebsocket), or
  // undefined for an anonymous connection. Read by socket handlers as `ctx.user`.
  user;
  constructor(socket, handlers) {
    this.socket = socket;
    this.handlers = handlers;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentSize = 0;
    this.fragmentOpcode = TEXT;
    this.closed = false;
    this.readyState = 1;
  }
  send(data) {
    if (this.readyState !== 1) return;
    const isString2 = typeof data === "string";
    const payload = isString2 ? Buffer.from(data) : Buffer.from(data);
    this.write(payload, isString2 ? TEXT : BINARY);
  }
  // What a client has not read waits in memory, so one that stops reading is
  // disconnected. Its `close` runs later, not while someone is broadcasting.
  write(payload, opcode) {
    if (this.socket.writableLength > MAX_MESSAGE) {
      this.readyState = 2;
      console.warn(
        "[server:socket] Disconnected a client that is not reading its messages"
      );
      this.socket.destroy();
      return;
    }
    this.socket.write(encodeFrame(payload, opcode));
  }
  close(code = 1e3, reason = "") {
    if (this.closed) return;
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
    payload.writeUInt16BE(code, 0);
    payload.write(reason, 2);
    try {
      this.socket.write(encodeFrame(payload, CLOSE));
    } catch {
    }
    this.shutdown();
  }
  // Called once, whether the peer closed, the socket died, or we closed.
  shutdown() {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    try {
      this.socket.end();
    } catch {
    }
    this.handlers.onClose();
  }
  // Feed raw bytes from the TCP socket; parses as many complete frames as it can
  // and buffers the remainder for the next chunk.
  receive(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (true) {
      const buf = this.buffer;
      if (buf.length < 2) return;
      const fin = (buf[0] & 128) !== 0;
      const opcode = buf[0] & 15;
      const masked = (buf[1] & 128) !== 0;
      let len = buf[1] & 127;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (len > MAX_MESSAGE) {
        this.close(1009, "Message too big");
        return;
      }
      let mask = null;
      if (masked) {
        if (buf.length < offset + 4) return;
        mask = buf.subarray(offset, offset + 4);
        offset += 4;
      }
      if (buf.length < offset + len) return;
      const payload = Buffer.from(buf.subarray(offset, offset + len));
      if (mask) {
        for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      }
      this.buffer = buf.subarray(offset + len);
      this.frame(fin, opcode, payload);
    }
  }
  frame(fin, opcode, payload) {
    if (opcode === CLOSE) {
      this.shutdown();
      return;
    }
    if (opcode === PING2) {
      if (this.readyState === 1) this.write(payload, PONG);
      return;
    }
    if (opcode === PONG) return;
    if (opcode === CONTINUATION) {
      if (payload.length) this.fragments.push(payload);
      this.fragmentSize += payload.length;
    } else {
      this.fragments = [payload];
      this.fragmentSize = payload.length;
      this.fragmentOpcode = opcode;
    }
    if (this.fragmentSize > MAX_MESSAGE) {
      this.fragments = [];
      this.fragmentSize = 0;
      this.close(1009, "Message too big");
      return;
    }
    if (!fin) return;
    const full = this.fragments.length === 1 ? this.fragments[0] : Buffer.concat(this.fragments);
    this.fragments = [];
    this.fragmentSize = 0;
    const body = this.fragmentOpcode === TEXT ? full.toString("utf8") : full;
    this.handlers.onMessage(body);
  }
};
async function attachWebsocket(server2, app) {
  server2.on("upgrade", async (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    const key = req.headers["sec-websocket-key"];
    const upgrade = String(req.headers.upgrade || "").toLowerCase();
    if (upgrade !== "websocket" || !key || !app.handlers.socket.length) {
      socket.destroy();
      return;
    }
    const cookies2 = parseCookies(req.headers.cookie);
    let user;
    try {
      user = await socketUser(app, req.headers, cookies2);
    } catch {
      socket.write(
        "HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
      );
      socket.destroy();
      return;
    }
    const hash = await crypto.subtle.digest(
      "SHA-1",
      new TextEncoder().encode(key + GUID)
    );
    if (socket.destroyed || socket.readableEnded) {
      socket.destroy();
      return;
    }
    const accept = Buffer.from(hash).toString("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r
Upgrade: websocket\r
Connection: Upgrade\r
Sec-WebSocket-Accept: ${accept}\r
\r
`
    );
    socket.setTimeout(0);
    socket.setNoDelay(true);
    const ws = new NodeWebSocket(socket, {
      onMessage: (body) => app.websocket.message(ws, body),
      onClose: () => app.websocket.close(ws)
    });
    ws.user = user;
    app.websocket.open(ws);
    if (head?.length) ws.receive(head);
    socket.on("data", (chunk) => ws.receive(chunk));
    socket.on("end", () => ws.shutdown());
    socket.on("close", () => ws.shutdown());
    socket.on("error", () => ws.shutdown());
  });
}

// src/util/chunkArray.ts
function chunkArray(arr) {
  return arr.length >= 2 ? [[arr[0], arr[1]], ...chunkArray(arr.slice(2))] : [];
}

// src/context/handlers.ts
var Fetchable = async (app, request, env2) => {
  if (env2?.upgrade) {
    const wantsWs = String(request.headers.get("upgrade") || "").toLowerCase() === "websocket";
    if (wantsWs) {
      const headers2 = parseHeaders_default(request.headers);
      const cookies2 = parseCookies(headers2.cookie);
      let user;
      try {
        user = await socketUser(app, headers2, cookies2);
      } catch {
        return new Response("Unauthorized", { status: 401 });
      }
      if (env2.upgrade(request, { data: { user } })) {
        return new Response(null, { status: 101 });
      }
    }
  }
  if (env2 && app.platform.provider === "cloudflare") {
    Object.assign(globalThis.env, env2);
  }
  env2?.timeout?.(request, 255);
  try {
    const reqInfo = {
      method: request.method,
      headers: request.headers,
      url: request.url,
      signal: request.signal,
      // Bun passes its server here, which is where the socket IP comes from
      remoteAddress: env2?.requestIP?.(request)?.address || "",
      body: request.body
    };
    return await handleRequest(app, reqInfo);
  } catch (error) {
    console.error("[server:error]", error);
    return new Response("Server Error", { status: 500 });
  }
};
var Node = async (app) => {
  const http = await import("http");
  const server2 = http.createServer(
    async (request, response) => {
      const controller = new AbortController();
      response.on("finish", () => request.resume());
      response.on("close", () => {
        if (!response.writableFinished) controller.abort();
      });
      let out;
      try {
        const headers2 = new Headers(chunkArray(request.rawHeaders));
        const tls = request.socket.encrypted;
        const host = headers2.get("host") || `localhost:${app.settings.port}`;
        const reqInfo = {
          method: request.method || "get",
          headers: headers2,
          url: `${tls ? "https" : "http"}://${host}${request.url || "/"}`,
          signal: controller.signal,
          remoteAddress: request.socket.remoteAddress || "",
          // Pull-based, so nothing leaves the socket until resolveBody reads
          // it. A GET or HEAD has none, as with a standard Request.
          body: /^(GET|HEAD)$/i.test(request.method || "GET") ? null : ReadableStream.from(
            request.iterator({ destroyOnReturn: false })
          )
        };
        out = await handleRequest(app, reqInfo);
      } catch (error) {
        console.error("[server:error]", error);
        response.writeHead(500);
        response.end("Server Error");
        return;
      }
      await writeResponse(out, response);
    }
  );
  await attachWebsocket(server2, app);
  server2.listen(app.settings.port, () => {
    devLog("start", `http://localhost:${app.settings.port}/`);
  });
  return server2;
};

// src/ServerTest.ts
function isSerializable(body) {
  if (!body) return false;
  if (typeof body === "string") return false;
  if (body instanceof ReadableStream) return false;
  if (body instanceof FormData) return false;
  if (body instanceof Blob) return false;
  if (body instanceof ArrayBuffer) return false;
  if (ArrayBuffer.isView(body)) return false;
  if (body instanceof URLSearchParams) return false;
  return true;
}
var deletes = (attrs) => attrs.some((attr) => {
  const [rawKey, value = ""] = attr.split("=");
  const key = rawKey.trim().toLowerCase();
  if (key === "max-age") return Number(value) <= 0;
  if (key === "expires")
    return new Date(value.trim()).getTime() <= Date.now();
  return false;
});
function ServerTest(app) {
  const port = app.settings.port;
  const jar = /* @__PURE__ */ new Map();
  const keep = (res) => {
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = line.split(";");
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      if (deletes(attrs)) jar.delete(name);
      else jar.set(name, pair.slice(eq + 1).trim());
    }
  };
  const fetch2 = async (method, path, options = {}) => {
    const headers2 = new Headers(options.headers);
    let body = options.body;
    if (isSerializable(body)) {
      headers2.set("content-type", "application/json");
      body = JSON.stringify(body);
    }
    if (jar.size && !headers2.has("cookie")) {
      const sent = [...jar].map(([name, value]) => `${name}=${value}`);
      headers2.set("cookie", sent.join("; "));
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path) && !/^https?:\/\//i.test(path)) {
      throw new Error(
        `Only http(s) URLs can be tested, received "${path}". Pass a path, or the full URL of the host the request should hit.`
      );
    }
    const url = /^https?:\/\//i.test(path) ? path : `http://localhost:${port}${path}`;
    const res = await app.fetch(
      new Request(url, {
        ...options,
        method,
        headers: headers2,
        body
      }),
      // A test request comes from the machine running it, so the peer is
      // loopback: forwarding headers a test sends are trusted, as they would
      // be behind a real proxy.
      { requestIP: () => ({ address: "127.0.0.1" }) }
    );
    keep(res);
    return res;
  };
  return {
    get: (path, options) => fetch2("get", path, options),
    head: (path, options) => fetch2("head", path, options),
    post: (path, body, options) => fetch2("post", path, { body, ...options }),
    put: (path, body, options) => fetch2("put", path, { body, ...options }),
    patch: (path, body, options) => fetch2("patch", path, { body, ...options }),
    delete: (path, options) => fetch2("delete", path, options),
    options: (path, options) => fetch2("options", path, options),
    // The cookies the app has set so far, and a fresh session on demand
    get cookies() {
      return Object.fromEntries(jar);
    },
    clear: () => jar.clear()
  };
}

// src/index.ts
import { default as default2 } from "bucket";
var Server = class extends Router {
  /** @internal */
  platform;
  /** @internal */
  sockets;
  /** @internal */
  websocket;
  port;
  /** @internal Read by Bun, which refuses bodies over 128mb before our own limits run */
  maxRequestBodySize = Number.MAX_SAFE_INTEGER;
  constructor(options = {}) {
    super();
    this.platform = getMachine();
    this.settings = config(options, this.platform);
    if (this.settings.port) {
      this.port = this.settings.port;
    }
    this.sockets = [];
    this.websocket = createWebsocket(this.sockets, this.handlers);
    if (this.platform.runtime === "node") {
      Node(this).catch((error) => console.error("[server:start]", error));
    } else if (this.platform.runtime === "bun") {
      warnIfUnserved();
    }
    const app = this;
    if (this.settings.cors) app.use(preflight);
    app.use(assets);
    if (this.settings.auth) {
      auth(app);
    }
    if (this.settings.openapi) {
      app.get(this.settings.openapi.path, openapi_default);
    }
  }
  // Bound fields, not methods: a runtime that plucks the handler off the app
  // (`const { fetch } = app`) still gets one that knows its server.
  fetch = (req, env2) => {
    markServed();
    return Fetchable(this, req, env2);
  };
  test = () => ServerTest(this);
};
function server(options) {
  return new Server(options);
}
export {
  Server,
  errors_default as ServerError,
  UploadedFile,
  ValidationError,
  default2 as bucket,
  cache,
  cookies,
  server as default,
  download,
  file,
  headers,
  json,
  login,
  redirect,
  router,
  send,
  sse,
  status,
  type
};
