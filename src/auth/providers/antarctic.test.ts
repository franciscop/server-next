import { describe, expect, it } from "bun:test";
import antarcticProvider from "./antarctic";

describe("the profile of a provider", () => {
  const exchange = (user: any) => {
    class Client {
      getUser = async () => user;
    }
    const ctx = { url: new URL("http://localhost") } as any;
    const pending = { state: "s" };
    return antarcticProvider("x", Client).exchange(ctx, {}, "code", pending);
  };

  it("has the email it gives", async () => {
    const profile = await exchange({ id: 1, email: "ana@example.com" });
    expect(profile).toMatchObject({ id: "1", email: "ana@example.com" });
  });

  // An empty one would match everyone else without an email
  it("has no email when it gives none", async () => {
    const profile = await exchange({ id: 1, email: null });
    expect(profile.email).toBeUndefined();
    expect(profile.emailVerified).toBe(false);
  });
});
