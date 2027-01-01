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
