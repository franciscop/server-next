import { describe, expect, it } from "bun:test";
import server from "..";

// Whatever reaches a route has to look the same to a middleware reading the path
describe("a guard on ctx.url.pathname", () => {
  const app = (path: string, guarded = path) =>
    server()
      .use((ctx) => (ctx.url.pathname === guarded ? 403 : undefined))
      .get(path, () => "secret")
      .test();

  for (const [path, tries, guarded] of [
    ["/admin", ["/admin", "/%61dmin", "/%61%64%6D%69%6e", "/admin/"]],
    ["/admin", ["/admin//", "/admin///", "/%61dmin//"]],
    ["/@me", ["/@me", "/%40me"]],
    ["/a:b", ["/a:b", "/a%3Ab", "/a%3ab"]],
    ["/café", ["/café", "/caf%C3%A9", "/caf%c3%a9"], "/caf%C3%A9"],
    ["/a b", ["/a b", "/a%20b", "/%61%20b"], "/a%20b"],
  ] as [string, string[], string?][]) {
    it(`cannot be skipped for ${path} with ${tries.at(-1)}`, async () => {
      const api = app(path, guarded);
      for (const url of tries) {
        expect(`${url} ${(await api.get(url)).status}`).toBe(`${url} 403`);
      }
    });
  }

  it("keeps the escapes that mean something else", async () => {
    const api = server()
      .get("/*", (ctx: any) => [ctx.url.pathname, ctx.url.params["*"]])
      .test();
    const get = async (url: string) => (await api.get(url)).json();
    expect(await get("/a%2fb")).toEqual(["/a%2Fb", ["a/b"]]);
    expect(await get("/a%3Fb%23c")).toEqual(["/a%3Fb%23c", ["a?b#c"]]);
    // Decoded only once
    expect(await get("/%2561dmin")).toEqual(["/%2561dmin", ["%61dmin"]]);
  });

  it("still answers a 400 to a broken escape", async () => {
    const api = app("/admin");
    for (const url of ["/%", "/%zz", "/%E0%A4%A"]) {
      expect((await api.get(url)).status).toBe(400);
    }
  });
});
