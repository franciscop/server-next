import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import server from "..";

// Apple is the one that sends people back with a form instead of a link
describe("a provider that answers with a form", () => {
  const realFetch = globalThis.fetch;
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const apple = {
    clientId: "com.example.web",
    clientSecret: "unused",
    teamId: "TEAM",
    keyId: "KEY",
    pkcs8PrivateKey: new Uint8Array(
      privateKey.export({ type: "pkcs8", format: "der" }),
    ),
  };
  const app = () =>
    server({
      secrets: "s",
      auth: { strategy: "cookie", providers: { apple } },
    })
      .get("/me", (ctx) => ctx.user || 401)
      .test();
  const encode = (data: any) =>
    Buffer.from(JSON.stringify(data)).toString("base64url");

  let sent: URLSearchParams | undefined;
  beforeEach(() => {
    sent = undefined;
    globalThis.fetch = (async (input: any, init: any) => {
      const request = new Request(input, init);
      sent = new URLSearchParams(await request.text());
      const claims = { sub: "001", email: "ana@example.com" };
      const id_token = `${encode({ alg: "none" })}.${encode(claims)}.x`;
      return Response.json({ access_token: "a", id_token });
    }) as any;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  // What the browser sends: another site, and no `SameSite=Lax` cookies
  const back = (api: any, fields: Record<string, string>) =>
    api.post("/auth/callback/apple", new URLSearchParams(fields), {
      headers: {
        cookie: "none=1",
        origin: "https://appleid.apple.com",
        "sec-fetch-site": "cross-site",
      },
    });

  it("signs in", async () => {
    const api = app();
    const login = await api.get("/auth/login/apple");
    const url = new URL(login.headers.get("location")!);
    expect(url.searchParams.get("response_mode")).toBe("form_post");

    const state = url.searchParams.get("state")!;
    const res = await back(api, { state, code: "a b&c", user: '{"name":1}' });
    expect(res.status).toBe(303);
    // Nothing is done with it until the browser comes back with its cookie
    expect(sent).toBeUndefined();

    const done = await api.get(res.headers.get("location")!);
    expect(done.headers.get("location")).toBe("/");
    expect(sent!.get("code")).toBe("a b&c");
    const me = await (await api.get("/me")).json();
    expect(me).toMatchObject({ id: "001", email: "ana@example.com" });
  });

  it("carries the error when they cancel", async () => {
    const res = await back(app(), { state: "x", error: "access_denied" });
    const done = await app().get(res.headers.get("location")!);
    expect(done.headers.get("location")).toBe("/?error=ACCESS_DENIED");
  });

  it("still needs the state of this browser", async () => {
    const res = await back(app(), { state: "x", code: "y" });
    const done = await app().get(res.headers.get("location")!);
    expect(done.status).toBe(403);
  });

  it("does not open the other routes to other sites", async () => {
    const res = await app().post("/auth/logout", undefined, {
      headers: { origin: "https://appleid.apple.com" },
    });
    expect(res.status).toBe(403);
  });
});
