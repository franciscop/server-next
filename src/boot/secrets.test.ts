import { spyOn } from "bun:test";
import server from "..";

describe("the `secret` to `secrets` rename", () => {
  it("refuses the old option instead of ignoring it", () => {
    expect(() => server({ secret: "s3cret" } as any)).toThrow(
      /`secret` option is now `secrets`/,
    );
  });

  it("refuses the old environment variable", () => {
    const env = globalThis.env as Record<string, string | undefined>;
    env.SECRET = "s3cret";
    try {
      expect(() => server()).toThrow(/SECRET environment variable is now/);
    } finally {
      delete env.SECRET;
    }
  });

  it("reads a comma-separated SECRETS, newest first", () => {
    const env = globalThis.env as Record<string, string | undefined>;
    env.SECRETS = " new-key , old-key ";
    try {
      expect(server().settings.secrets).toEqual(["new-key", "old-key"]);
    } finally {
      delete env.SECRETS;
    }
  });
});

// Workers refuse to start an app that asks for random values as it loads
describe("the fallback secret", () => {
  it("is generated on first use, then kept", () => {
    const random = spyOn(crypto, "getRandomValues");
    try {
      const { settings } = server();
      expect(random).not.toHaveBeenCalled();
      const [secret] = settings.secrets;
      expect(secret).toMatch(/^unsafe-\w{16}$/);
      expect({ ...settings }.secrets).toEqual([secret]);
    } finally {
      random.mockRestore();
    }
  });

  it("is still refused for a login in production", () => {
    const env = globalThis.env as Record<string, string | undefined>;
    const mode = env.NODE_ENV;
    env.NODE_ENV = "production";
    const github = { clientId: "a", clientSecret: "b" };
    try {
      expect(() =>
        server({ auth: { strategy: "jwt", providers: { github } } }),
      ).toThrow(/needs a stable secret/);
    } finally {
      env.NODE_ENV = mode;
    }
  });
});
