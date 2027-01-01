import server from "../index";

describe("PUBLIC env var", () => {
  it("reads public from the PUBLIC env var", () => {
    Object.assign(globalThis.env, { PUBLIC: "./public" });
    try {
      expect(server().settings.public).not.toBeNull();
    } finally {
      delete globalThis.env.PUBLIC;
    }
  });
});

describe("the options object", () => {
  // Reused across servers (or tests), it must come back exactly as passed
  it("is not modified by the CORS environment fallback", () => {
    process.env.CORS = "https://a.com";
    globalThis.env.CORS = "https://a.com";
    const options = {};
    server(options);
    expect(options).toEqual({});
    delete process.env.CORS;
    delete (globalThis.env as any).CORS;
  });
});

describe("false wins over the environment", () => {
  const vars = { CORS: "*", PUBLIC: "./public", AUTH: "cookie:github" };
  const github = { GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b" };

  beforeAll(() => {
    Object.assign(globalThis.env, vars);
    Object.assign(process.env, github);
  });
  afterAll(() => {
    for (const key in vars) delete (globalThis.env as any)[key];
    for (const key in github) delete process.env[key];
  });

  it("turns off cors, public and auth", () => {
    const { settings } = server({
      secrets: "a",
      cors: false,
      public: false,
      auth: false,
    });
    expect(settings.cors).toBe(undefined);
    expect(settings.public).toBe(undefined);
    expect(settings.auth).toBe(undefined);
  });

  it("still reads them when the option is undefined", () => {
    const none = { secrets: "a", cors: undefined, public: undefined };
    const { settings } = server(none);
    expect(settings.cors?.origin).toBe("*");
    expect(settings.public).toBeTruthy();
    expect(settings.auth).toBeTruthy();
  });
});
