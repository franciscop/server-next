import bucket, { BucketError } from "bucket";
import server from "..";
import ServerError from "./index";

const html = { accept: "text/html,application/xhtml+xml" };

const quiet = async <T>(fn: () => Promise<T>): Promise<[T, string]> => {
  const lines: string[] = [];
  const real = console.error;
  console.error = (...args: any[]) => lines.push(args.join(" "));
  const out = await fn();
  console.error = real;
  return [out, lines.join("\n")];
};

// A 4xx says what the client got wrong, so it is theirs to read. A 5xx says
// what went wrong here, so only the status crosses the wire.
describe("what reaches the client", () => {
  it("sends a 4xx message, which describes their request", async () => {
    const api = server({ security: { maxBodySize: "10b" } })
      .post("/", (ctx) => ctx.body)
      .test();
    const res = await api.post("/", "x".repeat(50), {
      headers: { "content-type": "text/plain" },
    });
    expect(res.status).toBe(413);
    expect(await res.text()).toBe("Request body exceeds the 10b limit");
  });

  it("never sends a 4xx hint, which is for whoever configured the app", async () => {
    const api = server({ security: { maxBodySize: "10b" } })
      .post("/", (ctx) => ctx.body)
      .test();
    const body = await (
      await api.post("/", "x".repeat(50), {
        headers: { "content-type": "text/plain" },
      })
    ).text();
    expect(body).not.toContain("maxBodySize");
  });

  it("replaces a 5xx message with a plain status", async () => {
    const [res] = await quiet(() =>
      server()
        .get("/", () => {
          throw new Error("connection to 10.0.0.5 refused");
        })
        .test()
        .get("/"),
    );
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Server Error");
  });

  it("logs the 5xx it hid, with its hint and its docs link", async () => {
    const [, logged] = await quiet(() =>
      server()
        .post("/", (ctx) => ctx.body)
        .test()
        .post("/", "x", { headers: { "content-type": "multipart/form-data" } }),
    );
    // that one is a 400, so nothing is logged; a real 5xx is
    const [, five] = await quiet(() =>
      server()
        .get("/", () => {
          throw ServerError.UPLOAD_NOT_CONFIGURED({ name: "a.png" });
        })
        .test()
        .get("/"),
    );
    expect(five).toContain("UPLOAD_NOT_CONFIGURED");
    expect(five).toContain("uploads: './uploads'");
    expect(five).toContain("documentation/errors#upload_not_configured");
    expect(logged).toBe("");
  });
});

// In development the person reading the response is the one who can fix it
describe("the development error page", () => {
  it("renders the message, the hint and a link to the docs", async () => {
    const api = server({ security: { maxBodySize: "10b" } })
      .post("/", (ctx) => ctx.body)
      .test();
    const res = await api.post("/", "x".repeat(50), {
      headers: { ...html, "content-type": "text/plain" },
    });
    const page = await res.text();

    expect(res.status).toBe(413);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(page).toContain("Request body exceeds the 10b limit");
    expect(page).toContain("maxBodySize");
    expect(page).toContain("documentation/errors#body_too_large");
  });

  it("stays out of the way of anything that is not a browser", async () => {
    const api = server({ security: { maxBodySize: "10b" } })
      .post("/", (ctx) => ctx.body)
      .test();
    const res = await api.post("/", "x".repeat(50), {
      headers: { accept: "application/json", "content-type": "text/plain" },
    });
    expect(await res.text()).toBe("Request body exceeds the 10b limit");
  });

  it("escapes what it renders", async () => {
    const [res] = await quiet(() =>
      server()
        .get("/", () => {
          throw new Error("<script>alert(1)</script>");
        })
        .test()
        .get("/", { headers: html }),
    );
    const page = await res.text();
    expect(page).not.toContain("<script>alert(1)</script>");
    expect(page).toContain("&lt;script&gt;");
  });
});

describe("the catalogue", () => {
  it("gives every code a hint", () => {
    const codes = Object.keys(ServerError).filter((k) => /^[A-Z_]+$/.test(k));
    expect(codes.length).toBeGreaterThan(10);
    for (const code of codes) {
      expect(ServerError[code]().hint, `${code} has no hint`).toBeTruthy();
    }
  });

  it("carries the hint on the error itself", () => {
    expect(ServerError.UPLOAD_TOO_LARGE({ limit: "1mb" }).hint).toContain(
      "maxFileSize",
    );
  });
});

// The reference is only useful if it stays complete
describe("the docs page", () => {
  it("documents every registered code", async () => {
    const doc = await Bun.file("docs/8. Errors.md").text();
    const documented = [...doc.matchAll(/^### ([A-Z_]+)$/gm)].map((m) => m[1]);
    const codes = Object.keys(ServerError).filter((k) => /^[A-Z_]+$/.test(k));
    for (const code of codes) {
      expect(documented, `${code} is missing from docs/8. Errors.md`).toContain(
        code,
      );
    }
  });
});

// The one an app hits most, and the only one with an answer in app code
describe("NOT_FOUND", () => {
  it("is a catalogue code, so it carries a hint like the rest", async () => {
    const res = await server({ log: false })
      .get("/", () => "hi")
      .test()
      .get("/nope", { headers: html });
    const page = await res.text();
    expect(res.status).toBe(404);
    expect(page).toContain("MissingPage");
    expect(page).toContain("documentation/errors#not_found");
  });

  it("still answers a non-browser with the plain status", async () => {
    const res = await server({ log: false })
      .get("/", () => "hi")
      .test()
      .get("/nope");
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not Found");
  });
});

// The page prints a message, a stack, a path and a code, none of which it
// controls. Anything that escapes into markup would run on the developer's
// own origin, so this is checked rather than assumed.
describe("the development page is inert", () => {
  const page = async (fn: any, path = "/") => {
    const [res] = await (async () => {
      const lines: string[] = [];
      const real = console.error;
      console.error = (...a: any[]) => lines.push(a.join(" "));
      const r = await server({ log: false })
        .get(fn)
        .test()
        .get(path, { headers: html });
      console.error = real;
      return [r];
    })();
    return { res, body: await res.text() };
  };

  it("escapes a message that is markup", async () => {
    const { body } = await page(() => {
      throw new Error("<img src=x onerror=alert(1)>");
    });
    expect(body).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(body).not.toContain("<img src=x");
  });

  it("does not let a code break out of the docs link", async () => {
    const { body } = await page(() => {
      throw new ServerError('X" onmouseover="alert(1)', 400, "hi");
    });
    expect(body).not.toContain('onmouseover="alert(1)"');
    // Not a real code, so it is not linked at all
    expect(body).not.toContain("documentation/errors#x");
  });

  it("cannot be reached through the path, which stays encoded", async () => {
    const { body } = await page(() => {
      throw new Error("nope");
    }, "/%3Cscript%3Ealert(1)%3C%2Fscript%3E");
    expect(body).not.toContain("<script>");
    expect(body).toContain("%3Cscript%3E");
  });

  it("answers 500 for a status that is not a number, rather than crashing", async () => {
    const { res } = await page(() => {
      const error: any = new Error("hi");
      error.status = '400"><script>alert(1)</script>';
      throw error;
    });
    expect(res.status).toBe(500);
  });

  it("forbids scripts and fetches with a policy of its own", async () => {
    const { res } = await page(() => {
      throw new Error("nope");
    });
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("base-uri 'none'");
  });
});

// Everything past the error handler (CORS, security headers, onResponse) is
// skipped if an error escapes it, so nothing here is allowed to escape.
describe("a failing hook", () => {
  const boom = () => {
    throw new Error("boom");
  };
  const ask = (options: any, handler: any = boom) =>
    server({ cors: "*", ...options })
      .get("/", handler)
      .test()
      .get("/", { headers: { origin: "https://a.com" } });

  it("answers with the built-in handler when onError throws", async () => {
    const res = await ask({
      onError: () => {
        throw new Error("the hook itself broke");
      },
    });
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Server Error");
    // Still finalized: the response keeps the headers it would have had
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("does the same when onError returns something else", async () => {
    const res = await ask({ onError: () => ({ oops: true }) as any });
    expect(res.status).toBe(500);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("catches a throwing onResponse too", async () => {
    const res = await ask(
      {
        onResponse: () => {
          throw new Error("after the fact");
        },
      },
      () => "ok",
    );
    expect(res.status).toBe(500);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });
});

describe("the status an error claims", () => {
  const thrown = (status: any) =>
    server()
      .get("/", () => {
        const error: any = new Error("boom");
        error.status = status;
        throw error;
      })
      .test()
      .get("/");

  it("is used when it is a real error status", async () => {
    expect((await thrown(418)).status).toBe(418);
  });

  it("falls back to 500 when a Response could not carry it", async () => {
    expect((await thrown(999)).status).toBe(500);
    expect((await thrown(99)).status).toBe(500);
    expect((await thrown(200.5)).status).toBe(500);
  });

  // An error answering with a success would tell the client it worked
  it("falls back to 500 for a 2xx or 3xx", async () => {
    expect((await thrown(200)).status).toBe(500);
    expect((await thrown(302)).status).toBe(500);
  });

  it("ignores a thrown Response, which is meant to be returned", async () => {
    const res = await server()
      .get("/", () => {
        throw new Response("teapot", { status: 418 });
      })
      .test()
      .get("/");
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Server Error");
  });
});

// Values often come from the client (a URL segment, a filename), and
// String.replace treats `$&` and `` $` `` in a replacement as patterns
describe("message placeholders", () => {
  it("insert a value literally, dollar signs and all", () => {
    const error = ServerError.INVALID_PARAM({
      name: "id",
      type: "number",
      value: "$&$`",
    });
    expect(error.message).toBe(
      'Invalid parameter "id": expected number, got "$&$`"',
    );
  });
});

describe("errors that are easy to act on", () => {
  it("answers malformed JSON with a 400", async () => {
    const api = server()
      .post("/", (ctx) => ctx.body)
      .test();
    const headers = { "content-type": "application/json" };
    const [res, log] = await quiet(() => api.post("/", "{bad", { headers }));
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("The request body is not valid JSON");
    expect(log).toBe("");
  });

  it("logs the request and the stack of a 5xx, without the query", async () => {
    const api = server()
      .post("/orders", function createOrder() {
        throw new Error("db down");
      })
      .test();
    const [, log] = await quiet(() => api.post("/orders?token=abc"));
    expect(log).toMatch(/^\[server:error\] db down \(POST \/orders\)\n\s+at /);
    expect(log).toContain("createOrder");
    expect(log).toContain("errors.test.ts");
    expect(log.match(/db down/g)).toHaveLength(1);
    expect(log).not.toContain("abc");
  });

  it("keeps what the storage answered in the log", async () => {
    const api = server()
      .get("/", () => {
        const message = "S3 GET error: 403: InvalidAccessKeyId";
        throw new BucketError(message, { provider: "S3", status: 403 });
      })
      .test();
    const [res, log] = await quiet(() => api.get("/"));
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Server Error");
    expect(log).toContain("InvalidAccessKeyId");
  });

  it("answers a 404 for a name that no stored file can have", async () => {
    const photos = bucket.Memory();
    const api = server()
      .get("/photo/:key", (ctx) => photos.file(ctx.url.params.key))
      .test();
    for (const key of ["a%2F", "a%5Cb"]) {
      const [res, log] = await quiet(() => api.get(`/photo/${key}`));
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("Not Found");
      expect(log).toContain("INVALID_PATH");
    }
  });

  it("lets a ServerError leave out its message", () => {
    const error = new ServerError("SUSPENDED", 403);
    expect(error).toMatchObject({ code: "SUSPENDED", status: 403 });
    expect(error.message).toBe("SUSPENDED");
    expect(new ServerError("NOT_FOUND", 404).message).toBe("Not Found");
  });
});
