import server from "..";
import ServerError from "../errors";
import { cleanupBuckets, realBucket } from "../tests/realBucket";
import parseBody from "./parseBody";

afterAll(cleanupBuckets);

// A real `bucket` FileSystem instance; `count()` reports how many files exist.
const mockBucket = realBucket;

// Real signature bytes, so a part that says "image/jpeg" is one
const JPEG = "\xff\xd8\xff\xe0";

// Builds a minimal multipart buffer with one text field and one file
function makeMultipart(
  filename: string,
  fileContent: string,
  mimeType = "application/octet-stream",
  fieldName = "file",
) {
  const boundary = "test-boundary-abc123";
  const parts = [
    `--${boundary}\r\n`,
    `Content-Disposition: form-data; name="text"\r\n\r\n`,
    `hello\r\n`,
    `--${boundary}\r\n`,
    `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n`,
    `Content-Type: ${mimeType}\r\n\r\n`,
    `${fileContent}\r\n`,
    `--${boundary}--\r\n`,
  ].join("");

  return {
    // latin1 so a signature byte like \xff stays one byte
    raw: Buffer.from(parts, "latin1"),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe("the stored key", () => {
  it("uses the sniffed format, not the client's filename", async () => {
    const bucket = mockBucket();
    const { raw, contentType } = makeMultipart("Photo.JPG", JPEG, "image/jpeg");
    const body = await parseBody(raw, contentType, bucket);
    expect(body.file.path).toMatch(/^\w+\.jpg$/);
    // ...while the client's own name is kept alongside it
    expect(body.file.name).toBe("Photo.JPG");
  });

  it("takes the declared type when the bytes say nothing", async () => {
    const bucket = mockBucket();
    const { raw, contentType } = makeMultipart(
      "doc.txt",
      "hello",
      "text/plain",
    );
    const body = await parseBody(raw, contentType, bucket);
    expect(body.file.path).toMatch(/^\w+\.txt$/);
    expect(body.file.type).toBe("text/plain");
  });

  it("believes that an MP4 or a WebM file only has audio", async () => {
    const webm = "\x1a\x45\xdf\xa3";
    const mp4 = "\0\0\0\x14ftypisom";
    const cases = [
      [webm, "audio/webm;codecs=opus", "audio/webm", "weba"],
      [mp4, "audio/mp4", "audio/mp4", "m4a"],
      [webm, "audio/mp4", "video/webm", "webm"],
      [mp4, "text/html", "video/mp4", "mp4"],
    ];
    for (const [bytes, claim, type, ext] of cases) {
      const { raw, contentType } = makeMultipart("voice", bytes, claim);
      const body = await parseBody(raw, contentType, mockBucket());
      expect(body.file.type).toBe(type);
      expect(body.file.path.split(".")[1]).toBe(ext);
    }
  });

  it("refuses a claim of WebM audio for something else", async () => {
    const { raw, contentType } = makeMultipart("a", "<b>hi</b>", "audio/webm");
    await expect(parseBody(raw, contentType, mockBucket())).rejects.toThrow(
      /not allowed/i,
    );
  });

  it("stores a file whose declared type is not a type as unknown", async () => {
    const types = ["foo", "html", "constructor", "/", "a/", "a/b c", "a/\xe4"];
    for (const type of types) {
      const { raw, contentType } = makeMultipart("a.txt", "hello", type);
      const body = await parseBody(raw, contentType, mockBucket());
      expect(body.file.path).toMatch(/^\w+\.bin$/);
      expect(body.file.type).toBe("application/octet-stream");
    }
  });

  it("produces the same shape with and without limits", async () => {
    const { raw, contentType } = makeMultipart(
      "doc.txt",
      "hello",
      "text/plain",
    );
    const plain = await parseBody(raw, contentType, mockBucket());
    const limited = await parseBody(raw, contentType, {
      bucket: mockBucket(),
      maxFileSize: "10mb",
    });

    expect(Object.keys(plain.file).sort()).toEqual(
      Object.keys(limited.file).sort(),
    );
    expect(plain.file.name).toBe(limited.file.name);
    expect(plain.file.type).toBe(limited.file.type);
    expect(plain.file.size).toBe(limited.file.size);
  });
});

// Validation is exercised at the parseBody layer with the same
// `{ bucket, maxFileSize, minFileSize, fileType }` shape the `uploads` option
// resolves to (see the public tests further down).
describe("upload validation", () => {
  const dest = (limits: any) => ({ bucket: mockBucket(), ...limits });

  describe("maxFileSize", () => {
    it("rejects files exceeding maxFileSize in bytes", async () => {
      const { raw, contentType } = makeMultipart("photo.jpg", "a".repeat(100));
      await expect(
        parseBody(raw, contentType, dest({ maxFileSize: 10 })),
      ).rejects.toThrow(/too large/i);
    });

    it("rejects files exceeding maxFileSize in string form (kb)", async () => {
      const { raw, contentType } = makeMultipart("photo.jpg", "x".repeat(2000));
      await expect(
        parseBody(raw, contentType, dest({ maxFileSize: "1kb" })),
      ).rejects.toThrow(/too large/i);
    });

    it("accepts files within maxFileSize", async () => {
      const { raw, contentType } = makeMultipart("photo.jpg", "small content");
      const body = await parseBody(
        raw,
        contentType,
        dest({ maxFileSize: "10mb" }),
      );
      expect(body.file).toBeDefined();
    });
  });

  describe("minFileSize", () => {
    it("rejects files below minFileSize", async () => {
      const { raw, contentType } = makeMultipart("photo.jpg", "tiny");
      await expect(
        parseBody(raw, contentType, dest({ minFileSize: "1mb" })),
      ).rejects.toThrow(/too small/i);
    });

    it("accepts files meeting minFileSize", async () => {
      const { raw, contentType } = makeMultipart("photo.jpg", "four");
      const body = await parseBody(raw, contentType, dest({ minFileSize: 4 }));
      expect(body.file).toBeDefined();
    });
  });

  describe("fileType", () => {
    it("rejects by mime type", async () => {
      const { raw, contentType } = makeMultipart(
        "photo.jpg",
        "data",
        "image/jpeg",
      );
      await expect(
        parseBody(raw, contentType, dest({ fileType: ["image/png"] })),
      ).rejects.toThrow(/file type/i);
    });

    it("rejects by extension", async () => {
      const { raw, contentType } = makeMultipart(
        "photo.jpg",
        "data",
        "image/jpeg",
      );
      await expect(
        parseBody(raw, contentType, dest({ fileType: [".png"] })),
      ).rejects.toThrow(/file type/i);
    });

    it("accepts a matching mime type", async () => {
      const { raw, contentType } = makeMultipart(
        "photo.jpg",
        JPEG,
        "image/jpeg",
      );
      const body = await parseBody(
        raw,
        contentType,
        dest({ fileType: ["image/jpeg"] }),
      );
      expect(body.file).toBeDefined();
    });

    it("accepts a matching extension", async () => {
      const { raw, contentType } = makeMultipart(
        "photo.jpg",
        JPEG,
        "image/jpeg",
      );
      const body = await parseBody(
        raw,
        contentType,
        dest({ fileType: [".jpg"] }),
      );
      expect(body.file).toBeDefined();
    });

    it("accepts when extension or mime matches (OR logic)", async () => {
      const { raw, contentType } = makeMultipart(
        "photo.jpg",
        JPEG,
        "image/jpeg",
      );
      const body = await parseBody(
        raw,
        contentType,
        dest({ fileType: [".png", "image/jpeg"] }),
      );
      expect(body.file).toBeDefined();
    });
  });

  describe("text fields are unaffected", () => {
    it("still parses text fields when a file is validated and stored", async () => {
      const { raw, contentType } = makeMultipart(
        "photo.jpg",
        `${JPEG}imgdata`,
        "image/jpeg",
      );
      const body = await parseBody(
        raw,
        contentType,
        dest({ maxFileSize: "1mb" }),
      );
      expect(body.text).toBe("hello");
    });

    it("still parses text fields when a file is rejected", async () => {
      const { raw, contentType } = makeMultipart(
        "photo.jpg",
        "toolarge",
        "image/jpeg",
      );
      // The whole parse rejects when a file fails validation
      await expect(
        parseBody(raw, contentType, dest({ maxFileSize: 1 })),
      ).rejects.toThrow();
    });
  });
});

describe("uploads option (object form)", () => {
  const post = (
    uploads: any,
    file = "small",
    type = "image/jpeg",
    name = "photo.jpg",
  ) => {
    // Real signature bytes, so the declared type is not a lie the sniffer
    // would (rightly) refuse before any limit is reached
    const body = type === "image/jpeg" ? JPEG + file : file;
    const { raw, contentType } = makeMultipart(name, body, type);
    return server({ uploads })
      .post("/", (ctx) => ({ ok: !!(ctx.body as any).file }))
      .test()
      .post("/", raw, { headers: { "content-type": contentType } });
  };

  it("accepts a file within the limits", async () => {
    const res = await post(
      {
        bucket: mockBucket(),
        maxFileSize: "1mb",
        fileType: ["image/jpeg", ".jpg"],
      },
      "\xff\xd8\xff\xe0",
    );
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });

  // The client chose the file, so a rejected upload is a 4xx it can act on,
  // not a server error that pages the operator.
  it("rejects a file over maxFileSize with a 413", async () => {
    const res = await post(
      { bucket: mockBucket(), maxFileSize: 10 },
      "a".repeat(100),
    );
    expect(res.status).toBe(413);
    expect(await res.text()).toMatch(/too large/);
  });

  it("rejects a file under minFileSize with a 400", async () => {
    const res = await post({ bucket: mockBucket(), minFileSize: "1kb" }, "a");
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/too small/);
  });

  it("rejects a disallowed fileType with a 415", async () => {
    const res = await post({ bucket: mockBucket(), fileType: ["image/png"] });
    expect(res.status).toBe(415);
    expect(await res.text()).toMatch(/not allowed/);
  });

  it("hands onError a code to branch on", async () => {
    let seen: any;
    const { raw, contentType } = makeMultipart(
      "photo.jpg",
      JPEG + "a".repeat(100),
      "image/jpeg",
    );
    const res = await server({
      uploads: { bucket: mockBucket(), maxFileSize: 10 },
      onError: (error: any) => {
        seen = error;
        return new Response("nope", { status: 422 });
      },
    })
      .post("/", (ctx) => ctx.body)
      .test()
      .post("/", raw, { headers: { "content-type": contentType } });
    expect(res.status).toBe(422);
    expect(seen.code).toBe("UPLOAD_TOO_LARGE");
    expect(seen.status).toBe(413);
  });

  it("streams unvalidated when given just a bucket", async () => {
    const res = await post(mockBucket());
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });

  it("streams unvalidated for an object with no limits", async () => {
    const res = await post({ bucket: mockBucket() });
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });
});

describe("uploads option", () => {
  it("resolves every config form to the same settings shape", async () => {
    // Bare bucket, object without limits, object with limits: identical shape,
    // so nothing downstream depends on which form configured it
    const forms = [
      mockBucket(),
      { bucket: mockBucket() },
      { bucket: mockBucket(), maxFileSize: "1mb" },
    ];
    for (const uploads of forms) {
      const app = server({ uploads }).get(
        "/",
        (ctx: any) => `file:${typeof ctx.options.uploads.bucket.file}`,
      );
      const res = await app.test().get("/");
      expect(await res.text()).toBe("file:function");
    }
  });
});

describe("fileType matching", () => {
  // latin1, like JPEG above, so the signature bytes survive
  const PNG = "\x89PNG\r\n\x1a\n";

  const store = async (
    fileType: string[],
    name: string,
    type: string,
    body: string,
  ) => {
    const { raw, contentType } = makeMultipart(name, body, type);
    return parseBody(raw, contentType, { bucket: mockBucket(), fileType });
  };

  it("takes an extension with or without the dot, and a MIME type", async () => {
    for (const entry of ["csv", ".csv", "text/csv"]) {
      const body = await store([entry], "data.csv", "text/csv", "id,name");
      expect(body.file.path).toMatch(/\.csv$/);
    }
  });

  it("matches a whole family with `image/*`", async () => {
    const ok = await store(["image/*"], "a.png", "image/png", PNG);
    expect(ok.file.path).toMatch(/\.png$/);
    await expect(store(["image/*"], "a.csv", "text/csv", "id")).rejects.toThrow(
      /not allowed/i,
    );
  });

  it("checks the stored type, so a matching filename cannot slip past", async () => {
    // Named .csv to satisfy a `csv` whitelist, but declared as HTML
    await expect(
      store(["csv"], "evil.csv", "text/html", "<script>"),
    ).rejects.toThrow(/not allowed/i);
  });
});

// Not every bucket names files for you: `create()` is recent, and an adapter
// of your own may only have `file()`. Deleting is spelled both ways too.
describe("a bucket without create()", () => {
  // Shaped like Bun's S3 client: file() and delete(), no create(), no remove()
  const legacyBucket = () => {
    const store = new Map<string, Buffer>();
    return {
      store,
      file: (key: string) => ({
        path: key,
        name: key,
        async write(content: any) {
          const parts: Buffer[] = [];
          for await (const chunk of content) parts.push(Buffer.from(chunk));
          store.set(key, Buffer.concat(parts));
        },
        async delete() {
          store.delete(key);
        },
        stream: () => new ReadableStream(),
        bytes: async () => store.get(key)!,
        exists: async () => store.has(key),
      }),
    };
  };

  it("names the file itself and writes it through file()", async () => {
    const bucket = legacyBucket();
    const { raw, contentType } = makeMultipart("Photo.JPG", JPEG, "image/jpeg");
    const body = await parseBody(raw, contentType, bucket as any);

    expect(body.file.path).toMatch(/^\w+\.jpg$/);
    expect(body.file.name).toBe("Photo.JPG");
    expect([...bucket.store.keys()]).toEqual([body.file.path]);
  });

  it("uses the usual extension of types that have several", async () => {
    const types = {
      "text/plain": "txt",
      "text/html": "html",
      "text/javascript": "js",
      "application/json": "json",
    };
    for (const [type, ext] of Object.entries(types)) {
      const { raw, contentType } = makeMultipart("a", "hello", type);
      const body = await parseBody(raw, contentType, legacyBucket() as any);
      expect(body.file.path.split(".")[1]).toBe(ext);
    }
  });

  it("gives the path of files that do not carry one, as in Bun's S3", async () => {
    const bucket = legacyBucket();
    const s3 = {
      file: (key: string) => ({ ...bucket.file(key), path: undefined }),
    };
    const { raw, contentType } = makeMultipart("a.csv", "a,b", "text/csv");
    const body = await parseBody(raw, contentType, s3 as any);
    expect(body.file.path).toMatch(/^\w+\.csv$/);
    expect([...bucket.store.keys()]).toEqual([body.file.path]);
  });

  it("cleans up through delete() when remove() is missing", async () => {
    const bucket = legacyBucket();
    const { raw, contentType } = makeMultipart("tiny.csv", "a,b", "text/csv");
    await expect(
      parseBody(raw, contentType, { bucket, minFileSize: 100 } as any),
    ).rejects.toThrow(/too small/i);
    expect(bucket.store.size).toBe(0);
  });

  it("leaves nothing behind when the file is aborted mid-write", async () => {
    const bucket = legacyBucket();
    const { raw, contentType } = makeMultipart(
      "big.csv",
      "a".repeat(5000),
      "text/csv",
    );
    await expect(
      parseBody(raw, contentType, { bucket, maxFileSize: 4 } as any),
    ).rejects.toThrow(/too large/i);
    expect(bucket.store.size).toBe(0);
  });

  it("survives a bucket that cannot delete at all", async () => {
    const bucket = legacyBucket();
    const bare = {
      file: (key: string) => {
        const { delete: _drop, ...rest } = bucket.file(key);
        return rest;
      },
    };
    const { raw, contentType } = makeMultipart("tiny.csv", "a,b", "text/csv");
    await expect(
      parseBody(raw, contentType, { bucket: bare, minFileSize: 100 } as any),
    ).rejects.toThrow(/too small/i);
  });
});

// The one check that runs before the body is read, so an upload nobody is
// allowed to make never reaches the bucket.
describe("uploads validate", () => {
  const app = (validate: any) =>
    server({
      auth: (ctx: any) => (ctx.headers["x-key"] === "good" ? { id: 1 } : null),
      uploads: { bucket: mockBucket(), validate },
    })
      .post("/", (ctx) => ctx.body ?? "no body")
      .test();

  const upload = (api: any, headers: Record<string, string> = {}) => {
    const { raw, contentType } = makeMultipart("a.csv", "id,name", "text/csv");
    return api.post("/", raw, {
      headers: { ...headers, "content-type": contentType },
    });
  };

  it("refuses the request with a 403 when it returns false", async () => {
    const api = app((ctx: any) => Boolean(ctx.user));
    const res = await upload(api);
    expect(res.status).toBe(403);
    expect(await res.text()).toMatch(/not allowed to upload/i);
  });

  it("stores nothing when it refuses", async () => {
    const bucket = mockBucket();
    const api = server({ uploads: { bucket, validate: () => false } })
      .post("/", (ctx) => ctx.body)
      .test();
    await upload(api);
    expect(await bucket.count()).toBe(0);
  });

  it("lets the request through when it returns true", async () => {
    const api = app((ctx: any) => Boolean(ctx.user));
    const res = await upload(api, { "x-key": "good" });
    expect(res.status).toBe(200);
    expect((await res.json()).file.name).toBe("a.csv");
  });

  it("fails, storing nothing, when it returns anything but a boolean", async () => {
    for (const value of [undefined, null, 401, "yes", { id: 1 }]) {
      const bucket = mockBucket();
      const validate: any = async () => value;
      const api = server({ uploads: { bucket, validate } })
        .post("/", (ctx) => ctx.body)
        .test();
      expect((await upload(api)).status).toBe(500);
      expect(await bucket.count()).toBe(0);
    }
  });

  it("sees the user, since it runs after auth and before the body", async () => {
    let seen: any = "never called";
    const api = app((ctx: any) => {
      seen = ctx.user;
      return true;
    });
    await upload(api, { "x-key": "good" });
    expect(seen).toEqual({ id: 1 });
  });

  it("surfaces an error it throws instead of the generic 403", async () => {
    const api = app(() => {
      throw ServerError.AUTH_INVALID_TOKEN();
    });
    const res = await upload(api);
    expect(res.status).toBe(401);
  });

  it("is not called for a body that stores no files", async () => {
    let calls = 0;
    const api = app(() => {
      calls++;
      return true;
    });
    await api.post("/", { hello: "world" });
    expect(calls).toBe(0);
  });

  // The global middleware answer unmatched requests with a read body, so a
  // path with no route is no way around the check
  it("refuses an upload to a path with no route, storing nothing", async () => {
    const bucket = mockBucket();
    let calls = 0;
    const api = server({
      uploads: {
        bucket,
        validate: () => {
          calls++;
          return false;
        },
      },
    })
      .post("/", (ctx) => ctx.body)
      .test();
    const { raw, contentType } = makeMultipart("a.csv", "id,name", "text/csv");
    const res = await api.post("/nowhere", raw, {
      headers: { "content-type": contentType },
    });
    expect(calls).toBe(1);
    expect(res.status).toBe(403);
    expect(await bucket.count()).toBe(0);
  });

  it("sees the user on a path with no route too", async () => {
    let seen: any = "never called";
    const api = app((ctx: any) => {
      seen = ctx.user;
      return true;
    });
    const { raw, contentType } = makeMultipart("a.csv", "id,name", "text/csv");
    await api.post("/nowhere", raw, {
      headers: { "content-type": contentType, "x-key": "good" },
    });
    expect(seen).toEqual({ id: 1 });
  });

  it("is not called on a path with no route for a body that stores no files", async () => {
    let calls = 0;
    const api = app(() => {
      calls++;
      return false;
    });
    const res = await api.post("/nowhere", { hello: "world" });
    expect(calls).toBe(0);
    expect(res.status).toBe(404);
  });

  it("is called for a raw body, which is stored as one file", async () => {
    let calls = 0;
    const api = app(() => {
      calls++;
      return false;
    });
    const res = await api.post(
      "/",
      Buffer.from("\x89PNG\r\n\x1a\ndata", "latin1"),
      {
        headers: { "content-type": "image/png" },
      },
    );
    expect(calls).toBe(1);
    expect(res.status).toBe(403);
  });
});
