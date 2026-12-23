import { mkdir, rm, truncate, utimes, writeFile } from "node:fs/promises";
import server, { bucket, file, headers, status } from ".";
import type { Bucket, Context } from "./types";

// What the browser asks about a file: has it changed, or only a part of it.
// The same answers for a disk path and a stored file.
const ROOT = new URL("./tests/uploads/_requests/", import.meta.url).pathname;
const TEXT = "0123456789";

beforeAll(async () => {
  await mkdir(ROOT, { recursive: true });
  await writeFile(`${ROOT}a.txt`, TEXT);
});
afterAll(() => rm(ROOT, { recursive: true, force: true }));

const stored = () => bucket.FS(ROOT).file("a.txt");
const range = "bytes=2-4";

type Handler = (ctx: Context) => any;
const ask = (handler: Handler, headers: Record<string, string> = {}) =>
  server().get("/f", handler).test().get("/f", { headers });

const whole: [string, Handler][] = [
  ["a disk path", () => file(`${ROOT}a.txt`)],
  ["a bucket file", () => file(stored())],
  ["a returned bucket file", () => stored()],
];
const seekable: [string, Handler][] = [
  ["a disk path", (ctx) => file(`${ROOT}a.txt`, { seek: ctx.headers })],
  ["a bucket file", (ctx) => file(stored(), { seek: ctx.headers })],
];

for (const [name, handler] of whole) {
  it(`always sends ${name} whole without seek`, async () => {
    const res = await ask(handler, { range });
    expect(res.status).toBe(200);
    expect(res.headers.get("accept-ranges")).toBe(null);
    expect(res.headers.get("content-range")).toBe(null);
    expect(await res.text()).toBe(TEXT);
  });
}

for (const [name, handler] of [...whole, ...seekable]) {
  it(`answers 304 for ${name} that has not changed`, async () => {
    const etag = (await ask(handler)).headers.get("etag")!;
    // Strong, since browsers may not use a weak one in If-Range
    expect(etag).toMatch(/^"[^"]+"$/);
    // A proxy that compresses marks it as weak, and a list is valid
    for (const known of [etag, `W/${etag}`, `"old", ${etag}`]) {
      const res = await ask(handler, { "if-none-match": known });
      expect(res.status).toBe(304);
      expect(res.headers.get("etag")).toBe(etag);
      expect(await res.text()).toBe("");
    }
    expect((await ask(handler, { "if-none-match": '"old"' })).status).toBe(200);
  });
}

for (const [name, handler] of seekable) {
  describe(`seeking in ${name}`, () => {
    it("sends it whole when no part is asked for", async () => {
      const res = await ask(handler);
      expect(res.status).toBe(200);
      expect(res.headers.get("accept-ranges")).toBe("bytes");
      expect(await res.text()).toBe(TEXT);
    });

    it("sends only the part asked for", async () => {
      const res = await ask(handler, { range });
      expect(res.status).toBe(206);
      expect(res.headers.get("content-range")).toBe("bytes 2-4/10");
      expect(res.headers.get("content-type")).toContain("text/plain");
      expect(await res.text()).toBe("234");
      const last = await ask(handler, { range: "bytes=-3" });
      expect(await last.text()).toBe("789");
    });

    it("answers 416 for a part past the end", async () => {
      const res = await ask(handler, { range: "bytes=50-" });
      expect(res.status).toBe(416);
      expect(res.headers.get("content-range")).toBe("bytes */10");
    });

    it("sends it whole when If-Range names another version", async () => {
      const etag = (await ask(handler)).headers.get("etag")!;
      const status = async (known: string) =>
        (await ask(handler, { range, "if-range": known })).status;
      expect(await status(etag)).toBe(206);
      expect(await status('"old"')).toBe(200);
      expect(await status(`W/${etag}`)).toBe(200);
    });

    it("prefers a 304 over a part", async () => {
      const etag = (await ask(handler)).headers.get("etag")!;
      const res = await ask(handler, { range, "if-none-match": etag });
      expect(res.status).toBe(304);
    });
  });
}

it("tells apart two files with the same size and date", async () => {
  const date = new Date("2026-01-01");
  const folders = ["one", "two"];
  for (const folder of folders) {
    await mkdir(ROOT + folder, { recursive: true });
    await writeFile(`${ROOT}${folder}/x.txt`, folder);
    await utimes(`${ROOT}${folder}/x.txt`, date, date);
  }
  const disk = (name: string) => file(`${ROOT}${name}/x.txt`);
  const inBucket = (name: string) =>
    file(bucket.FS(ROOT).file(`${name}/x.txt`));
  for (const open of [disk, inBucket]) {
    const [a, b] = await Promise.all(folders.map(open));
    expect(a.headers.get("etag")).not.toBe(b.headers.get("etag"));
  }
});

describe("file requests and the rest of the reply", () => {
  it("keeps the headers and the download name", async () => {
    const res = await server()
      .get("/f", (ctx) =>
        headers("x-a", "b")
          .cookies("c", "d")
          .download("b.txt")
          .file(stored(), { seek: ctx.headers }),
      )
      .test()
      .get("/f", { headers: { range } });
    expect(res.status).toBe(206);
    expect(res.headers.get("x-a")).toBe("b");
    expect(res.headers.get("set-cookie")).toContain("c=d");
    expect(res.headers.get("content-disposition")).toContain("b.txt");
  });

  it("caches a part like the whole file", async () => {
    const app = server()
      .get("/f", { cache: "1h" }, (ctx) =>
        file(stored(), { seek: ctx.headers }),
      )
      .test();
    const res = await app.get("/f", { headers: { range } });
    expect(res.status).toBe(206);
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("compares an ETag of your own", async () => {
    const app = server()
      .get("/f", () => headers("etag", '"v1"').file(stored()))
      .test();
    const res = await app.get("/f", { headers: { "if-none-match": '"v1"' } });
    expect(res.status).toBe(304);
  });

  it("leaves another status, and a POST without seek, alone", async () => {
    const app = server()
      .get("/f", (ctx) => status(404).file(stored(), { seek: ctx.headers }))
      .post("/f", () => file(stored()))
      .test();
    expect((await app.get("/f", { headers: { range } })).status).toBe(404);
    const res = await app.post("/f", undefined, { headers: { range } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(TEXT);
  });

  it("serves a bucket with neither info() nor slice() whole", async () => {
    const plain = {
      path: "a.txt",
      name: "a.txt",
      exists: async () => true,
      bytes: async () => new Uint8Array(),
      write: async () => {},
      stream: () => new Response(TEXT).body!,
    };
    const app = server({ public: { file: () => plain } as Bucket })
      .get("/f/x", (ctx) => file(plain, { seek: ctx.headers }))
      .test();
    for (const path of ["/f/x", "/a.txt"]) {
      const res = await app.get(path, { headers: { range } });
      expect(res.status).toBe(200);
      expect(res.headers.get("etag")).toBe(null);
      expect(await res.text()).toBe(TEXT);
    }
  });

  it("uses the stored type when the extension says nothing", async () => {
    const memory = bucket.Memory();
    await memory.file("photo").write("PNG", { type: "image/png" });
    const app = server({ public: memory })
      .get("/f/x", () => file(memory.file("photo")))
      .test();
    for (const path of ["/f/x", "/photo"]) {
      expect((await app.get(path)).headers.get("content-type")).toBe(
        "image/png",
      );
    }
  });

  it("only downloads from the bucket what it sends", async () => {
    const opened: string[] = [];
    const real = stored();
    const spy = (one: any, label: string): any => ({
      path: one.path,
      name: one.name,
      exists: () => one.exists(),
      info: () => one.info(),
      bytes: () => one.bytes(),
      write: async () => {},
      slice: (a: number, b: number) => spy(one.slice(a, b), `${a}-${b}`),
      // Like a cloud bucket, which only downloads once it is read
      stream: () =>
        new ReadableStream(
          {
            async pull(controller) {
              opened.push(label);
              controller.enqueue(await one.bytes());
              controller.close();
            },
          },
          { highWaterMark: 0 },
        ),
    });
    const app = server()
      .get("/f", (ctx) => file(spy(real, "all"), { seek: ctx.headers }))
      .test();
    const part = await app.get("/f", { headers: { range } });
    expect(await part.text()).toBe("234");
    expect(opened).toEqual(["2-5"]);
    const etag = part.headers.get("etag")!;
    await app.get("/f", { headers: { "if-none-match": etag } });
    expect(opened).toEqual(["2-5"]);
  });

  it("reads a large file from disk no faster than the client", async () => {
    await writeFile(`${ROOT}big.bin`, "");
    await truncate(`${ROOT}big.bin`, 200_000_000);
    const before = process.memoryUsage.rss();
    const res = await file(`${ROOT}big.bin`);
    const reader = res.body!.getReader();
    await reader.read();
    await new Promise((done) => setTimeout(done, 500));
    const grown = process.memoryUsage.rss() - before;
    await reader.cancel();
    expect(grown).toBeLessThan(100_000_000);
  });
});

describe("security.etag: false", () => {
  const app = (security: any = { etag: false }) =>
    server({ security, public: ROOT })
      .get("/f/text", () => "hello")
      .get("/f/disk", () => file(`${ROOT}a.txt`))
      .get("/f/seek", (ctx) => file(stored(), { seek: ctx.headers }))
      .get("/f/own", () => headers("etag", '"v1"').send("hello"))
      .get("/f/own-file", () => headers("etag", '"v1"').file(stored()))
      .test();
  const automatic = ["/f/text", "/f/disk", "/f/seek", "/a.txt"];

  it("sends no ETag and no 304", async () => {
    for (const security of [{ etag: false }, false]) {
      for (const path of automatic) {
        // The one it had, as a browser would send it after turning it off
        const etag = (await app({}).get(path)).headers.get("etag")!;
        expect(etag).toBeTruthy();
        const headers = { "if-none-match": etag };
        const res = await app(security).get(path, { headers });
        expect(res.status).toBe(200);
        expect(res.headers.get("etag")).toBe(null);
        expect(await res.text()).toBe(path === "/f/text" ? "hello" : TEXT);
      }
    }
  });

  it("still seeks", async () => {
    for (const path of ["/f/seek", "/a.txt"]) {
      const res = await app().get(path, { headers: { range } });
      expect(res.status).toBe(206);
      expect(res.headers.get("etag")).toBe(null);
      expect(await res.text()).toBe("234");
    }
  });

  it("keeps the ones you set yourself", async () => {
    for (const path of ["/f/own", "/f/own-file"]) {
      expect((await app().get(path)).headers.get("etag")).toBe('"v1"');
      const headers = { "if-none-match": '"v1"' };
      expect((await app().get(path, { headers })).status).toBe(304);
    }
  });
});
