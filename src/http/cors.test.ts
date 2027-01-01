import server, { status } from "..";

const origin = "http://localhost:3000/";

describe("cors", () => {
  it("can simply enable the cors", async () => {
    const cors = "*";
    const { headers } = await server({ cors })
      .get("/", () => status(200))
      .test()
      .get("/", { headers: { origin } });

    expect(headers.get("access-control-allow-origin")).toBe("*");
    expect(headers.get("access-control-allow-headers")).toBe("*");
    expect(headers.get("access-control-allow-methods")).toBe(
      "GET,POST,PUT,DELETE,PATCH,HEAD,OPTIONS",
    );
  });

  it("can disable the cors", async () => {
    const cors = false;
    const { headers } = await server({ cors })
      .get("/", () => status(200))
      .test()
      .get("/", { headers: { origin } });
    expect(headers.get("access-control-allow-origin")).toBe(null);
  });

  it("gets the wildcard without the origin", async () => {
    const cors = "*";
    const { headers } = await server({ cors })
      .get("/", () => status(200))
      .test()
      .get("/");
    expect(headers.get("access-control-allow-origin")).toBe("*");
  });

  it("gets the origin with true", async () => {
    const cors = true;
    const { headers } = await server({ cors })
      .get("/", () => status(200))
      .test()
      .get("/", { headers: { origin } });
    expect(headers.get("access-control-allow-origin")).toBe(origin);
  });

  it("gets the correct origin with multiple as string", async () => {
    const cors = "https://a.com/,https://b.com/";
    const { headers } = await server({ cors })
      .get("/", () => status(200))
      .test()
      .get("/", { headers: { origin: "https://b.com/" } });
    expect(headers.get("access-control-allow-origin")).toBe("https://b.com/");
  });

  it("gets the correct origin with multiple as array", async () => {
    const cors = ["https://a.com/", "https://b.com/"];
    const { headers } = await server({ cors })
      .get("/", () => status(200))
      .test()
      .get("/", { headers: { origin: "https://b.com/" } });
    expect(headers.get("access-control-allow-origin")).toBe("https://b.com/");
  });

  it("omits CORS headers for a disallowed origin", async () => {
    const { headers } = await server({ cors: "https://allowed.com" })
      .get("/", () => status(200))
      .test()
      .get("/", { headers: { origin: "https://evil.com" } });
    expect(headers.get("access-control-allow-origin")).toBe(null);
  });

  it("has no exception for localhost: it must be listed like any origin", async () => {
    const local = "http://localhost:5173";
    const res = await server({ cors: "https://allowed.com" })
      .get("/", () => 200)
      .test()
      .get("/", { headers: { origin: local } });
    expect(res.headers.get("access-control-allow-origin")).toBe(null);

    const listed = await server({ cors: ["https://allowed.com", local] })
      .get("/", () => 200)
      .test()
      .get("/", { headers: { origin: local } });
    expect(listed.headers.get("access-control-allow-origin")).toBe(local);
  });

  it("reflects an allowed origin and sets credentials", async () => {
    const allowed = "https://app.example.com";
    const { headers } = await server({
      cors: { origin: allowed, credentials: true },
    })
      .get("/", () => status(200))
      .test()
      .get("/", { headers: { origin: allowed } });
    expect(headers.get("access-control-allow-origin")).toBe(allowed);
    expect(headers.get("access-control-allow-credentials")).toBe("true");
  });

  it("refuses credentials for any origin at boot", () => {
    expect(() => server({ cors: { credentials: true } })).toThrow(
      "needs the exact origins",
    );
    expect(() => server({ cors: { origin: "*", credentials: true } })).toThrow(
      "needs the exact origins",
    );
    expect(() =>
      server({ cors: { origin: ["https://a.com", "*"], credentials: true } }),
    ).toThrow("needs the exact origins");
    // Not in the types, but common in plain JS coming from Express
    const cors = { origin: true, credentials: true } as any;
    expect(() => server({ cors })).toThrow("needs the exact origins");
  });

  it("auto-handles the preflight OPTIONS request", async () => {
    const res = await server({ cors: "*" })
      .post("/users", () => status(201))
      .test()
      .options("/users", {
        headers: { origin, "access-control-request-method": "POST" },
      });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
    expect(res.headers.get("access-control-max-age")).toBe("86400");
  });

  it("adds CORS headers to error (404) responses", async () => {
    const res = await server({ cors: "*" })
      .get("/", () => status(200))
      .test()
      .get("/missing", { headers: { origin } });
    expect(res.status).toBe(404);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("lets a user-defined OPTIONS route win over the preflight", async () => {
    const res = await server({ cors: "*" })
      .options("/custom", () => "custom")
      .test()
      .options("/custom", {
        headers: { origin, "access-control-request-method": "POST" },
      });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("custom");
    // CORS headers are still applied on top of the user's own response
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  const preflight = (cors: any) =>
    server({ cors })
      .put("/", () => 200)
      .test()
      .options("/", {
        headers: {
          origin: "https://a.com",
          "access-control-request-method": "PUT",
          "access-control-request-headers": "authorization,content-type",
        },
      });

  it("allows the headers that the browser asks for", async () => {
    const credentials = { origin: "https://a.com", credentials: true };
    for (const cors of [true, "*", "https://a.com", credentials]) {
      const { headers } = await preflight(cors);
      expect(headers.get("access-control-allow-headers")).toBe(
        "authorization,content-type",
      );
      expect(headers.get("vary")).toContain("Access-Control-Request-Headers");
    }
  });

  it("keeps the headers that the app lists", async () => {
    const { headers } = await preflight({ headers: ["x-a", "x-b"] });
    expect(headers.get("access-control-allow-headers")).toBe("x-a,x-b");
  });
});

describe("the Vary header", () => {
  const vary = async (cors: any, headers = {}) => {
    const api = server({ cors })
      .get("/", () => "hi")
      .test();
    return (await api.get("/", { headers })).headers.get("vary");
  };

  it("is there for every visitor when the answer depends on the origin", async () => {
    for (const cors of [true, "https://a.com", ["https://a.com"]]) {
      expect(await vary(cors)).toBe("Origin");
      expect(await vary(cors, { origin: "https://a.com" })).toBe("Origin");
      expect(await vary(cors, { origin: "https://b.com" })).toBe("Origin");
    }
  });

  it("is not needed when any origin gets the same", async () => {
    expect(await vary("*")).toBe(null);
    expect(await vary("*", { origin: "https://a.com" })).toBe(null);
  });
});
