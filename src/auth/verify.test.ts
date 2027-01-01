import server from "..";
import { signRS256, testIssuer } from "./tests/issuer";

// A token minted elsewhere: no routes, no client secret, just a signature,
// an issuer and an audience. See docs/5. Authentication.md.
describe("checking a token minted elsewhere", () => {
  const ISSUER = "https://issuer.test";
  const AUDIENCE = "my-api";
  let issuer: Awaited<ReturnType<typeof testIssuer>>;

  beforeAll(async () => {
    issuer = await testIssuer(ISSUER);
  });
  afterAll(() => issuer.restore());

  const app = () =>
    server({ auth: { issuer: ISSUER, audience: AUDIENCE } }).get(
      "/me",
      (ctx) => ctx.user ?? "anonymous",
    );

  const withToken = (token: string) =>
    app()
      .test()
      .get("/me", { headers: { authorization: `Bearer ${token}` } });

  // Dashboards print an issuer both ways, and `iss` itself carries the slash
  // for some (Auth0), so neither side can be trusted to be bare.
  it("matches an issuer configured with a trailing slash", async () => {
    const app = server({
      auth: { issuer: `${ISSUER}/`, audience: AUDIENCE },
    }).get("/me", (ctx) => ctx.user ?? "anonymous");
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: AUDIENCE,
      sub: "u1",
    });
    const res = await app
      .test()
      .get("/me", { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
  });

  it("matches a token whose `iss` carries the trailing slash", async () => {
    const token = await signRS256(issuer.key, {
      iss: `${ISSUER}/`,
      aud: AUDIENCE,
      sub: "u1",
    });
    const res = await withToken(token);
    expect(res.status).toBe(200);
  });

  it("still rejects a different issuer", async () => {
    const token = await signRS256(issuer.key, {
      iss: "https://elsewhere.test",
      aud: AUDIENCE,
      sub: "u1",
    });
    const res = await withToken(token);
    expect(res.status).toBe(401);
  });

  it("finds the keys through the discovery document", async () => {
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: AUDIENCE,
      sub: "u1",
      email: "ada@x.com",
    });
    const res = await withToken(token);
    expect(res.status).toBe(200);
    expect((await res.json()).email).toBe("ada@x.com");
  });

  it("no token is anonymous, not an error", async () => {
    expect(await (await app().test().get("/me")).text()).toBe("anonymous");
  });

  it("rejects a token signed by someone else", async () => {
    const other = await testIssuer("https://evil.test", false);
    const token = await signRS256(other.key, {
      iss: ISSUER,
      aud: AUDIENCE,
      sub: "u1",
    });
    expect((await withToken(token)).status).toBe(401);
  });

  it("rejects a token minted for another app, same issuer", async () => {
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: "other-app",
      sub: "u1",
    });
    expect((await withToken(token)).status).toBe(401);
  });

  it("rejects a token from another issuer", async () => {
    const token = await signRS256(issuer.key, {
      iss: "https://evil.test",
      aud: AUDIENCE,
      sub: "u1",
    });
    expect((await withToken(token)).status).toBe(401);
  });

  it("rejects an expired token", async () => {
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: AUDIENCE,
      sub: "u1",
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    expect((await withToken(token)).status).toBe(401);
  });

  it("rejects an algorithm that is not the one of the key", async () => {
    const claims = { iss: ISSUER, aud: AUDIENCE, sub: "u1" };
    for (const alg of ["ES256", "RS512", "HS256", "none", "constructor"]) {
      const token = await signRS256(issuer.key, claims, alg);
      expect((await withToken(token)).status).toBe(401);
    }
  });

  // Like Microsoft's, which also publish keys that are not for signing
  it("accepts a key that does not say its algorithm", async () => {
    const url = "https://no-alg.test";
    const { key } = await testIssuer(url, true, [
      { use: "enc", kid: "other" },
      { use: "sig" },
    ]);
    const api = server({ auth: { issuer: url, audience: AUDIENCE } })
      .get("/me", (ctx) => ctx.user ?? "anonymous")
      .test();
    const send = async (alg: string) => {
      const claims = { iss: url, aud: AUDIENCE, sub: "u1" };
      const authorization = `Bearer ${await signRS256(key, claims, alg)}`;
      return (await api.get("/me", { headers: { authorization } })).status;
    };
    expect(await send("RS256")).toBe(200);
    expect(await send("RS512")).toBe(401);
    expect(await send("ES256")).toBe(401);
  });

  it("rejects garbage without crashing", async () => {
    expect((await withToken("not.a.jwt")).status).toBe(401);
  });

  it("maps the claims to your own row through getUser", async () => {
    const rows = new Map([["u1", { id: "u1", role: "admin" }]]);
    const mapped = server({
      auth: {
        issuer: ISSUER,
        audience: AUDIENCE,
        getUser: (id: string) => rows.get(id),
      },
    }).get("/me", (ctx) => ctx.user ?? "anonymous");

    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: AUDIENCE,
      sub: "u1",
    });
    const res = await mapped
      .test()
      .get("/me", { headers: { authorization: `Bearer ${token}` } });
    expect((await res.json()).role).toBe("admin");
  });

  it("requires an audience, since one issuer serves many apps", () => {
    expect(() => server({ auth: { issuer: ISSUER } as any })).toThrow(
      /audience/,
    );
  });
});

// The same verification, with the token read from a cookie instead of the
// Authorization header: what a same-origin Clerk app sends.
describe("a vendor token in a cookie", () => {
  const ISSUER = "https://cookie-issuer.test";
  let issuer: Awaited<ReturnType<typeof testIssuer>>;

  beforeAll(async () => {
    issuer = await testIssuer(ISSUER);
  });
  afterAll(() => issuer.restore());

  const app = () =>
    server({
      auth: { issuer: ISSUER, audience: "my-api", cookie: "__session" },
    }).get("/me", (ctx) => ctx.user ?? "anonymous");

  it("reads the named cookie", async () => {
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: "my-api",
      sub: "u1",
      email: "ada@x.com",
    });
    const res = await app()
      .test()
      .get("/me", { headers: { cookie: `__session=${token}` } });
    expect((await res.json()).email).toBe("ada@x.com");
  });

  it("ignores the Authorization header when a cookie is named", async () => {
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: "my-api",
      sub: "u1",
    });
    const res = await app()
      .test()
      .get("/me", { headers: { authorization: `Bearer ${token}` } });
    expect(await res.text()).toBe("anonymous");
  });

  it("treats a tampered or stale cookie as signed out", async () => {
    // Cookies arrive ambiently (stale logins, other apps on localhost), so a
    // bad one is anonymous rather than a site-wide 401; the SDK re-issues it
    const res = await app()
      .test()
      .get("/me", { headers: { cookie: "__session=not.a.jwt" } });
    expect(await res.text()).toBe("anonymous");
  });
});

// Not every issuer puts the audience in `aud`: Clerk uses `azp` and Cognito
// access tokens use `client_id`, which is why it is configurable per vendor.
describe("the audience claim", () => {
  const ISSUER = "https://claim-issuer.test";
  let issuer: Awaited<ReturnType<typeof testIssuer>>;

  beforeAll(async () => {
    issuer = await testIssuer(ISSUER);
  });
  afterAll(() => issuer.restore());

  const app = (audienceClaim?: string | string[]) =>
    server({
      auth: { issuer: ISSUER, audience: "my-app", audienceClaim },
    }).get("/me", (ctx) => ctx.user ?? "anonymous");

  const call = (app: any, token: string) =>
    app.test().get("/me", { headers: { authorization: `Bearer ${token}` } });

  it("accepts a Clerk-shaped token, which has azp and no aud", async () => {
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      azp: "my-app",
      sub: "u1",
      sid: "sess_1",
    });
    // The default would reject it outright: there is no `aud` to check
    expect((await call(app(), token)).status).toBe(401);
    expect((await call(app("azp"), token)).status).toBe(200);
  });

  it("still rejects an azp meant for another app", async () => {
    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      azp: "another-app",
      sub: "u1",
    });
    expect((await call(app("azp"), token)).status).toBe(401);
  });

  it("takes either claim, for Cognito's two token types", async () => {
    const idToken = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: "my-app",
      sub: "u1",
      token_use: "id",
    });
    const accessToken = await signRS256(issuer.key, {
      iss: ISSUER,
      client_id: "my-app",
      sub: "u1",
      token_use: "access",
    });
    const both = app(["aud", "client_id"]);
    expect((await call(both, idToken)).status).toBe(200);
    expect((await call(both, accessToken)).status).toBe(200);
  });

  it("rejects a token carrying none of the configured claims", async () => {
    const token = await signRS256(issuer.key, { iss: ISSUER, sub: "u1" });
    expect((await call(app(["aud", "client_id"]), token)).status).toBe(401);
  });
});

describe("a vendor's stale cookie clears itself", () => {
  const ISSUER = "https://clearing-issuer.test";
  let issuer: Awaited<ReturnType<typeof testIssuer>>;

  beforeAll(async () => {
    issuer = await testIssuer(ISSUER);
  });
  afterAll(() => issuer.restore());

  it("stops a dead vendor cookie arriving forever", async () => {
    const app = server({
      auth: { issuer: ISSUER, audience: "my-api", cookie: "__session" },
    }).get("/me", (ctx) => ctx.user ?? "anonymous");

    const res = await app
      .test()
      .get("/me", { headers: { cookie: "__session=not.a.jwt" } });

    expect(await res.text()).toBe("anonymous");
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("__session=");
    expect(setCookie.toLowerCase()).toContain("max-age=0");
  });
});

describe("ctx.auth for a token minted elsewhere", () => {
  const ISSUER = "https://meta-issuer.test";
  let issuer: Awaited<ReturnType<typeof testIssuer>>;

  beforeAll(async () => {
    issuer = await testIssuer(ISSUER);
  });
  afterAll(() => issuer.restore());

  it("reads the claims, and names the issuer as the provider", async () => {
    const app = server({
      auth: { issuer: ISSUER, audience: "my-api" },
    }).get("/auth", (ctx) => ctx.auth ?? "none");

    const token = await signRS256(issuer.key, {
      iss: ISSUER,
      aud: "my-api",
      sub: "u1",
    });
    const body = await (
      await app
        .test()
        .get("/auth", { headers: { authorization: `Bearer ${token}` } })
    ).json();

    expect(body.provider).toBe(ISSUER);
    expect(body.strategy).toBe("jwt");
    expect(Date.now() - new Date(body.issuedAt).getTime()).toBeLessThan(5000);
  });
});

describe("an issuer whose keys cannot be downloaded", () => {
  const ISSUER = "https://down-issuer.test";
  const realFetch = globalThis.fetch;
  let keys: () => Response | Promise<Response>;
  let token: string;

  beforeAll(async () => {
    const issuer = await testIssuer(ISSUER, false);
    token = await signRS256(issuer.key, { iss: ISSUER, aud: "a", sub: "u1" });
    globalThis.fetch = (async (url: any) => {
      if (String(url) === `${ISSUER}/keys`) return keys();
      return Response.json({ jwks_uri: `${ISSUER}/keys` });
    }) as any;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  const failures: Record<string, () => Response | Promise<Response>> = {
    "a network error": () => Promise.reject(new Error("offline")),
    "a 503": () => Response.json({ error: "busy" }, { status: 503 }),
    "a page instead of keys": () => new Response("<h1>Maintenance</h1>"),
  };
  for (const [name, failure] of Object.entries(failures)) {
    it(`keeps the cookie after ${name}`, async () => {
      keys = failure;
      const res = await server({
        auth: { issuer: ISSUER, audience: "a", cookie: "__session" },
      })
        .get("/me", (ctx) => ctx.user ?? "anonymous")
        .test()
        .get("/me", { headers: { cookie: `__session=${token}` } });
      expect(res.status).toBe(502);
      expect(res.headers.get("set-cookie")).toBe(null);
    });
  }
});
