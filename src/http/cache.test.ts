import server, { cache, cookies, status } from "../index";

describe("cache() reply helper", () => {
  it("sets Cache-Control from a duration string", async () => {
    const res = await cache("1h").send("hi");
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("accepts a number of seconds", async () => {
    const res = await cache(3600).send("hi");
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("false becomes no-store", async () => {
    const res = await cache(false).send("hi");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("cache option", () => {
  it("applies a global default to GET responses", async () => {
    const res = await server({ cache: "1h" })
      .get("/", () => "hi")
      .test()
      .get("/");
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("does not cache non-GET responses", async () => {
    const res = await server({ cache: "1h" })
      .post("/", () => "hi")
      .test()
      .post("/");
    expect(res.headers.get("cache-control")).toBe(null);
  });

  it("does not cache non-200 responses", async () => {
    const res = await server({ cache: "1h" })
      .get("/", () => status(201))
      .test()
      .get("/");
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe(null);
  });

  it("a per-route option overrides the global default", async () => {
    const res = await server({ cache: "1h" })
      .get("/", { cache: false }, () => "hi")
      .test()
      .get("/");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("a per-route option works without a global default", async () => {
    const res = await server()
      .get("/", { cache: "10m" }, () => "hi")
      .test()
      .get("/");
    expect(res.headers.get("cache-control")).toBe("public, max-age=600");
  });

  it("an explicit cache() in the handler is never overridden", async () => {
    const res = await server({ cache: "1h" })
      .get("/", () => cache("10m").send("hi"))
      .test()
      .get("/");
    expect(res.headers.get("cache-control")).toBe("public, max-age=600");
  });
});

describe("auto ETag", () => {
  it("adds a strong ETag to a buffered GET response", async () => {
    const res = await server()
      .get("/", () => "hello")
      .test()
      .get("/");
    expect(res.headers.get("etag")).toBeTruthy();
    expect(await res.text()).toBe("hello");
  });

  it("adds an ETag to a JSON response", async () => {
    const res = await server()
      .get("/", () => ({ a: 1 }))
      .test()
      .get("/");
    expect(res.headers.get("etag")).toBeTruthy();
  });

  it("returns 304 when If-None-Match matches", async () => {
    const api = server()
      .get("/", () => "hello")
      .test();
    const first = await api.get("/");
    const tag = first.headers.get("etag");
    const res = await api.get("/", { headers: { "if-none-match": tag! } });
    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
  });

  it("returns 200 when If-None-Match does not match", async () => {
    const res = await server()
      .get("/", () => "hello")
      .test()
      .get("/", { headers: { "if-none-match": '"nope"' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("hello");
  });

  it("does not ETag a streaming response", async () => {
    const stream = () =>
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode("streamed"));
          c.close();
        },
      });
    const res = await server()
      .get("/", () => stream())
      .test()
      .get("/");
    expect(res.headers.get("etag")).toBe(null);
    expect(await res.text()).toBe("streamed");
  });
});

describe("cache as a literal header", () => {
  it("sends a non-duration string as Cache-Control", async () => {
    const res = await cache("private, max-age=300").send("hi");
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
  });

  it("throws on a duration typo instead of sending it", () => {
    expect(() => cache("1 wek")).toThrow('Invalid `cache`: "1 wek"');
    expect(() => cache("1h30m")).toThrow("Invalid `cache`");
    expect(() => cache("-1h")).toThrow("Invalid `cache`");
  });

  it("throws on a duration typo at startup", () => {
    expect(() => server({ cache: "1 wek" })).toThrow("Invalid `cache`");
    expect(() => server().get("/", { cache: "2 hous" }, () => "hi")).toThrow(
      "Invalid `cache`",
    );
  });

  it("takes a literal string as the route option too", async () => {
    const res = await server()
      .get("/", { cache: "public, max-age=31536000, immutable" }, () => "hi")
      .test()
      .get("/");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
  });
});

describe("the cache option with personal responses", () => {
  const cacheOf = async (handler: any, options = {}, headers = {}) => {
    const api = server({ cache: "1h", ...options })
      .get("/", handler)
      .test();
    return (await api.get("/", { headers })).headers.get("cache-control");
  };

  it("is private for a signed-in user", async () => {
    const auth = () => ({ id: "1" });
    expect(await cacheOf(() => "hi", { auth })).toBe("private, max-age=3600");
  });

  it("is public for a visitor of the same app", async () => {
    const auth = () => undefined;
    expect(await cacheOf(() => "hi", { auth })).toBe("public, max-age=3600");
  });

  it("is private when it sets a cookie", async () => {
    const handler = () => cookies("a", "b").send("hi");
    expect(await cacheOf(handler)).toBe("private, max-age=3600");
  });

  it("is private for a request with an Authorization header", async () => {
    const headers = { authorization: "Bearer abc" };
    expect(await cacheOf(() => "hi", {}, headers)).toBe(
      "private, max-age=3600",
    );
  });

  it("sends a literal value as written", async () => {
    const options = { auth: () => ({ id: "1" }), cache: "public, max-age=5" };
    expect(await cacheOf(() => "hi", options)).toBe("public, max-age=5");
  });

  it("keeps no-store", async () => {
    const options = { auth: () => ({ id: "1" }), cache: false };
    expect(await cacheOf(() => "hi", options)).toBe("no-store");
  });
});

describe("the automatic ETag of streamed responses", () => {
  // It never ends, so reading it whole would never answer
  const endless = () =>
    new Response(
      new ReadableStream({
        start: (controller) => controller.enqueue(new Uint8Array(10)),
      }),
      { headers: { "content-length": "5000" } },
    );

  it("does not wait for a Response with a length", async () => {
    const api = server().get("/", endless).test();
    const res = await api.get("/");
    expect(res.headers.get("etag")).toBe(null);
    expect(res.headers.get("content-length")).toBe("5000");
    await res.body!.cancel();
  }, 1000);

  it("does not wait for one that is sent", async () => {
    const api = server()
      .get("/", () => status(200).send(endless()))
      .test();
    const res = await api.get("/");
    expect(res.headers.get("etag")).toBe(null);
    await res.body!.cancel();
  }, 1000);

  it("is still added to a reply inside another", async () => {
    const api = server()
      .get("/", () => status(200).send(status(200).send("hi")))
      .test();
    expect((await api.get("/")).headers.get("etag")).toBeTruthy();
  });
});
