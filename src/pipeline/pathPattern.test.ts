import server from "..";
import pathPattern from "./pathPattern";

describe("pathPattern.js", () => {
  it("matches the same string", () => {
    expect(pathPattern("/", "/hello")).toEqual(null);
    expect(pathPattern("/hello", "/")).toEqual(null);
    expect(pathPattern("/hello", "/hello")).toEqual({});
    expect(pathPattern("/hello/world", "/hello/world")).toEqual({});
  });

  it("is trailing slash insensitive both ways", () => {
    expect(pathPattern("/hello", "/hello")).toEqual({});
    expect(pathPattern("/hello", "/hello/")).toEqual({});
    expect(pathPattern("/hello/", "/hello")).toEqual({});
    expect(pathPattern("/hello/", "/hello/")).toEqual({});

    expect(pathPattern("/hello/world", "/hello/world")).toEqual({});
    expect(pathPattern("/hello/world", "/hello/world/")).toEqual({});
    expect(pathPattern("/hello/world/", "/hello/world")).toEqual({});
    expect(pathPattern("/hello/world/", "/hello/world/")).toEqual({});
  });

  it("doesn't do partial matches", () => {
    expect(pathPattern("/hello", "/hello/John")).toEqual(null);
    expect(pathPattern("/hello/", "/hello/John")).toEqual(null);
  });

  it("can capture simple params", () => {
    expect(pathPattern("/:hello", "/john")).toEqual({ hello: "john" });
    expect(pathPattern("/hello/:there", "/hello/john")).toEqual({
      there: "john",
    });
  });

  it("can decode encoded content", () => {
    expect(pathPattern("/:hello", "/John%20Doe")!.hello).toEqual("John Doe");
    expect(pathPattern("/hello/:there", "/hello/John%20Doe")!.there).toEqual(
      "John Doe",
    );
  });

  it("will parse the params as numbers", () => {
    expect(pathPattern("/:id(number)", "/25")).toEqual({ id: 25 });
    expect(pathPattern("/:id(number)", "/25.5")).toEqual({ id: 25.5 });
    expect(pathPattern("/users/:id(number)", "/users/25")).toEqual({
      id: 25,
    });

    expect(pathPattern("/:id(date)", "/2015-01-01")).toEqual({
      id: new Date("2015-01-01"),
    });
    expect(pathPattern("/report/:id(date)", "/report/2015-01-01")).toEqual({
      id: new Date("2015-01-01"),
    });
  });

  it("refuses a value that cannot be cast", () => {
    expect(() => pathPattern("/:id(number)", "/hi")).toThrow(/expected number/);
    expect(() => pathPattern("/users/:id(number)", "/users/hi")).toThrow(
      /Invalid parameter "id"/,
    );
    expect(() => pathPattern("/:day(date)", "/nope")).toThrow(/expected date/);
  });

  // The cast runs while walking the pattern, so a route we pass over on the
  // way to the one that matches must not refuse the request
  it("only refuses on the route that actually matched", () => {
    expect(pathPattern("/users/:id(number)", "/posts/hi")).toEqual(null);
    expect(pathPattern("/users/:id(number)/edit", "/users/hi")).toEqual(null);
  });

  it("leaves an absent optional parameter alone", () => {
    expect(pathPattern("/:id(number)?", "/")).toEqual({});
    expect(pathPattern("/users/:id(number)?", "/users")).toEqual({});
  });

  // CORS preflight asks whether the shape matches, not whether the value is good
  it("skips the cast when asked for a shape-only match", () => {
    expect(pathPattern("/:id(number)", "/hi", false)).toEqual({ id: "hi" });
  });

  it("requires a part for the asterisk", () => {
    expect(pathPattern("/hello/:there/*", "/hello/John")).toEqual(null);
  });

  it("can make a part optional", () => {
    expect(pathPattern("/:name?", "/")).toEqual({});
    expect(pathPattern("/hello/:name?", "/hello/")).toEqual({});
    expect(pathPattern("/:id(number)?", "/")).toEqual({});
    expect(pathPattern("/:id(date)?", "/")).toEqual({});
    expect(pathPattern("/:id(number)?", "/25")).toEqual({ id: 25 });
    expect(pathPattern("/:id(date)?", "/2015-01-01")).toEqual({
      id: new Date("2015-01-01"),
    });

    expect(pathPattern("/:name?", "/john")).toEqual({ name: "john" });
    expect(pathPattern("/:name/*?", "/john")).toEqual({ name: "john" });
  });

  it("correctly matches the asterisk as an array of parts", () => {
    expect(pathPattern("*", "/")).toEqual({});
    expect(pathPattern("*", "/john")).toEqual({ "*": ["john"] });
    expect(pathPattern("/*", "/john")).toEqual({ "*": ["john"] });
    expect(pathPattern("/*", "/john/doe")).toEqual({ "*": ["john", "doe"] });
    expect(pathPattern("*", "/john/doe")).toEqual({ "*": ["john", "doe"] });
    expect(pathPattern("/*/*", "/john/doe")).toEqual({ "*": ["john", "doe"] });

    expect(pathPattern("/hello/*", "/hello/john")).toEqual({ "*": ["john"] });
    expect(pathPattern("/hello/*", "/hello/john/doe")).toEqual({
      "*": ["john", "doe"],
    });
    expect(pathPattern("/hello/*/*", "/hello/john/doe")).toEqual({
      "*": ["john", "doe"],
    });

    expect(pathPattern("/:name/*", "/john/doe")).toEqual({
      name: "john",
      "*": ["doe"],
    });
    expect(pathPattern("/:name/*", "/john/doe/derek")).toEqual({
      name: "john",
      "*": ["doe", "derek"],
    });
    expect(pathPattern("/:name/*/*", "/john/doe/derek")).toEqual({
      name: "john",
      "*": ["doe", "derek"],
    });
  });
});

// `:id?` is the optional form; a plain `:id` needs a segment to capture
describe("a required parameter", () => {
  it("does not match a missing segment", () => {
    expect(pathPattern("/users/:id", "/users")).toBe(null);
    expect(pathPattern("/users/:id", "/users/")).toBe(null);
    expect(pathPattern("/:name", "/")).toBe(null);
  });

  it("still matches when the segment is there", () => {
    expect(pathPattern("/users/:id", "/users/7")).toEqual({ id: "7" });
  });
});

// Params arrive decoded; a path that cannot be decoded is the client's mistake
describe("percent-encoding", () => {
  it("decodes each segment into the params", () => {
    expect(pathPattern("/users/:id", "/users/caf%C3%A9")).toEqual({
      id: "café",
    });
    expect(pathPattern("/users/:id", "/users/a%2Fb")).toEqual({ id: "a/b" });
  });

  it("refuses a broken escape with a 400, not a 500", async () => {
    const errors: any[] = [];
    const realError = console.error;
    console.error = (...args: any[]) => errors.push(args);
    try {
      const api = server()
        .get("/users/:id", (ctx) => ctx.url.params.id)
        .test();
      for (const path of ["/users/%E0%A4%A", "/nope/%E0", "/%"]) {
        const res = await api.get(path);
        expect(res.status).toBe(400);
        expect(await res.text()).toBe("The URL is not validly encoded");
      }
      // A client's mistake is not logged as a server error
      expect(errors).toEqual([]);
    } finally {
      console.error = realError;
    }
  });
});

describe("a request for the pattern itself", () => {
  it("is a value like any other", () => {
    expect(pathPattern("/users/:id", "/users/:id")).toEqual({ id: ":id" });
    expect(pathPattern("/:a?", "/:a?")).toEqual({ a: ":a?" });
    expect(pathPattern("/files/*", "/files/*")).toEqual({ "*": ["*"] });
  });

  it("is refused by a typed parameter", async () => {
    const api = server()
      .get("/n/:id(number)", (ctx) => ({ id: ctx.url.params.id }))
      .test();
    expect((await api.get("/n/:id(number)")).status).toBe(400);
  });
});
