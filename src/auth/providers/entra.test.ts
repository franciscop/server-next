import { afterEach, describe, expect, it } from "bun:test";
import providers from ".";

describe("Microsoft Entra", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  // An admin can set the username to anyone's address
  it("does not take the username as the email", async () => {
    const encode = (data: any) =>
      Buffer.from(JSON.stringify(data)).toString("base64url");
    const claims = { sub: "1", preferred_username: "victim@example.com" };
    const id_token = `${encode({ alg: "none" })}.${encode(claims)}.x`;
    globalThis.fetch = (async () =>
      Response.json({ access_token: "a", id_token })) as any;

    const profile = await providers.entra.exchange(
      { url: new URL("http://localhost") } as any,
      { clientId: "id", clientSecret: "secret", tenant: "common" },
      "code",
      { state: "s", payload: { codeVerifier: "v" } },
    );
    expect(profile.email).toBeUndefined();
    expect(profile.username).toBe("victim@example.com");
  });
});
