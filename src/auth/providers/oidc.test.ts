import "../../boot/polyfill";
import type { Context } from "../../types";
import { b64url } from "../jwt";
import oidcProvider from "./oidc";

// An unsigned id_token is enough: exchange() reads it off a direct TLS call
const idToken = (claims: Record<string, unknown>) =>
  [{ alg: "none" }, claims, "sig"]
    .map((part) => b64url(JSON.stringify(part)))
    .join(".");

describe("oidc profile", () => {
  const ISSUER = "https://issuer.oidc-test.example";
  const realFetch = globalThis.fetch;
  let claims: Record<string, unknown> = {};

  beforeAll(() => {
    globalThis.fetch = (async (url: any) => {
      const one = String(url);
      if (one.endsWith("/.well-known/openid-configuration")) {
        return Response.json({
          authorization_endpoint: `${ISSUER}/auth`,
          token_endpoint: `${ISSUER}/token`,
        });
      }
      if (one === `${ISSUER}/token`) {
        return Response.json({ access_token: "at", id_token: idToken(claims) });
      }
      throw new Error(`Unexpected fetch: ${one}`);
    }) as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  const exchange = (verified: unknown) => {
    claims = { sub: "1", email: "ada@x.com", email_verified: verified };
    const ctx = { url: new URL("http://localhost") } as Context;
    const options = { issuer: ISSUER, clientId: "id" };
    return oidcProvider("corp").exchange(ctx, options, "code", {} as any);
  };

  it("is verified only when the issuer says so", async () => {
    expect((await exchange(true)).emailVerified).toBe(true);
    expect((await exchange("true")).emailVerified).toBe(true);
    expect((await exchange(false)).emailVerified).toBe(false);
    expect((await exchange(undefined)).emailVerified).toBe(false);
  });
});
