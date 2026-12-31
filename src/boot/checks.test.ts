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
      /Unknown option `prot` in server\(\).*`port`/,
    );
    expect(() => app().get("/x", { cachee: "1h" }, fn)).toThrow(
      /Unknown option `cachee` in \.get\("\/x"\).*`cache`/,
    );
    expect(() => app({ toString: 1 })).toThrow(/Unknown option `toString`/);
    expect(() => app({ prot: undefined })).not.toThrow();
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
