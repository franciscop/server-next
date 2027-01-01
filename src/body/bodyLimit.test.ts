import { rm } from "node:fs/promises";
import server from "../index";

// Throwaway uploads dir under the gitignored src/tests/uploads/, cleaned up after.
const UPLOADS = new URL("./tests/uploads/_bodylimit/", import.meta.url)
  .pathname;
afterAll(() => rm(UPLOADS, { recursive: true, force: true }));

describe("security.maxBodySize (request size limit)", () => {
  it("413s when Content-Length exceeds the limit", async () => {
    const api = server({ security: { maxBodySize: "10b" } })
      .post("/", (ctx) => ctx.body)
      .test();
    const res = await api.post("/", "x".repeat(50)); // 50 > 10
    expect(res.status).toBe(413);
  });

  it("allows a body under the limit", async () => {
    const api = server({ security: { maxBodySize: "100b" } })
      .post("/", (ctx) => ctx.body)
      .test();
    const res = await api.post("/", { a: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ a: 1 });
  });

  it("applies to every route (the limit is root-only)", async () => {
    const api = server({ security: { maxBodySize: "5b" } })
      .post("/a", (ctx) => ctx.body)
      .post("/b", (ctx) => ctx.body)
      .test();
    expect((await api.post("/a", "0123456789")).status).toBe(413); // 10 > 5
    expect((await api.post("/b", "0123456789")).status).toBe(413);
  });

  it("defaults to 1mb", async () => {
    const api = server()
      .post("/", () => "ok")
      .test();
    expect((await api.post("/", "x".repeat(2_000_000))).status).toBe(413);
    expect((await api.post("/", "x".repeat(500_000))).status).toBe(200);
  });

  it("counts a streamed body with no Content-Length", async () => {
    const api = server({ security: { maxBodySize: "8b" } })
      .post("/", (ctx) => ctx.body)
      .test();
    // A ReadableStream body is chunked (no Content-Length), so the pre-check is
    // skipped and the streaming counter must catch it.
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode("hello ")); // 6
        c.enqueue(new TextEncoder().encode("world")); // +5 = 11 > 8
        c.close();
      },
    });
    const res = await api.post("/", stream);
    expect(res.status).toBe(413);
  });

  it("defaults to a 1mb limit", async () => {
    const api = server()
      .post("/", (ctx) => (typeof ctx.body === "string" ? "ok" : ctx.body))
      .test();
    // Under 1mb passes...
    expect((await api.post("/", "x".repeat(500_000))).status).toBe(200);
    // ...over 1mb is rejected with a 413.
    const big = await api.post("/", "x".repeat(1_100_000));
    expect(big.status).toBe(413);
  });

  it("maxBodySize: false disables the limit", async () => {
    const api = server({ security: { maxBodySize: false } })
      .post("/", () => "ok")
      .test();
    expect((await api.post("/", "x".repeat(2_000_000))).status).toBe(200);
  });

  it("does not count multipart file bytes against the limit", async () => {
    // A 200kb file under a 10kb body limit must still succeed: file bytes stream
    // to `uploads` and are exempt; only text fields would count.
    const boundary = "----t";
    const file = "F".repeat(200_000);
    const raw =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="avatar"; filename="a.bin"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n` +
      `${file}\r\n` +
      `--${boundary}--\r\n`;
    const api = server({ uploads: UPLOADS, security: { maxBodySize: "10kb" } })
      .post("/", (ctx) => ({ size: (ctx.body as any).avatar.size }))
      .test();
    const res = await api.post("/", raw, {
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).size).toBe(200_000);
  });

  it("does count multipart text fields against the limit", async () => {
    const boundary = "----t";
    const raw =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="bio"\r\n\r\n` +
      `${"b".repeat(50_000)}\r\n` +
      `--${boundary}--\r\n`;
    const api = server({ uploads: UPLOADS, security: { maxBodySize: "10kb" } })
      .post("/", (ctx) => ctx.body)
      .test();
    const res = await api.post("/", raw, {
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    });
    expect(res.status).toBe(413);
  });

  describe("the names and headers of a form", () => {
    const headers = { "content-type": "multipart/form-data; boundary=B" };
    const part = (name: string, value = "") =>
      `--B\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const send = (body: any) =>
      server({ security: { maxBodySize: "1kb" } })
        .post("/", (ctx) => ctx.body)
        .test()
        .post("/", body, { headers });

    it("allows a normal one", async () => {
      const res = await send(`${part("a", "1")}${part("b", "2")}--B--`);
      expect(await res.json()).toEqual({ a: "1", b: "2" });
    });

    it("refuses a huge name", async () => {
      expect((await send(`${part("x".repeat(2000))}--B--`)).status).toBe(413);
    });

    it("refuses too many empty fields", async () => {
      const parts = Array.from({ length: 50 }, (_, i) => part(`f${i}`));
      expect((await send(`${parts.join("")}--B--`)).status).toBe(413);
    });

    it("stops reading headers that never end", async () => {
      let sent = 0;
      const body = new ReadableStream({
        pull(controller) {
          if (sent++ > 1000) return controller.close();
          controller.enqueue(
            Buffer.from(sent === 1 ? "--B\r\n" : "x".repeat(100)),
          );
        },
      });
      expect((await send(body)).status).toBe(413);
      expect(sent).toBeLessThan(50);
    });
  });

  it("the parser option selects the mode", async () => {
    const api = server({ parser: "raw" })
      .post("/", (ctx) => (Buffer.isBuffer(ctx.body) ? "raw" : "other"))
      .test();
    expect(await (await api.post("/", "hi")).text()).toBe("raw");
  });

  it("does not cap `stream` mode (its bytes are never buffered)", async () => {
    const api = server({ parser: "stream", security: { maxBodySize: "8b" } })
      .post("/", async (ctx) =>
        String((await new Response(ctx.body as ReadableStream).text()).length),
      )
      .test();
    // A chunked body (no Content-Length) of 13 bytes, well over the 8b `max`.
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode("hello ")); // 6
        c.enqueue(new TextEncoder().encode("world!!")); // +7 = 13
        c.close();
      },
    });
    const res = await api.post("/", stream);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("13"); // all bytes reached the handler
  });

  it("does not cap stream mode when the length is declared", async () => {
    const api = server({ security: { maxBodySize: "8b" } })
      .post("/", { parser: "stream" }, async (ctx) =>
        String((await new Response(ctx.body).text()).length),
      )
      .test();
    const res = await api.post("/", "x".repeat(50), {
      headers: { "content-length": "50" },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("50");
  });

  it("stops reading a raw body of unknown length at the limit", async () => {
    let sent = 0;
    const stream = new ReadableStream({
      pull(c) {
        if (++sent > 1000) return c.close();
        c.enqueue(new Uint8Array(1000));
      },
    });
    const api = server({ security: { maxBodySize: "8kb" } })
      .post("/", { parser: "raw" }, (ctx) => String(ctx.body?.length))
      .test();
    expect((await api.post("/", stream)).status).toBe(413);
    expect(sent).toBeLessThan(50);
  });
});
