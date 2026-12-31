import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import server from "..";

const OTHER = "https://other.com";
const ok = () => "ok";

let warn: ReturnType<typeof spyOn>;
beforeEach(() => {
  warn = spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});
const logged = () => warn.mock.calls.map(([line]: any) => line).join("\n");

const send = async (options: any, headers: any, method = "post") => {
  const api: any = server(options)
    .get("/", ok)
    .post("/", ok)
    .delete("/", ok)
    .options("/", ok)
    .test();
  const args = method === "post" ? [undefined, { headers }] : [{ headers }];
  return (await api[method]("/", ...args)).status;
};

describe("security.csrf", () => {
  it("allows its own pages, and what is not a browser", async () => {
    const own = { origin: "http://localhost:3000" };
    expect(await send({}, {})).toBe(200);
    expect(await send({}, own)).toBe(200);
    expect(await send({}, { ...own, "sec-fetch-site": "same-origin" })).toBe(
      200,
    );
    expect(await send({}, { "sec-fetch-site": "none" })).toBe(200);
    // A proxy that does not say that the visitor is on https
    expect(await send({}, { origin: "https://localhost:3000" })).toBe(200);
    expect(warn).not.toHaveBeenCalled();
  });

  it("trusts the browser over the address, which a proxy can change", async () => {
    const headers = {
      origin: "https://a.com",
      "sec-fetch-site": "same-origin",
    };
    expect(await send({}, headers)).toBe(200);
  });

  it("refuses the other sites and subdomains", async () => {
    for (const headers of [
      { origin: OTHER },
      { origin: OTHER, "sec-fetch-site": "cross-site" },
      { origin: "https://b.localhost:3000", "sec-fetch-site": "same-site" },
      { origin: "http://localhost:5173" },
      { origin: "null" },
      { origin: "nonsense" },
      { "sec-fetch-site": "cross-site" },
    ]) {
      expect(await send({}, headers)).toBe(403);
      expect(await send({}, headers, "delete")).toBe(403);
    }
  });

  it("does not check what only reads", async () => {
    const headers = { origin: OTHER, "sec-fetch-site": "cross-site" };
    for (const method of ["get", "head", "options"]) {
      expect(await send({}, headers, method)).toBe(200);
    }
  });

  it("allows the sites in cors, for their methods", async () => {
    const headers = { origin: OTHER, "sec-fetch-site": "cross-site" };
    for (const cors of [true, "*", OTHER, ["https://a.com", OTHER]]) {
      expect(await send({ cors }, headers)).toBe(200);
    }
    expect(await send({ cors: "https://a.com" }, headers)).toBe(403);
    const cors = { origin: "*", methods: "GET, POST" };
    expect(await send({ cors }, headers)).toBe(200);
    expect(await send({ cors }, headers, "delete")).toBe(403);
  });

  it("can be turned off", async () => {
    const security = { csrf: false };
    expect(await send({ security }, { origin: OTHER })).toBe(200);
  });

  it("refuses before auth, the body and the middleware", async () => {
    const ran: string[] = [];
    const auth = () => void ran.push("auth");
    const api = server({ auth, uploads: "./nope" })
      .use(() => void ran.push("use"))
      .post("/", ok)
      .test();
    const body = new FormData();
    body.set("file", new File(["hi"], "a.txt"));
    const headers = { origin: OTHER };
    expect((await api.post("/", body, { headers })).status).toBe(403);
    // Also with no route, where the global middleware could still act
    expect((await api.post("/other", body, { headers })).status).toBe(403);
    expect(ran).toEqual([]);
  });

  it("leaves the routes of an auth library to its own check", async () => {
    const auth = {
      handler: async () => new Response("theirs"),
      api: { getSession: async () => null },
    };
    const api = server({ auth }).post("/api/authors", ok).test();
    const options = { headers: { origin: OTHER } };
    const res = await api.post("/api/auth/sign-in", undefined, options);
    expect(await res.text()).toBe("theirs");
    const mine = await api.post("/api/authors", undefined, options);
    expect(mine.status).toBe(403);
  });

  it("reaches onError with its code", async () => {
    const onError = (error: any) => new Response(error.code, { status: 403 });
    const api = server({ onError }).post("/", ok).test();
    const res = await api.post("/", undefined, { headers: { origin: OTHER } });
    expect(await res.text()).toBe("CROSS_SITE");
  });
});

describe("the log of a refused request", () => {
  it("says who sent what, and how to allow it", async () => {
    await send({}, { origin: OTHER });
    expect(logged()).toContain(
      "[server:csrf] Refused POST / from https://other.com",
    );
    expect(logged()).toContain("this app is http://localhost:3000");
    expect(logged()).toContain("allow it with `cors: 'https://other.com'`");
  });

  it("mentions the proxy only when the address decided it", async () => {
    await send({}, { origin: OTHER, "sec-fetch-site": "cross-site" });
    expect(logged()).not.toContain("proxy");
    await send({}, { origin: OTHER });
    expect(logged()).toContain("your proxy is not passing its real address");
  });

  it("says it once, adding to the cors there is", async () => {
    await send({ cors: "https://a.com" }, { origin: OTHER });
    expect(logged()).toContain("add 'https://other.com' to the origins");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("says when only the method is missing", async () => {
    await send({ cors: { origin: "*", methods: "GET" } }, { origin: OTHER });
    expect(logged()).toContain("allows that site, but not POST");
  });

  it("does not suggest listing a hidden origin", async () => {
    await send({}, { origin: "null" });
    expect(logged()).toContain("a page that hides its origin");
    expect(logged()).toContain("cannot be added to `cors`");
  });
});
