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
    expect(res.status).toBe(500);
    // The bucket's own message names a path, so it stays out of the response
    expect(await res.text()).toBe("Server Error");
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
