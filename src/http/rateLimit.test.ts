import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import server, { router, status } from "..";
import { parseRateLimit } from "./rateLimit";

const from = (ip: string) => ({ headers: { "x-forwarded-for": ip } });
const ok = () => "ok";

afterEach(() => {
  setSystemTime();
});

describe("parseRateLimit", () => {
  it("reads the requests and the time", () => {
    expect(parseRateLimit("100/minute")).toEqual({ max: 100, seconds: 60 });
    expect(parseRateLimit("5 / 15m")).toEqual({ max: 5, seconds: 900 });
    expect(parseRateLimit("10/second")).toEqual({ max: 10, seconds: 1 });
    expect(parseRateLimit("1/2 hours")).toEqual({ max: 1, seconds: 7200 });
  });

  it("refuses anything else at startup", () => {
    const wrong = ["100", "/minute", "0/minute", "5/0m", "5/15", "5/foo", ""];
    for (const rateLimit of [...wrong, 100, true] as any[]) {
      expect(() => server({ rateLimit })).toThrow(
        /`rateLimit` in `server\(\)` must be a limit like "100\/minute" or false/,
      );
      expect(() => router().get("/", { rateLimit }, ok)).toThrow(/rateLimit/);
    }
  });

  it("refuses one on a socket", () => {
    expect(() =>
      (router() as any).socket("message", { rateLimit: "5/m" }, ok),
    ).toThrow(/Sockets are not requests/);
  });
});

describe("rateLimit", () => {
  it("answers a 429 over the limit, until the time passes", async () => {
    setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const api = server({ rateLimit: "2/minute" }).get("/", ok).test();
    expect((await api.get("/")).status).toBe(200);
    setSystemTime(new Date("2030-01-01T00:00:20Z"));
    expect((await api.get("/")).status).toBe(200);
    const res = await api.get("/");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("40");
    expect(await res.text()).toBe("Too many requests, try again in 40s");
    setSystemTime(new Date("2030-01-01T00:01:00Z"));
    expect((await api.get("/")).status).toBe(200);
  });

  it("counts each IP on its own, and an IPv6 network as one", async () => {
    const api = server({ rateLimit: "1/hour" }).get("/", ok).test();
    const get = async (ip: string) => (await api.get("/", from(ip))).status;
    expect(await get("8.8.8.8")).toBe(200);
    expect(await get("8.8.8.8")).toBe(429);
    expect(await get("8.8.4.4")).toBe(200);
    expect(await get("2001:db8:1:2::1")).toBe(200);
    expect(await get("2001:0db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(429);
    expect(await get("2001:db8:1:3::1")).toBe(200);
    expect(await get("2001:db8::1")).toBe(200);
    expect(await get("2001:db8:0:0:5::1")).toBe(429);
  });

  it("counts by user when there is one, whatever the IP", async () => {
    const auth = (ctx: any) =>
      ctx.headers["x-user"] ? { id: ctx.headers["x-user"] } : undefined;
    const api = server({ auth, rateLimit: "1/hour" }).get("/", ok).test();
    const get = async (user: string, ip: string) => {
      const headers = { "x-user": user, "x-forwarded-for": ip };
      return (await api.get("/", { headers })).status;
    };
    expect(await get("a", "8.8.8.8")).toBe(200);
    expect(await get("b", "8.8.8.8")).toBe(200);
    expect(await get("a", "8.8.4.4")).toBe(429);
    expect(await get("", "8.8.8.8")).toBe(200);
  });

  it("shares one count, except for the routes with their own", async () => {
    const strict = { rateLimit: "1/hour" };
    const api = server({ rateLimit: "2/hour" })
      .get("/a", ok)
      .get("/b", ok)
      .post("/c", strict, ok)
      .use(router().post("/d", strict, ok))
      .get("/free", { rateLimit: false }, ok)
      .test();
    expect((await api.post("/c")).status).toBe(200);
    expect((await api.post("/c")).status).toBe(429);
    expect((await api.post("/d")).status).toBe(200);
    expect((await api.post("/d")).status).toBe(429);
    expect((await api.get("/a")).status).toBe(200);
    expect((await api.get("/b")).status).toBe(200);
    expect((await api.get("/a")).status).toBe(429);
    for (let i = 0; i < 5; i++) {
      expect((await api.get("/free")).status).toBe(200);
    }
  });

  it("does not share the count between servers with the same router", async () => {
    const shared = router().get("/", { rateLimit: "1/hour" }, ok);
    const one = server().use(shared).test();
    const two = server().use(shared).test();
    expect((await one.get("/")).status).toBe(200);
    expect((await two.get("/")).status).toBe(200);
    expect((await one.get("/")).status).toBe(429);
  });

  it("counts a HEAD like its GET", async () => {
    const api = server().get("/", { rateLimit: "1/hour" }, ok).test();
    expect((await api.head("/")).status).toBe(200);
    expect((await api.get("/")).status).toBe(429);
  });

  it("does not count CORS preflights nor public files", async () => {
    const api = server({
      cors: true,
      public: "./src/tests",
      rateLimit: "1/hour",
    })
      .options("*", ok)
      .get("*", ok)
      .test();
    const preflight = {
      headers: {
        origin: "https://a.com",
        "access-control-request-method": "POST",
      },
    };
    const { readdirSync } = await import("node:fs");
    const file = readdirSync("./src/tests").find((n) => /\.\w+$/.test(n));
    expect((await api.get("/")).status).toBe(200);
    expect((await api.get("/")).status).toBe(429);
    for (let i = 0; i < 3; i++) {
      expect((await api.options("/", preflight)).status).toBe(200);
      const res = await api.get(`/${file}`);
      expect(res.status).toBe(200);
      expect(await res.text()).not.toBe("ok");
    }
  });

  it("looks for a public file only once", async () => {
    let lookups = 0;
    const file = () => {
      lookups++;
      throw new Error("Not here");
    };
    const bucket = { file } as any;
    const api = server({ public: bucket, rateLimit: "9/m" }).get("*", ok);
    expect(await (await api.test().get("/x")).text()).toBe("ok");
    expect(lookups).toBe(1);
  });

  it("refuses before the uploads are checked or stored", async () => {
    let checks = 0;
    const validate = () => {
      checks++;
      return false;
    };
    const uploads = { bucket: "./nope", validate };
    const api = server({ uploads })
      .post("/", { rateLimit: "1/hour" }, ok)
      .test();
    const form = () => {
      const data = new FormData();
      data.set("file", new File(["hi"], "a.txt"));
      return data;
    };
    expect((await api.post("/", form())).status).toBe(403);
    expect((await api.post("/", form())).status).toBe(429);
    expect(checks).toBe(1);
  });

  it("sends CORS and Retry-After with a custom onError", async () => {
    const seen: string[] = [];
    const api = server({
      cors: true,
      rateLimit: "1/hour",
      onError: (error) => {
        seen.push(error.code!);
        return status(429).json({ error: "slow down" });
      },
    })
      .get("/", ok)
      .test();
    const origin = { headers: { origin: "https://a.com" } };
    await api.get("/", origin);
    const res = await api.get("/", origin);
    expect(await res.json()).toEqual({ error: "slow down" });
    expect(seen).toEqual(["RATE_LIMITED"]);
    expect(res.headers.get("retry-after")).toBe("3600");
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://a.com",
    );
  });
});
