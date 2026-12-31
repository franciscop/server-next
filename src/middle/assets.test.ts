import server from "../";
import { cleanupBuckets, realBucket } from "../tests/realBucket";

describe("static assets", () => {
  it("can serve a simple file", async () => {
    const app = server({ public: "./" }).test();
    const res = await app.get("/readme.md");
    expect(res.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(await res.text()).toContain("# Server");
  });

  it("wins over a same-named route; the route is the fallback", async () => {
    const app = server({ public: "./" })
      .get("/readme.md", () => "the route")
      .get("/not-a-file.md", () => "the route")
      .test();
    // The file exists, so it is served; the route never runs
    expect(await (await app.get("/readme.md")).text()).toContain("# Server");
    // No file for the path, so the route answers
    expect(await (await app.get("/not-a-file.md")).text()).toBe("the route");
  });

  it("sets Cache-Control and ETag", async () => {
    const app = server({ public: "./" }).test();
    const res = await app.get("/readme.md");
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(res.headers.get("etag")).toMatch(/^"[^"]+"$/);
  });

  it("returns 304 for a matching If-None-Match", async () => {
    const app = server({ public: "./" }).test();
    const first = await app.get("/readme.md");
    const etag = first.headers.get("etag")!;

    const res = await app.get("/readme.md", {
      headers: { "if-none-match": etag },
    });
    expect(res.status).toBe(304);
    expect(res.headers.get("etag")).toBe(etag);
    expect(await res.text()).toBe("");
  });

  it("advertises Accept-Ranges on a full response", async () => {
    const app = server({ public: "./" }).test();
    const res = await app.get("/readme.md");
    expect(res.headers.get("accept-ranges")).toBe("bytes");
  });

  it("serves a byte range as 206", async () => {
    const app = server({ public: "./" }).test();
    const full = Buffer.from(await (await app.get("/readme.md")).arrayBuffer());

    const res = await app.get("/readme.md", {
      headers: { range: "bytes=0-9" },
    });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-length")).toBe("10");
    expect(res.headers.get("content-range")).toBe(`bytes 0-9/${full.length}`);
    const part = Buffer.from(await res.arrayBuffer());
    expect(part).toEqual(full.subarray(0, 10));
  });

  it("serves a suffix range", async () => {
    const app = server({ public: "./" }).test();
    const full = Buffer.from(await (await app.get("/readme.md")).arrayBuffer());

    const res = await app.get("/readme.md", {
      headers: { range: "bytes=-8" },
    });
    expect(res.status).toBe(206);
    const part = Buffer.from(await res.arrayBuffer());
    expect(part).toEqual(full.subarray(full.length - 8));
  });

  it("returns 416 for an unsatisfiable range", async () => {
    const app = server({ public: "./" }).test();
    const res = await app.get("/readme.md", {
      headers: { range: "bytes=999999999-" },
    });
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toMatch(/^bytes \*\/\d+$/);
  });
});

describe("static assets and the `cache` option", () => {
  it("follows a global `cache` instead of the default hour", async () => {
    const app = server({ public: "./", cache: "1d" }).test();
    const res = await app.get("/readme.md");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
  });

  it("honours `cache: false`, so nothing is cached when caching is off", async () => {
    const app = server({ public: "./", cache: false }).test();
    const res = await app.get("/readme.md");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps the default hour when no `cache` is set", async () => {
    const app = server({ public: "./" }).test();
    const res = await app.get("/readme.md");
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("carries the same value on a 304", async () => {
    const app = server({ public: "./", cache: "1d" }).test();
    const first = await app.get("/readme.md");
    const res = await app.get("/readme.md", {
      headers: { "if-none-match": first.headers.get("etag")! },
    });
    expect(res.status).toBe(304);
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
  });

  it("carries the same value on a range response", async () => {
    const app = server({ public: "./", cache: "1d" }).test();
    const res = await app.get("/readme.md", {
      headers: { range: "bytes=0-3" },
    });
    expect(res.status).toBe(206);
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
  });
});

describe("static assets over a real bucket (bucket lib)", () => {
  afterAll(cleanupBuckets);

  it("serves ranges via the real bucket's slice()", async () => {
    const bucket = realBucket();
    await bucket.file("data.bin").write("0123456789ABCDEF"); // 16 bytes
    const app = server({ public: bucket }).test();

    const full = await app.get("/data.bin");
    expect(await full.text()).toBe("0123456789ABCDEF");
    expect(full.headers.get("accept-ranges")).toBe("bytes");

    // closed range
    const res = await app.get("/data.bin", { headers: { range: "bytes=4-7" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 4-7/16");
    expect(res.headers.get("content-length")).toBe("4");
    expect(await res.text()).toBe("4567");

    // suffix range
    const suffix = await app.get("/data.bin", {
      headers: { range: "bytes=-4" },
    });
    expect(suffix.status).toBe(206);
    expect(await suffix.text()).toBe("CDEF");

    // open-ended range
    const open = await app.get("/data.bin", {
      headers: { range: "bytes=10-" },
    });
    expect(await open.text()).toBe("ABCDEF");

    // unsatisfiable
    const bad = await app.get("/data.bin", {
      headers: { range: "bytes=100-" },
    });
    expect(bad.status).toBe(416);
  });
});

describe("static assets with an encoded name", () => {
  afterAll(cleanupBuckets);

  const names = ["my photo.txt", "año/日本.txt", "50% off.txt", "a#b?c.txt"];
  for (const name of names) {
    it(`serves "${name}"`, async () => {
      const bucket = realBucket();
      await bucket.file(name).write("found");
      const app = server({ public: bucket }).test();
      const path = name.split("/").map(encodeURIComponent).join("/");
      const res = await app.get(`/${path}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(await res.text()).toBe("found");
    });
  }

  it("decodes only once", async () => {
    const bucket = realBucket();
    await bucket.file("a b.txt").write("found");
    const app = server({ public: bucket }).test();
    expect((await app.get("/a%2520b.txt")).status).toBe(404);
  });

  it("never asks the bucket for a path that climbs", async () => {
    const asked: string[] = [];
    // An adapter with no containment of its own
    const bucket = {
      file: (name: string) => {
        asked.push(name);
        return realBucket().file("missing.txt");
      },
    };
    const app = server({ public: bucket }).test();
    for (const path of [
      "/..%2Fsecret.txt",
      "/a%2F..%2F..%2Fsecret.txt",
      "/..%5Csecret.txt",
      "/%2E%2E%2Fsecret.txt",
    ]) {
      expect((await app.get(path)).status).toBe(404);
    }
    expect(asked).toEqual([]);

    // An encoded leading slash stays relative to the bucket
    await app.get("/%2Fetc/hosts");
    expect(asked).toEqual(["etc/hosts"]);
  });

  it("does not serve hidden files, except for .well-known", async () => {
    const bucket = realBucket();
    const hidden = [
      ".env",
      ".git/config",
      "docs/.env",
      ".well-known/.env",
      ".well-known-not/a.txt",
    ];
    const shown = [".well-known/security.txt", "a.b.txt", "a./b.txt"];
    for (const name of [...hidden, ...shown]) {
      await bucket.file(name).write("found");
    }
    const app = server({ public: bucket }).test();
    for (const name of [...hidden, "%2Eenv", ".git%2Fconfig", "docs%2F.env"]) {
      expect(`${name} ${(await app.get(`/${name}`)).status}`).toBe(
        `${name} 404`,
      );
    }
    for (const name of shown) {
      expect(`${name} ${(await app.get(`/${name}`)).status}`).toBe(
        `${name} 200`,
      );
    }
  });

  it("still lets a route answer for a hidden path", async () => {
    const app = server({ public: realBucket() }).get("/.status", () => "up");
    expect(await (await app.test().get("/.status")).text()).toBe("up");
  });

  it("does not crash on a broken encoding", async () => {
    const app = server({ public: realBucket() }).get("/other", () => "x");
    const res = await app.test().get("/%E0%A4%A.txt");
    expect(res.status).toBe(400);
  });
});
