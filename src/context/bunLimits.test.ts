import server from "..";

// Bun's own limits, which would cut a request before ours
describe("on Bun", () => {
  it("accepts a body over Bun's 128mb", async () => {
    const app = server().post("/", { parser: "stream" }, async (ctx) => {
      let size = 0;
      for await (const chunk of ctx.body as any) size += chunk.length;
      return String(size);
    });
    const bun = Bun.serve({ ...(app as any), fetch: app.fetch, port: 0 });
    const body = new Uint8Array(130_000_000);
    const res = await fetch(bun.url, { method: "POST", body });
    expect(await res.text()).toBe("130000000");
    await bun.stop(true);
  });

  it("gives every request the longest idle timeout", async () => {
    const calls: [Request, number][] = [];
    const bun: any = {
      timeout: (req: Request, seconds: number) => calls.push([req, seconds]),
    };
    const app = server().get("/", () => "hi");
    const req = new Request("http://localhost/");
    await app.fetch(req, bun);
    expect(calls).toEqual([[req, 255]]);
  });
});
