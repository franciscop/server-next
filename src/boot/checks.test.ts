import { Memory } from "bucket";
import { resolve } from "node:path";
import server, { router, status } from "..";

// Plain JS has no types to catch these, so they are written untyped here too
const app = (options?: any): any => server(options);
const fn = () => "ok";

describe("mistakes fail at startup", () => {
  it("says how to log requests without the old `log` option", () => {
    expect(() => app({ log: "info" })).toThrow(
      /`log` option is gone.*onResponse/,
    );
  });

  it("rejects a path in .use()", () => {
    const message = /\.use\(\) takes no path, got "\/api"/;
    expect(() => app().use("/api", router().get("/", fn))).toThrow(message);
    expect(() => app().use("/api", fn)).toThrow(message);
    expect(() => (router() as any).use("/api", fn)).toThrow(message);
  });

  it("rejects Express middleware", () => {
    const mw = (_req: any, _res: any, next: any) => next();
    const onError = (_e: any, _req: any, _res: any, next: any) => next();
    expect(() => app().use(mw)).toThrow(/3 arguments.*only given `ctx`/);
    expect(() => app().get("/", mw, fn)).toThrow(/\.get\("\/"\).*3 arguments/);
    expect(() => app().use(onError)).toThrow(/`onError` option/);
  });

  it("allows an optional argument of the app's own", async () => {
    const show = (ctx: any, id?: string) => id ?? ctx.url.pathname;
    const res = await server().get("/a", show).test().get("/a");
    expect(await res.text()).toBe("/a");
  });

  it("rejects what is not a function", () => {
    const get = (...args: any[]) => {
      return () => app().get("/x", ...args);
    };
    expect(get("Hello")).toThrow('.get("/x") takes functions, got "Hello".');
    expect(get(status(200))).toThrow(/takes functions, got a Reply/);
    expect(get(router())).toThrow(/takes functions, got a Router/);
    expect(get([fn, fn])).toThrow(/takes functions, got an array/);
    expect(get()).toThrow(/needs a function to run/);
    expect(get({ cache: "1h" })).toThrow(/needs a function to run/);
    expect(() => app().get(/^\/x/, fn)).toThrow(/got a RegExp/);
    expect(() => app().use({})).toThrow(
      ".use() takes functions, got an object",
    );
  });

  // Dropping it would leave the route open, as with a typo in a guard's name
  it("rejects a guard that is undefined", () => {
    const guards: any = {};
    expect(() => app().get("/", guards.admin, fn)).toThrow(/got undefined/);
    expect(() => app().get("/", fn, guards.admin)).toThrow(/got undefined/);
    expect(() => app().use(guards.admin)).toThrow(/got undefined/);
  });

  it("rejects unknown options, naming the valid ones", () => {
    expect(() => app({ prot: 3000 })).toThrow(
      /Unknown option `prot` in `server\(\)`.*`port`/,
    );
    expect(() => app().get("/x", { cachee: "1h" }, fn)).toThrow(
      /Unknown option `cachee` in \.get\("\/x"\).*`cache`/,
    );
    expect(() => app({ toString: 1 })).toThrow(/Unknown option `toString`/);
    expect(() => app({ prot: undefined })).not.toThrow();
  });

  it("rejects unknown options inside of another", () => {
    expect(() => app({ cors: { origins: "https://a.com" } })).toThrow(
      "Unknown option `origins` in `cors`. Use `origin`, `methods`, `headers`, `credentials`.",
    );
    expect(() => app({ security: { xssProtection: false } })).toThrow(
      /Unknown option `xssProtection` in `security`.*`frameGuard`/,
    );
    expect(() => app({ security: { frameguard: "DENY" } })).toThrow(
      "The `security.frameguard` option is now `security.frameGuard`.",
    );
  });

  const wrong: [any, string][] = [
    [
      { parser: "json" },
      '`parser` in `server()` must be "auto", "raw" or "stream", got "json".',
    ],
    [
      { port: "abc" },
      '`port` in `server()` must be a number or a numeric string, got "abc".',
    ],
    [
      { port: NaN },
      "`port` in `server()` must be a number or a numeric string, got NaN.",
    ],
    [
      { cache: NaN },
      "`cache` in `server()` must be a string, a number or false, got NaN.",
    ],
    [
      { security: { maxBodySize: NaN } },
      "`maxBodySize` in `security` must be a number, a string or false, got NaN.",
    ],
    [{ onError: "x" }, '`onError` in `server()` must be a function, got "x".'],
    [
      { onResponse: {} },
      "`onResponse` in `server()` must be a function, got an object.",
    ],
    [
      { cache: true },
      "`cache` in `server()` must be a string, a number or false, got true.",
    ],
    [
      { secrets: 5 },
      "`secrets` in `server()` must be a string or an array, got 5.",
    ],
    [
      { openapi: [] },
      "`openapi` in `server()` must be true or false, a string or an object, got an array.",
    ],
    [
      { cors: () => true },
      "`cors` in `server()` must be true or false, a string, an array or an object, got a function.",
    ],
    [
      { cors: { origin: false } },
      "`origin` in `cors` must be true, a string or an array, got false.",
    ],
    [
      { cors: { origin: null } },
      "`origin` in `cors` must be true, a string or an array, got null.",
    ],
    [
      { cors: { credentials: "yes" } },
      '`credentials` in `cors` must be true or false, got "yes".',
    ],
    [
      { security: { csp: true } },
      "`csp` in `security` must be a string or false, got true.",
    ],
    [
      { security: { etag: "no" } },
      '`etag` in `security` must be true or false, got "no".',
    ],
  ];
  for (const [options, message] of wrong) {
    it(`says that ${message}`, () => {
      expect(() => app(options)).toThrow(message);
    });
  }

  // Leaving it out is any site, so an unset variable would open it to everyone
  it("rejects an empty cors origin", () => {
    for (const origin of [undefined, ""]) {
      expect(() => app({ cors: { origin } })).toThrow(
        "`origin` in `cors` is empty",
      );
    }
  });

  const issuer = { issuer: "https://a.com", audience: "app" };
  const flow = {
    providers: { github: { clientId: "a", clientSecret: "b" } },
    strategy: "cookie",
  };
  const nested: [any, string][] = [
    [
      { uploads: { bucket: "./x", maxSize: 1 } },
      "Unknown option `maxSize` in `uploads`",
    ],
    [
      { uploads: { bucket: "./x", maxFiles: "abc" } },
      '`maxFiles` in `uploads` must be a number, got "abc".',
    ],
    [
      { uploads: { bucket: "./x", maxFiles: NaN } },
      "`maxFiles` in `uploads` must be a number, got NaN.",
    ],
    [
      { uploads: { bucket: "./x", fileType: 5 } },
      "`fileType` in `uploads` must be a string or an array, got 5.",
    ],
    [{ openapi: { titel: "x" } }, "Unknown option `titel` in `openapi`"],
    [
      { auth: { ...flow, strategi: "jwt" } },
      "Unknown option `strategi` in `auth`",
    ],
    [
      { auth: { ...flow, getUser: "x" } },
      '`getUser` in `auth` must be a function, got "x".',
    ],
    [
      { auth: { ...flow, redirect: { signin: "/" } } },
      "Unknown option `signin` in `auth.redirect`",
    ],
    [
      { auth: { ...issuer, audiense: "x" } },
      "Unknown option `audiense` in `auth`",
    ],
  ];
  for (const [options, message] of nested) {
    it(`says ${message}`, () => {
      expect(() => app({ secrets: "a", ...options })).toThrow(message);
    });
  }

  it("accepts the extra settings of a login provider", () => {
    const github = { clientId: "a", clientSecret: "b", allow_signup: "false" };
    const redirect = { login: "/me", error: "/oops" };
    const auth = { providers: { github }, strategy: "cookie", redirect };
    expect(() => app({ secrets: "a", auth })).not.toThrow();
    expect(() => app({ auth: issuer })).not.toThrow();
  });

  const routes: [any, string][] = [
    [
      { parser: "json" },
      '`parser` in .get("/x") must be "auto", "raw" or "stream", got "json".',
    ],
    [
      { cache: true },
      '`cache` in .get("/x") must be a string, a number or false, got true.',
    ],
    [
      { schema: { tags: "x" } },
      'The `schema` option of .get("/x") is now `openapi`.',
    ],
    [
      { openapi: { tag: "x" } },
      'Unknown option `tag` in the `openapi` of .get("/x")',
    ],
    [
      { openapi: { title: 5 } },
      '`title` in the `openapi` of .get("/x") must be a string, got 5.',
    ],
    [
      { uploads: { bucket: "./x", maxSize: 1 } },
      "Unknown option `maxSize` in `uploads`",
    ],
  ];
  for (const [options, message] of routes) {
    it(`says ${message}`, () => {
      expect(() => app().get("/x", options, fn)).toThrow(message);
    });
  }

  it("names the option when it is not a folder nor a bucket", () => {
    const message = "must be a folder path or a bucket, got true.";
    expect(() => app({ public: true })).toThrow(`\`public\` ${message}`);
    expect(() => app({ uploads: true })).toThrow(`\`uploads\` ${message}`);
  });

  it("rejects unknown param types", () => {
    for (const path of [
      "/:id(foo)",
      "/:id(\\d+)",
      "/a/:id()/b",
      "/:id(Number)",
    ]) {
      expect(() => app().get(path, fn)).toThrow(/Invalid parameter ":id\(/);
    }
    const fine = [
      "/:id",
      "/:id?",
      "/:id(number)",
      "/:id(date)?",
      "/:id(string)/b",
      "/:some-id",
      "/wiki/Foo_(bar)",
      "/files/*",
    ];
    for (const path of fine) expect(() => app().get(path, fn)).not.toThrow();
  });

  it("rejects unknown socket events", () => {
    const message = /never runs.*"open", "message" and "close"/;
    expect(() => app().socket("connected", fn)).toThrow(message);
    expect(() => app().socket(fn)).toThrow(message);
    expect(() => (router() as any).socket("/chat", fn)).toThrow(message);
    for (const event of ["open", "message", "close"]) {
      expect(() => app().socket(event, fn)).not.toThrow();
    }
  });

  it("rejects options that the method never reads", () => {
    const body = { "~standard": { validate: (value: any) => ({ value }) } };
    expect(() => app().socket("open", { cache: false }, fn)).toThrow(
      "Sockets are not requests, so they take no `cache`.",
    );
    expect(() => app().get("/", { body }, fn)).toThrow(/Use a `query` schema/);
    expect(() => app().head("/", { body }, fn)).toThrow(/has no body/);
    expect(() => app().delete("/", { body }, fn)).not.toThrow();
  });

  it("accepts every form of the options", () => {
    const fine: any[] = [
      { port: 3001 },
      { port: "3001" },
      { port: "" },
      { port: undefined },
      { parser: "raw", cache: "1h", openapi: "/api.json" },
      { cache: 0, openapi: { title: "Notes" }, onError: fn, onResponse: fn },
      { cache: false, secrets: ["a", "b"] },
      { cors: ["https://a.com"] },
      { cors: { methods: "GET", headers: ["x-a"] } },
      { cors: { origin: true } },
      { security: { trustProxy: "false", maxBodySize: false, hsts: "x" } },
      { security: { csp: "default-src 'self'", coop: false } },
    ];
    for (const options of fine) expect(() => app(options)).not.toThrow();
  });

  for (const key of ["body", "query", "params", "response"]) {
    it(`rejects a \`${key}\` that is not a schema`, () => {
      const options = { [key]: { name: "string" } };
      expect(() => app().post("/", options, fn)).toThrow(
        new RegExp(`\`${key}\` in .*must be a Standard Schema.*an object`),
      );
      expect(() => app().post("/", { [key]: null }, fn)).toThrow(/got null/);
    });
  }
});

describe("an app Bun never serves", () => {
  const run = async (code: string) => {
    const src = JSON.stringify(resolve("src/index.ts"));
    const proc = Bun.spawn(
      [process.execPath, "-e", `import server from ${src}; ${code}`],
      { stdout: "pipe", stderr: "pipe", env: { ...process.env, PORT: "" } },
    );
    const text = await new Response(proc.stderr).text();
    return { text, code: await proc.exited };
  };

  it("warns without failing the process", async () => {
    const { text, code } = await run(`server().get("/", () => "x");`);
    expect(text).toContain("created but never served");
    expect(text).toContain("export default");
    expect(code).toBe(0);
  });

  it("stays quiet when the script made its own requests", async () => {
    const { text } = await run(
      `await server().get("/", () => "x").test().get("/");`,
    );
    expect(text).not.toContain("never served");
  });
});

describe("a single `fileType`", () => {
  it("filters like a list of one", async () => {
    const uploads: any = { bucket: Memory(), fileType: ".txt" };
    const api = server({ uploads })
      .post("/", () => "ok")
      .test();
    const send = (name: string, type: string) => {
      const form = new FormData();
      form.append("file", new File(["hello"], name, { type }));
      return api.post("/", form);
    };
    expect((await send("a.txt", "text/plain")).status).toBe(200);
    expect((await send("a.csv", "text/csv")).status).toBe(415);
  });
});
