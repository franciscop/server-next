import { Readable } from "node:stream";
import server from "../index";

const MB = 1024 ** 2;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const get = (stream: Readable) =>
  server()
    .get("/", () => stream as any)
    .test()
    .get("/");

describe("returning a Node stream", () => {
  it("only reads what the client is ready for", async () => {
    let read = 0;
    const stream = new Readable({
      read() {
        this.push(read++ < 50 ? Buffer.alloc(MB) : null);
      },
    });
    const res = await get(stream);
    await wait(50);
    expect(read).toBeLessThan(5);
    expect((await res.arrayBuffer()).byteLength).toBe(50 * MB);
  });

  it("fails when the stream is destroyed halfway", async () => {
    const stream = new Readable({ read() {} });
    stream.push("half");
    const res = await get(stream);
    setTimeout(() => stream.destroy(), 10);
    await expect(res.text()).rejects.toThrow("destroyed before it ended");
  });

  it("fails when the stream was already destroyed", async () => {
    const stream = new Readable({ read() {} });
    stream.destroy();
    await wait(10);
    await expect((await get(stream)).text()).rejects.toThrow("destroyed");
  });

  it("fails with the error of the stream", async () => {
    const stream = new Readable({ read() {} });
    const res = await get(stream);
    setTimeout(() => stream.destroy(new Error("disk failed")), 10);
    await expect(res.text()).rejects.toThrow("disk failed");
  });

  it("destroys the stream when the client leaves", async () => {
    const stream = new Readable({ read() {} });
    const res = await get(stream);
    await res.body!.cancel();
    expect(stream.destroyed).toBe(true);
  });
});
