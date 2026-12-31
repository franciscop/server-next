import { Memory } from "bucket";
import { z } from "zod";
import server from "..";
import { cleanupBuckets, count, realBucket } from "../tests/realBucket";

afterAll(cleanupBuckets);

const form = (files: Record<string, string>, fields = {}) => {
  const body = new FormData();
  for (const [name, content] of Object.entries(files)) {
    body.append(
      "files",
      new File([content], name, {
        type: name.endsWith(".csv") ? "text/csv" : "text/plain",
      }),
    );
  }
  for (const [name, value] of Object.entries(fields)) {
    body.append(name, value as string);
  }
  return body;
};
const small = { "a.txt": "hello", "b.txt": "world" };

describe("the files of a refused request", () => {
  const cases: [string, number, any, any, FormData][] = [
    [
      "a later file is too big",
      413,
      { maxFileSize: 100 },
      {},
      form({ ...small, "c.txt": "x".repeat(5000) }),
    ],
    [
      "a later file is too small",
      400,
      { minFileSize: 4 },
      {},
      form({ ...small, "c.txt": "x" }),
    ],
    [
      "a later file has the wrong type",
      415,
      { fileType: [".txt"] },
      {},
      form({ ...small, "c.csv": "a,b" }),
    ],
    [
      "there are too many",
      413,
      { maxFiles: 2 },
      {},
      form({ ...small, "c.txt": "again" }),
    ],
    [
      "a text field is over the body limit",
      413,
      {},
      {},
      form(small, { bio: "x".repeat(2_000_000) }),
    ],
    [
      "the body schema fails",
      422,
      {},
      { body: z.object({ email: z.string() }) },
      form(small),
    ],
    [
      "the query schema fails",
      422,
      {},
      { query: z.object({ page: z.string() }) },
      form(small),
    ],
  ];
  for (const [name, status, limits, options, body] of cases) {
    it(`are removed when ${name}`, async () => {
      const bucket = realBucket();
      let ran = false;
      const res = await server({ uploads: { bucket, ...limits } })
        .post("/", options, () => {
          ran = true;
          return 200;
        })
        .test()
        .post("/", body);
      expect(res.status).toBe(status);
      expect(ran).toBe(false);
      expect(await count(bucket)).toBe(0);
    });
  }

  it("are kept once a handler has run", async () => {
    const bucket = realBucket();
    const res = await server({ uploads: bucket })
      .post("/", () => {
        throw new Error("after saving them");
      })
      .test()
      .post("/", form(small));
    expect(res.status).toBe(500);
    expect(await count(bucket)).toBe(2);
  });

  // An adapter of your own may not have delete()
  const wrapped = (deletes: boolean) => {
    const memory = Memory();
    const bucket = {
      file: (key: string) => {
        const file = memory.file(key);
        return {
          path: key,
          write: (content: any, options: any) => file.write(content, options),
          ...(deletes && { delete: () => file.delete() }),
        };
      },
    };
    return { memory, bucket: bucket as any };
  };
  for (const [deletes, left] of [
    [true, 0],
    [false, 2],
  ] as const) {
    it(`leaves ${left} files when the bucket ${deletes ? "has" : "has no"} delete()`, async () => {
      const { memory, bucket } = wrapped(deletes);
      const res = await server({ uploads: { bucket, maxFiles: 2 } })
        .post("/", () => 200)
        .test()
        .post("/", form({ ...small, "c.txt": "again" }));
      expect(res.status).toBe(413);
      expect(await memory.list()).toHaveLength(left);
    });
  }

  it("are removed when the visitor leaves halfway", async () => {
    const bucket = realBucket();
    const leaving = new AbortController();
    const encoder = new TextEncoder();
    const part = (name: string, content: string) =>
      `--x\r\nContent-Disposition: form-data; name="f"; filename="${name}"\r\n\r\n${content}`;
    let stored = 0;
    let step = 0;
    const body = new ReadableStream({
      async pull(controller) {
        step++;
        if (step === 1) {
          const first = `${part("a.txt", "hello")}\r\n`;
          controller.enqueue(
            encoder.encode(first + part("b.txt", "y".repeat(100_000))),
          );
          return;
        }
        await new Promise((done) => setTimeout(done, 50));
        stored = await count(bucket);
        leaving.abort();
        controller.error(new Error("socket closed"));
      },
    });
    const app = server({ uploads: bucket }).post("/", () => 200);
    const res = await app.fetch(
      new Request("http://localhost/", {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body,
        signal: leaving.signal,
        duplex: "half",
      } as any),
    );
    expect(res!.status).toBe(499);
    expect(stored).toBeGreaterThan(0);
    await new Promise((done) => setTimeout(done, 50));
    expect(await count(bucket)).toBe(0);
  });
});
