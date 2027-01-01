import { mkdir, rm, writeFile } from "node:fs/promises";
import server, { download, file, headers, status, type } from ".";
import localBucket from "./body/bucket";
import createId from "./util/createId";

// Fresh built-in local buckets in a throwaway temp dir.
const ROOT = new URL("./tests/uploads/_serve/", import.meta.url).pathname;
afterAll(() => rm(ROOT, { recursive: true, force: true }));

// Store one file in a fresh local bucket and return the bucket. The local
// bucket derives each file's `.type` from its name, so the name's extension is
// what determines the served Content-Type.
async function seed(name: string, data: string) {
  const bucket = localBucket(`${ROOT}${createId()}`)!;
  await bucket.file(name).write(Buffer.from(data));
  return bucket;
}

describe("serving bucket files", () => {
  it("returns a bucket file handle directly (streamed, typed)", async () => {
    const bucket = await seed("avatar.jpg", "IMG");
    const res = await server()
      .get("/avatar", () => bucket.file("avatar.jpg"))
      .test()
      .get("/avatar");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/jpeg");
    expect(await res.text()).toBe("IMG");
  });

  it("404s when the file doesn't exist", async () => {
    const bucket = localBucket(`${ROOT}${createId()}`)!;
    const res = await server()
      .get("/avatar", () => bucket.file("missing.jpg"))
      .test()
      .get("/avatar");
    expect(res.status).toBe(404);
  });

  it("file() helper accepts a bucket file handle", async () => {
    const bucket = await seed("doc.png", "PNG");
    const res = await server()
      .get("/x", () => file(bucket.file("doc.png")))
      .test()
      .get("/x");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    expect(await res.text()).toBe("PNG");
  });

  it("file() helper 404s for a missing bucket file", async () => {
    const bucket = localBucket(`${ROOT}${createId()}`)!;
    const res = await server()
      .get("/x", () => file(bucket.file("nope.png")))
      .test()
      .get("/x");
    expect(res.status).toBe(404);
  });

  it("serves raw bytes with an explicit type", async () => {
    const bucket = await seed("pic.jpg", "BYTES");
    const res = await server()
      .get("/b", async () =>
        type("jpg").send(await bucket.file("pic.jpg").bytes()),
      )
      .test()
      .get("/b");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/jpeg");
    expect(await res.text()).toBe("BYTES");
  });

  it("uses the handle's type verbatim (no extension guessing)", async () => {
    // name says .bin, but the handle knows it's a png
    const handle = {
      name: "blob.bin",
      type: "image/png",
      exists: async () => true,
      bytes: async () => new Uint8Array(),
      stream: () =>
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode("PNG"));
            c.close();
          },
        }),
    };
    const res = await server()
      .get("/x", () => handle as any)
      .test()
      .get("/x");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    expect(await res.text()).toBe("PNG");
  });

  it("only the guarded route can reach it (auth pattern)", async () => {
    const bucket = await seed("private.txt", "secret");
    const app = server().get("/file", (ctx) => {
      if (ctx.url.query.token !== "ok") return status(401);
      return bucket.file("private.txt");
    });
    expect((await app.test().get("/file")).status).toBe(401);
    const ok = await app.test().get("/file?token=ok");
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("secret");
  });
});

// Containment has two independent layers, so a mistake in one still fails
// closed: `traversalProtection` rejects the request at the router, and the
// storage itself (a bucket, or file() below) refuses to leave its folder.
describe("serving files stays inside the folder", () => {
  const app = async () => {
    const bucket = await seed("ok.jpg", "IMG");
    return server({ security: { traversalProtection: false } })
      .get("/b/:id", (ctx) => bucket.file(ctx.url.params.id))
      .get("/f/:id", (ctx) => file(`${ROOT}${ctx.url.params.id}`));
  };

  it("serves a normal id with protection off", async () => {
    const res = await (await app()).test().get("/b/ok.jpg");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("IMG");
  });

  it("a bucket refuses an id that climbs out", async () => {
    // The bucket throws rather than reading a sibling file
    const res = await (await app()).test().get("/b/..%2F..%2Fsecret.txt");
    expect(res.status).toBe(404);
    // The bucket's own message names a path, so it stays out of the response
    expect(await res.text()).toBe("Not Found");
  });

  it("a bucket keeps an absolute id inside itself", async () => {
    const res = await (await app()).test().get("/b/%2Fetc%2Fhosts");
    expect(res.status).toBe(404);
  });

  it("file() refuses a path that climbs out", async () => {
    const res = await (await app()).test().get("/f/..%2F..%2Fsecret.txt");
    expect(res.status).toBe(404);
  });

  it("file() 404s a missing file instead of throwing", async () => {
    const res = await (await app()).test().get("/f/nope.jpg");
    expect(res.status).toBe(404);
  });
});

// A stored file must carry its Content-Type whichever bucket it came from. The
// `bucket` library exposes the type only through the async info(), so it's
// derived from the file's extension instead.
describe("content-type of served files", () => {
  const cases: [string, string][] = [
    ["photo.jpg", "image/jpeg"],
    ["notes.md", "text/markdown; charset=utf-8"],
    ["data.json", "application/json"],
  ];

  for (const [name, expected] of cases) {
    it(`serves ${name} as ${expected}`, async () => {
      const bucket = await seed(name, "DATA");
      const res = await server()
        .get("/f", () => bucket.file(name))
        .test()
        .get("/f");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(expected);
    });

    it(`file() serves ${name} as ${expected}`, async () => {
      const bucket = await seed(name, "DATA");
      const res = await server()
        .get("/f", () => file(bucket.file(name)))
        .test()
        .get("/f");
      expect(res.headers.get("content-type")).toBe(expected);
    });
  }
});

describe("file() with a name", () => {
  const PATH = "src/reply.ts";
  const header = (res: Response) => res.headers.get("content-disposition");

  it("sends no Content-Disposition without a name", async () => {
    expect(header(await file(PATH))).toBe(null);
    expect(header(await file(PATH, {}))).toBe(null);
    expect(header(await file(PATH, { name: "" }))).toBe(null);
  });

  it("shows the file under the given name", async () => {
    const res = await file(PATH, { name: "Q3.pdf" });
    expect(header(res)).toBe('inline; filename="Q3.pdf"');
  });

  it("encodes the name safely", async () => {
    const res = await file(PATH, { name: 'a/ñ "1".pdf' });
    expect(header(res)).toBe(
      `inline; filename="? \\"1\\".pdf"; filename*=UTF-8''%C3%B1%20%221%22.pdf`,
    );
  });

  it("stays a download after download(), with the later name", async () => {
    const saved = 'attachment; filename="Q3.pdf"';
    const name = "Q3.pdf";
    expect(header(await download().file(PATH, { name }))).toBe(saved);
    expect(header(await download("x.pdf").file(PATH, { name }))).toBe(saved);
    expect(header(await download().file(PATH))).toBe("attachment");
  });

  it("takes an upload, and the type from the stored file", async () => {
    const bucket = await seed("8f3a.png", "PNG");
    const upload = { name: "me.html", path: "8f3a.png", type: "", size: 3 };
    const res = await file(bucket.file(upload.path), upload);
    expect(header(res)).toBe('inline; filename="me.html"');
    expect(res.headers.get("content-type")).toContain("image/png");
  });

  it("404s without the header when the file is missing", async () => {
    const res = await file("./nope.pdf", { name: "Q3.pdf" });
    expect(res.status).toBe(404);
    expect(header(res)).toBe(null);
  });
});

describe("the type of a file()", () => {
  const TMP = `${ROOT}types/`;
  const typeOf = async (res: Promise<Response>) =>
    (await res).headers.get("content-type");

  beforeAll(async () => {
    await mkdir(TMP, { recursive: true });
    for (const name of ["notes.md", "LICENSE", "data.weird"]) {
      await writeFile(TMP + name, "hi");
    }
  });

  it("comes from the extension", async () => {
    const markdown = "text/markdown; charset=utf-8";
    expect(await typeOf(file(`${TMP}notes.md`))).toBe(markdown);
  });

  it("is the one set explicitly, if any", async () => {
    const path = `${TMP}notes.md`;
    const key = "Content-Type";
    const plain = "text/plain";
    expect(await typeOf(type(plain).file(path))).toBe(plain);
    expect(await typeOf(headers(key, plain).file(path))).toBe(plain);
    expect(await typeOf(download("a.csv").type(plain).file(path))).toBe(plain);
    expect(await typeOf(download("a.csv").headers(key, plain).file(path))).toBe(
      plain,
    );
    const bucket = await seed("pic.png", "PNG");
    expect(await typeOf(type(plain).file(bucket.file("pic.png")))).toBe(plain);
  });

  it("replaces the one guessed from the download name", async () => {
    const res = download("a.csv").file(`${TMP}notes.md`);
    expect(await typeOf(res)).toBe("text/markdown; charset=utf-8");
  });

  it("is not sent when unknown, never the path on disk", async () => {
    for (const name of ["LICENSE", "data.weird"]) {
      expect(await typeOf(file(TMP + name))).toBe(null);
      expect(await typeOf(type("text/plain").file(TMP + name))).toBe(
        "text/plain",
      );
    }
  });
});

describe("the length of a file", () => {
  const get = (handler: any, options = {}) =>
    server().get("/", handler).test().get("/", options);

  it("is sent, also for an empty one", async () => {
    for (const text of ["hello", ""]) {
      const bucket = await seed("a.txt", text);
      const res = await get(() => bucket.file("a.txt"));
      expect(res.headers.get("content-length")).toBe(String(text.length));
      expect(await res.text()).toBe(text);
    }
  });

  it("is sent for a download from a path", async () => {
    const res = await get(() => download("me.jpg").file("src/tests/nero.jpg"));
    const { byteLength } = await res.arrayBuffer();
    expect(res.headers.get("content-length")).toBe(String(byteLength));
  });

  // Bun drops the header of most streams, so only a real server shows it
  it("reaches the client of a real server", async () => {
    await mkdir(`${ROOT}real`, { recursive: true });
    await writeFile(`${ROOT}real/a.txt`, "0123456789");
    const app = server({ public: `${ROOT}real` }).get("/get", () =>
      file(`${ROOT}real/a.txt`),
    );
    const live = Bun.serve({ port: 0, fetch: app.fetch as any });
    const ask = async (path: string, headers = {}) => {
      const res = await fetch(`${live.url}${path}`, { headers });
      const length = res.headers.get("content-length");
      return [res.status, length, await res.text()];
    };
    for (const path of ["get", "a.txt"]) {
      expect(await ask(path)).toEqual([200, "10", "0123456789"]);
      const range = { range: "bytes=2-4" };
      expect(await ask(path, range)).toEqual([206, "3", "234"]);
      const other = { ...range, "if-range": '"other"' };
      expect(await ask(path, other)).toEqual([200, "10", "0123456789"]);
    }
    await live.stop(true);
  });

  it("is sent for a HEAD and not for a 304", async () => {
    const bucket = await seed("a.txt", "hello");
    const api = server()
      .get("/", () => bucket.file("a.txt"))
      .test();
    const head = await api.head("/");
    expect(head.headers.get("content-length")).toBe("5");
    const headers = { "if-none-match": head.headers.get("etag")! };
    const cached = await api.get("/", { headers });
    expect(cached.status).toBe(304);
    expect(cached.headers.get("content-length")).toBe(null);
  });

  it("does not send more than the length when the file grows", async () => {
    const bucket = await seed("a.log", "first");
    const source = bucket.file("a.log");
    const info = async () => {
      const before = await source.info!();
      await source.write("first second");
      return before;
    };
    const growing = Object.assign(Object.create(source), { info });
    const res = await get(() => growing);
    expect(res.headers.get("content-length")).toBe("5");
    expect(await res.text()).toBe("first");
  });

  // What `bucket` does for a file stored with `Content-Encoding: gzip`
  const stored = (error: Error) => {
    const stream = () => new Response("decompressed").body!;
    const sliced = () =>
      new ReadableStream({ pull: () => Promise.reject(error) });
    return {
      name: "a.txt",
      path: "a.txt",
      exists: async () => true,
      info: async () => ({ size: 5, type: null, modified: new Date() }),
      bytes: async () => new Uint8Array(),
      stream,
      slice: () => ({ stream: sliced }),
    };
  };

  it("is left out of a file stored compressed", async () => {
    const error = Object.assign(new Error("no"), { code: "INVALID_CONTENT" });
    const res = await get(() => stored(error));
    expect(res.headers.get("content-length")).toBe(null);
    expect(await res.text()).toBe("decompressed");
  });

  it("is an error when the file cannot be read", async () => {
    const realError = console.error;
    console.error = () => {};
    const res = await get(() => stored(new Error("offline")));
    console.error = realError;
    expect(res.status).toBe(500);
    expect(res.headers.get("content-length")).toBe(null);
  });
});
