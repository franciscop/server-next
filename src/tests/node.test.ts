import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// `bun test` runs even the Node adapter on Bun's own `node:http` and `fetch`,
// which are more forgiving, so these need the real thing.
describe.skipIf(!Bun.which("node"))("on real Node", () => {
  let dir: string;
  let out: any;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "server-node-"));
    const build = await Bun.build({
      entrypoints: ["src/index.ts"],
      outdir: dir,
      target: "node",
      naming: "index.mjs",
      external: ["zod", "@valibot/to-json-schema"],
    });
    expect(build.success).toBe(true);
    const proc = Bun.spawn(
      ["node", "src/tests/nodeApp.js", join(dir, "index.mjs")],
      { stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH } },
    );
    const [text, errors] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    if (await proc.exited) throw new Error(errors);
    out = JSON.parse(text);
  }, 20_000);

  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("reads the params, the query and the body", () => {
    const sent = { id: 5, query: { a: "b" }, body: { name: "Ana" } };
    expect(out.json).toEqual(sent);
    expect(out.badJson).toBe(400);
    expect(out.tooLarge).toEqual(Array(10).fill(413));
  });

  it("stores the uploaded files", () => {
    const upload = { title: "Hi", name: "a.txt", stored: "file content" };
    expect(out.upload).toEqual(upload);
  });

  it("serves the public files, whole or in parts", () => {
    expect(out.file).toEqual({ status: 200, text: "hello world" });
    expect(out.length).toBe("11");
    expect(out.range).toEqual({ status: 206, text: "world" });
    expect(out.missing).toBe(404);
  });

  it("hides the details of an error", () => {
    expect(out.boom).toEqual({ status: 500, text: "Server Error" });
  });

  it("reads and sends cookies", () => {
    expect(out.cookies).toEqual({ received: { a: "1" }, sent: 1 });
  });

  it("sends events, and answers a WebSocket", () => {
    expect(out.events).toStartWith(
      'data: one\n\nevent: named\ndata: {"two":2}\n\n',
    );
    expect(out.message).toBe("hi back");
  });

  it("sends a Response.redirect(), with our headers on it", () => {
    expect(out.redirect).toEqual({
      status: 302,
      location: "https://example.com/",
      nosniff: "nosniff",
    });
  });

  it("proxies a compressed fetch() whole", () => {
    expect(out).toMatchObject({ br: true, deflate: true, gzip: true });
  });

  it("forwards every method to an auth instance", () => {
    expect(out.get).toEqual({ method: "GET", body: "" });
    expect(out.post).toEqual({ method: "POST", body: "data" });
    expect(out.patch).toEqual({ method: "PATCH", body: "data" });
  });

  it("survives a socket that leaves while connecting", () => {
    const gone = { during: 0, after: 0, status: 302 };
    expect(out.resetEarly).toEqual(gone);
    expect(out.endEarly).toEqual(gone);
  });

  it("forgets a socket however it leaves", () => {
    const gone = { during: 1, after: 0, status: 302 };
    expect(out.resetLate).toEqual(gone);
    expect(out.endLate).toEqual(gone);
  });

  it("reads a stream only as fast as the client", () => {
    expect(out.pulledEarly).toBeLessThan(20);
    expect(out.receivedAll).toBe(true);
    expect(out.pulledGone).toBeLessThan(20);
  });

  it("disconnects a socket that does not read", () => {
    expect(out.stuck).toEqual({ state: 3, sockets: 0 });
  });

  it("survives a socket handler that throws", () => {
    expect(out.afterBadMessage).toBe(302);
  });
});
