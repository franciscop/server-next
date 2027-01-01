import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import server from "..";
import createTime from "./timer";

const globalPerfNow = performance.now;
describe("ctx.time", () => {
  test("is ready for everything that gets a ctx", async () => {
    const auth = (ctx: any) => ctx.time("auth");
    const onError = (_: any, ctx: any) => {
      ctx.time("error");
      return new Response("bad", { status: 500 });
    };
    const res = await server({ auth, onError })
      .get("/", (ctx) => {
        ctx.time("route");
        throw new Error("bad");
      })
      .test()
      .get("/");
    expect(res.headers.get("server-timing")).toMatch(
      /^auth;dur=\d+, route;dur=\d+, error;dur=\d+$/,
    );
  });
});

describe("createTime", () => {
  beforeEach(() => {
    performance.now = () => 1000;
  });

  afterEach(() => {
    performance.now = globalPerfNow;
  });

  test("should initialize times array with init timestamp", () => {
    const time = createTime();
    expect(time.times).toEqual([["init", 1000]]);
  });

  test("should add new time entry", () => {
    const time = createTime();
    performance.now = () => 1500;
    time("event1");
    expect(time.times).toEqual([
      ["init", 1000],
      ["event1", 1500],
    ]);
  });

  test("should generate timing headers", () => {
    const time = createTime();
    let callCount = 0;
    performance.now = () => {
      callCount++;
      return callCount === 1 ? 1500 : 2000;
    };
    time("event1");
    time("event2");
    const headers = time.headers();
    expect(headers).toBe("event1;dur=500, event2;dur=500");
  });

  test("should round durations in headers", () => {
    const time = createTime();
    let callCount = 0;
    performance.now = () => {
      callCount++;
      return callCount === 1 ? 1500.678 : 2000.123;
    };
    time("event1");
    time("event2");
    const headers = time.headers();
    expect(headers).toBe("event1;dur=501, event2;dur=499");
  });
});
