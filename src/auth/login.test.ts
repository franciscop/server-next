import { Memory } from "bucket";
import server, { cookies, login, send, status } from "..";
import type { Strategy } from "../types";

const users: Record<string, any> = {
  "1": { id: 1, name: "Ana", password: "hash" },
};
const base = { getUser: (id: string) => users[id] };
const toPublicUser = ({ id, name }: any) => ({ id, name });

const app = (strategy?: Strategy, extra: any = {}, options: any = {}) => {
  const signed = strategy === "cookie" || strategy === "jwt";
  const auth: any = { ...base, strategy, ...(signed && { toPublicUser }) };
  return server({ secrets: "s", auth: { ...auth, ...extra }, ...options })
    .post("/plain", () => login(1))
    .post("/data", () => login(1, { name: "Ana" }))
    .post("/go", () => login(1).redirect("/profile"))
    .post("/token", () => login(1, { token: "mine" }))
    .get("/link", () => login(1, { ok: true }))
    .get("/me", (ctx) => ctx.user || 401)
    .get("/auth", (ctx) => ({ ...ctx.auth }));
};

const cookieOf = (res: Response) =>
  res.headers.getSetCookie().find((one) => one.startsWith("session="))!;

// Errors reach the client as a plain 500, so they are read from `onError`
const failure = async (reply: () => any, options: any = {}) => {
  let message = "";
  const onError = (error: any) => {
    message = error.message;
    return new Response(null, { status: 500 });
  };
  const res = await server({ secrets: "s", auth: base, onError, ...options })
    .post("/", reply)
    .test()
    .post("/");
  expect(res.status).toBe(500);
  return message;
};

describe("login() with a cookie", () => {
  for (const strategy of ["session", "cookie"] as const) {
    const user = strategy === "session" ? users["1"] : { id: 1, name: "Ana" };

    it(`signs in with ${strategy}`, async () => {
      const api = app(strategy).test();
      const res = await api.post("/plain");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("");
      const cookie = cookieOf(res);
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Lax");
      expect(cookie).toContain("Expires=");

      const headers = { cookie: cookie.split(";")[0] };
      expect(await (await api.get("/me", { headers })).json()).toEqual(user);
      const auth = await (await api.get("/auth", { headers })).json();
      expect(auth.strategy).toBe(strategy);
      expect(auth.provider).toBeUndefined();
      expect(auth.id).toBe(strategy === "session" ? "1" : undefined);
    });

    it(`answers the data as it is with ${strategy}`, async () => {
      const api = app(strategy).test();
      const res = await api.post("/data");
      expect(res.headers.get("content-type")).toBe("application/json");
      expect(await res.json()).toEqual({ name: "Ana" });
      expect(cookieOf(res)).toBeTruthy();
      // There is no token of ours in the body to clash with
      expect(await (await api.post("/token")).json()).toEqual({
        token: "mine",
      });
    });

    it(`redirects with ${strategy}`, async () => {
      const res = await app(strategy).test().post("/go");
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/profile");
      expect(cookieOf(res)).toBeTruthy();
    });
  }

  it("uses the `domain` and `expires` of auth", async () => {
    const api = app("session", { domain: "example.com", expires: "1h" }).test();
    const cookie = cookieOf(await api.post("/plain"));
    expect(cookie).toContain("Domain=example.com");
    const expires = new Date(cookie.match(/Expires=([^;]+)/)![1]).getTime();
    expect(expires - Date.now()).toBeLessThan(3_601_000);
  });

  // The old one is cleared once it cannot verify, which has to leave the new one
  it("replaces a cookie that was no longer valid", async () => {
    const headers = { cookie: "session=broken" };
    const res = await app().test().post("/plain", undefined, { headers });
    const sent = res.headers
      .getSetCookie()
      .filter((one) => one.startsWith("session="));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Expires=");
  });
});

describe("login() with a token", () => {
  for (const strategy of ["token", "jwt"] as const) {
    const user = strategy === "token" ? users["1"] : { id: 1, name: "Ana" };

    it(`signs in with ${strategy}`, async () => {
      const api = app(strategy).test();
      const res = await api.post("/plain");
      expect(res.headers.getSetCookie()).toEqual([]);
      const { token, ...rest } = await res.json();
      expect(rest).toEqual({});
      const headers = { authorization: `Bearer ${token}` };
      expect(await (await api.get("/me", { headers })).json()).toEqual(user);
    });

    it(`answers the data next to the token with ${strategy}`, async () => {
      const res = await app(strategy).test().post("/data");
      expect(await res.json()).toEqual({
        token: expect.any(String),
        name: "Ana",
      });
    });

    it(`redirects with the token in the fragment with ${strategy}`, async () => {
      const api = app(strategy).test();
      const res = await api.post("/go");
      expect(res.status).toBe(302);
      const [path, token] = res.headers.get("location")!.split("#token=");
      expect(path).toBe("/profile");
      const headers = { authorization: `Bearer ${token}` };
      expect((await api.get("/me", { headers })).status).toBe(200);
    });
  }

  it("does not let the data replace the token", async () => {
    const auth = { ...base, strategy: "token" };
    const message = await failure(() => login(1, { token: "x" }), { auth });
    expect(message).toMatch(/`token` in the data/);
  });

  it("needs a status with a body", async () => {
    const auth = { ...base, strategy: "token" };
    const message = await failure(() => status(204).login(1), { auth });
    expect(message).toMatch(/204 has no body/);
  });
});

describe("a credential from another strategy", () => {
  const cookieFrom = async (strategy: Strategy) =>
    cookieOf(await app(strategy).test().post("/plain")).split(";")[0];
  const pairs = [
    ["session", "cookie"],
    ["cookie", "session"],
  ] as const;
  for (const [before, after] of pairs) {
    it(`signs out going from ${before} to ${after}`, async () => {
      const headers = { cookie: await cookieFrom(before) };
      const out: string[] = [];
      const onLogout = (id: string) => void out.push(id);
      const api = app(after, { onLogout }).test();
      const res = await api.get("/me", { headers });
      expect(res.status).toBe(401);
      expect(cookieOf(res)).toMatch(/^session=;.*Max-Age=0/);
      // It would be given an id of the wrong kind
      await api.post("/auth/logout", undefined, { headers });
      expect(out).toEqual([]);
      // Signing in again replaces it
      const again = await api.post("/plain", undefined, { headers });
      expect(cookieOf(again)).toContain("session=ey");
    });
  }

  it("signs out without a getUser to call", async () => {
    process.env.GITHUB_CLIENT_ID = "id";
    process.env.GITHUB_CLIENT_SECRET = "secret";
    const headers = { cookie: await cookieFrom("session") };
    const res = await server({ secrets: "s", auth: "cookie:github" })
      .get("/me", (ctx) => ctx.user || 401)
      .test()
      .get("/me", { headers });
    expect(res.status).toBe(401);
  });

  it("refuses a token", async () => {
    const { token } = await (await app("jwt").test().post("/plain")).json();
    const headers = { authorization: `Bearer ${token}` };
    const res = await app("token").test().get("/me", { headers });
    expect(res.status).toBe(401);
    expect(await res.text()).toContain("Invalid Authorization token");
  });

  it("keeps the ones that hold the same", async () => {
    const { token } = await (await app("token").test().post("/plain")).json();
    const headers = { cookie: `session=${token}` };
    expect((await app("session").test().get("/me", { headers })).status).toBe(
      200,
    );
  });
});

describe("login() from another site", () => {
  // Only a site allowed in `cors` gets past the `csrf` check
  const open = (strategy?: Strategy) => app(strategy, {}, { cors: true });
  const from = (site?: string) => {
    const headers: Record<string, string> = { origin: "https://b.com" };
    if (site) headers["sec-fetch-site"] = site;
    return { headers };
  };

  it("is refused with a cookie", async () => {
    for (const strategy of ["session", "cookie"] as const) {
      const api = open(strategy).test();
      for (const path of ["/plain", "/data", "/go"]) {
        const res = await api.post(path, undefined, from("cross-site"));
        expect(res.status).toBe(403);
        expect(cookieOf(res)).toBeUndefined();
      }
    }
  });

  it("is fine from the same site, or without the header", async () => {
    for (const site of ["same-origin", "same-site", "none", undefined]) {
      const res = await open().test().post("/plain", undefined, from(site));
      expect(cookieOf(res)).toBeTruthy();
    }
  });

  it("is fine from a link in an email", async () => {
    const res = await app().test().get("/link", from("cross-site"));
    expect(cookieOf(res)).toBeTruthy();
  });

  it("is fine with a token, which no form can store", async () => {
    const api = open("token").test();
    const res = await api.post("/plain", undefined, from("cross-site"));
    expect(res.status).toBe(200);
  });
});

describe("login() as a reply", () => {
  it("keeps the status, the headers and other cookies", async () => {
    const res = await server({ secrets: "s", auth: base })
      .post("/", () =>
        status(201)
          .headers("x-a", "b")
          .cookies("theme", "dark")
          .login(1, { name: "Ana" }),
      )
      .test()
      .post("/");
    expect(res.status).toBe(201);
    expect(res.headers.get("x-a")).toBe("b");
    expect(res.headers.getSetCookie().map((one) => one.split("=")[0])).toEqual([
      "theme",
      "session",
    ]);
  });

  it("works through every way of returning it", async () => {
    const replies = [
      () => login(1),
      async () => login(1),
      () => login(1).send(),
      () => send(login(1)),
      () => cookies("theme", "dark").send(login(1)),
      () => () => login(1),
    ];
    for (const reply of replies) {
      const api = server({ secrets: "s", auth: base }).post("/", reply as any);
      expect(cookieOf(await api.test().post("/"))).toBeTruthy();
    }
  });

  it("is never cached, not even from a link", async () => {
    const res = await server({ secrets: "s", auth: base, cache: "1h" })
      .get("/link", () => login(1, { ok: true }))
      .test()
      .get("/link");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("does not allow another body", async () => {
    for (const reply of [
      () => login(1).json({ a: 1 }),
      () => login(1).send("hello"),
      () => login(1).file("package.json"),
      () => login(1).sse(() => {}),
    ]) {
      expect(await failure(reply)).toMatch(/cannot follow `login\(\)`/);
    }
    expect(
      await failure(() => login(1, { name: "Ana" }).redirect("/")),
    ).toMatch(/redirect cannot send the data/);
  });

  it("needs an id, and an object as the data", () => {
    for (const id of [undefined, null, "", NaN, { id: 1 }, true] as any[]) {
      expect(() => login(id)).toThrow(/needs the id of a user/);
    }
    for (const data of [null, "Ana", ["Ana"], new Date()] as any[]) {
      expect(() => login(1, data)).toThrow(/must be a plain object/);
    }
    expect(() => login(0)).not.toThrow();
    expect(() => login("abc", {})).not.toThrow();
  });

  it("needs a getUser", async () => {
    const others = [
      undefined,
      () => undefined,
      { issuer: "https://a.com", audience: "a" },
    ];
    for (const auth of others) {
      expect(await failure(() => login(1), { auth })).toMatch(
        /`login\(\)` needs `auth: { getUser }`/,
      );
    }
  });

  it("refuses to sign an unknown user into the credential", async () => {
    const auth = { ...base, strategy: "jwt", toPublicUser };
    expect(await failure(() => login(5), { auth })).toMatch(
      /getUser returned nothing for the id "5"/,
    );
  });
});

describe("auth without providers", () => {
  it("signs out, with the id", async () => {
    const out: string[] = [];
    const onLogout = (id: string) => void out.push(id);
    const api = app("session", { onLogout }).test();
    const cookie = cookieOf(await api.post("/plain")).split(";")[0];
    const res = await api.post("/auth/logout", undefined, {
      headers: { cookie },
    });
    expect(out).toEqual(["1"]);
    expect(cookieOf(res)).toMatch(/^session=;/);
  });

  it("redirects a form after signing out, and nothing else", async () => {
    const api = app("session", { redirect: { logout: "/bye" } }).test();
    const out = (accept?: string) =>
      api.post("/auth/logout", undefined, {
        headers: accept ? { accept } : {},
      });

    const form = await out("text/html,application/xhtml+xml,*/*;q=0.8");
    expect(form.status).toBe(302);
    expect(form.headers.get("location")).toBe("/bye");
    expect(cookieOf(form)).toMatch(/^session=;/);

    for (const accept of ["*/*", "application/json", undefined]) {
      const res = await out(accept);
      expect(res.status).toBe(204);
      expect(res.headers.get("location")).toBe(null);
      expect(cookieOf(res)).toMatch(/^session=;/);
    }
  });

  it("guards uploads with the user", async () => {
    const uploads = {
      bucket: Memory(),
      validate: (ctx: any) => Boolean(ctx.user),
    };
    const api = server({ secrets: "s", auth: base, uploads })
      .post("/login", () => login(1))
      .post("/files", (ctx: any) => ctx.body.file.name)
      .test();
    const form = () => {
      const body = new FormData();
      body.append("file", new File(["hi"], "a.txt", { type: "text/plain" }));
      return body;
    };
    expect((await api.post("/files", form())).status).toBe(403);
    const cookie = cookieOf(await api.post("/login")).split(";")[0];
    const res = await api.post("/files", form(), { headers: { cookie } });
    expect(await res.text()).toBe("a.txt");
  });

  it("checks the options at startup", () => {
    const start = (auth: any) => () => server({ secrets: "s", auth });
    expect(start(base)).not.toThrow();
    expect(start({ ...base, strategy: "jwt" })).toThrow(/toPublicUser/);
    expect(start({ ...base, onLogin: () => 1 })).toThrow(
      /`onLogin` only runs for `providers`/,
    );
    expect(start({ strategy: "session" })).toThrow(/Invalid `auth`/);
    process.env.GITHUB_CLIENT_ID = "id";
    process.env.GITHUB_CLIENT_SECRET = "secret";
    expect(start({ ...base, providers: "github" })).toThrow(
      /need an `onLogin`/,
    );
  });

  it("types ctx.user from getUser", () => {
    server({
      secrets: "s",
      auth: { getUser: async (_id: string) => ({ id: 1, role: "admin" }) },
    }).get("/", (ctx) => {
      const role: string | undefined = ctx.user?.role;
      // @ts-expect-error not a field of the user
      void ctx.user?.nope;
      return role || "none";
    });
  });
});
