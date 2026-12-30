import server from "..";
import { signJwt, verifyJwt } from "./jwt";

const b64url = (o: unknown) =>
  btoa(JSON.stringify(o))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

describe("jwt (HS256)", () => {
  const secret = "test-secret";

  it("signs and verifies a roundtrip", async () => {
    const token = await signJwt({ sub: "123", role: "admin" }, secret);
    expect(token.split(".")).toHaveLength(3);
    const payload = await verifyJwt(token, secret);
    expect(payload).toMatchObject({ sub: "123", role: "admin" });
    expect(payload?.iat).toEqual(expect.any(Number));
  });

  it("rejects the wrong secret", async () => {
    const token = await signJwt({ sub: "123" }, secret);
    expect(await verifyJwt(token, "other-secret")).toBe(null);
  });

  it("rejects a tampered payload (signature no longer matches)", async () => {
    const token = await signJwt({ sub: "123" }, secret);
    const [head, , sig] = token.split(".");
    const forged = `${head}.${b64url({ sub: "evil" })}.${sig}`;
    expect(await verifyJwt(forged, secret)).toBe(null);
  });

  it("rejects an expired token", async () => {
    const token = await signJwt({ sub: "123" }, secret, -10); // exp 10s ago
    expect(await verifyJwt(token, secret)).toBe(null);
  });

  it("honors an unexpired exp", async () => {
    const token = await signJwt({ sub: "123" }, secret, 3600);
    expect(await verifyJwt(token, secret)).toMatchObject({ sub: "123" });
  });

  it("rejects malformed tokens", async () => {
    expect(await verifyJwt("only-one-part", secret)).toBe(null);
    expect(await verifyJwt("not.a.jwt", secret)).toBe(null);
  });

  it("rejects alg confusion (alg: none)", async () => {
    const forged = `${b64url({ alg: "none", typ: "JWT" })}.${b64url({ sub: "evil" })}.`;
    expect(await verifyJwt(forged, secret)).toBe(null);
  });
});

describe("rotating secrets", () => {
  const current = "new-key";
  const previous = "old-key";

  it("verifies against any of the keys", async () => {
    const token = await signJwt({ sub: "123" }, current);
    expect(await verifyJwt(token, [current, previous])).toMatchObject({
      sub: "123",
    });
    expect(await verifyJwt(token, previous)).toBe(null);
  });

  it("keeps tokens signed with the outgoing key valid", async () => {
    const before = await signJwt({ sub: "123" }, previous);
    expect(await verifyJwt(before, [current, previous])).toMatchObject({
      sub: "123",
    });
  });

  it("still rejects a token signed with an unrelated key", async () => {
    const forged = await signJwt({ sub: "evil" }, "someone-elses-key");
    expect(await verifyJwt(forged, [current, previous])).toBe(null);
  });

  it("drops the old key once it is removed", async () => {
    const before = await signJwt({ sub: "123" }, previous);
    expect(await verifyJwt(before, [current])).toBe(null);
  });
});

describe("a damaged signature", () => {
  it("does not verify, instead of throwing", async () => {
    const [head, body] = (await signJwt({ sub: "1" }, "key")).split(".");
    for (const sig of ["***", "a", "ñ"]) {
      expect(await verifyJwt(`${head}.${body}.${sig}`, "key")).toBe(null);
    }
  });

  const damaged = async () =>
    `${(await signJwt({ sub: "1" }, "key")).split(".").slice(0, 2).join(".")}.***`;

  it("is a 401 in a bearer token", async () => {
    const api = server({
      secrets: "key",
      auth: {
        strategy: "jwt",
        providers: { github: { clientId: "a", clientSecret: "b" } },
      },
    })
      .get("/", () => "ok")
      .test();
    const authorization = `Bearer ${await damaged()}`;
    const res = await api.get("/", { headers: { authorization } });
    expect(res.status).toBe(401);
  });

  it("is cleared in a cookie, and the request goes on", async () => {
    const api = server({
      secrets: "key",
      auth: {
        strategy: "cookie",
        providers: { github: { clientId: "a", clientSecret: "b" } },
      },
    })
      .get("/", (ctx) => String(ctx.user))
      .test();
    const cookie = `session=${await damaged()}`;
    const res = await api.get("/", { headers: { cookie } });
    expect(await res.text()).toBe("undefined");
    expect(res.headers.get("set-cookie")).toMatch(/^session=;/);
  });
});
