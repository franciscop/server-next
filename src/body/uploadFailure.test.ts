import type { Bucket } from "..";
import { cleanupBuckets, count, realBucket } from "../tests/realBucket";
import parseMultipart from "./multipart";

// The storage can fail while the rest of the file is still arriving, with
// nobody waiting for the write yet. Unhandled, that kills a Node process.
const HEAD =
  '--x\r\nContent-Disposition: form-data; name="f"; filename="a.txt"\r\n\r\n';
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

// An upload that pauses halfway, running `between` meanwhile
const upload = (between: () => unknown) => {
  const encoder = new TextEncoder();
  let step = 0;
  return new ReadableStream({
    async pull(controller) {
      step++;
      if (step === 1) {
        controller.enqueue(encoder.encode(HEAD + "y".repeat(100_000)));
        return;
      }
      if (step === 2) {
        await between();
        await wait(30);
        controller.enqueue(encoder.encode("y".repeat(100_000)));
        return;
      }
      controller.enqueue(encoder.encode("\r\n--x--\r\n"));
      controller.close();
    },
  });
};

describe("an upload that fails halfway", () => {
  let unhandled: unknown[] = [];
  const onUnhandled = (error: unknown) => unhandled.push(error);
  beforeEach(() => {
    unhandled = [];
    process.on("unhandledRejection", onUnhandled);
  });
  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
  });
  afterAll(cleanupBuckets);

  const failing = async (stream: ReadableStream) => {
    await stream.getReader().read();
    throw new Error("disk full");
  };
  const buckets: [string, any][] = [
    ["create()", { file: () => null, create: failing }],
    ["file().write()", { file: () => ({ path: "a.txt", write: failing }) }],
  ];
  for (const [name, bucket] of buckets) {
    it(`gives the error of the bucket, with ${name}`, async () => {
      const parsing = parseMultipart(
        upload(() => {}),
        "x",
        bucket as Bucket,
        {},
      );
      await expect(parsing).rejects.toThrow("disk full");
      await wait(10);
      expect(unhandled).toEqual([]);
    });
  }

  it("keeps nothing when the client leaves", async () => {
    const bucket = realBucket();
    const leaving = new AbortController();
    const body = upload(() => leaving.abort());
    await expect(
      parseMultipart(body, "x", bucket, {}, undefined, leaving.signal),
    ).rejects.toMatchObject({ code: "ABORTED" });
    await wait(10);
    expect(unhandled).toEqual([]);
    expect(await count(bucket)).toBe(0);
  });
});
