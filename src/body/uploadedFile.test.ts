import { Memory } from "bucket";
import { type } from "arktype";
import * as v from "valibot";
import { z } from "zod";
import server, { UploadedFile } from "../index";

const form = (...files: string[]) => {
  const data = new FormData();
  data.append("name", "Ada");
  for (const name of files) {
    data.append("avatar", new File(["hi"], name, { type: "text/plain" }));
  }
  return data;
};

const Zod = z.object({ name: z.string(), avatar: z.instanceof(UploadedFile) });
const schemas = {
  zod: Zod,
  valibot: v.object({ name: v.string(), avatar: v.instance(UploadedFile) }),
  // arktype needs `strict` to type its schemas
  arktype: (type as any)({
    name: "string",
    avatar: (type as any).instanceOf(UploadedFile),
  }),
};
const fake = { name: "x", path: "/etc/passwd", type: "text/plain", size: 1 };

describe("UploadedFile", () => {
  it("is what an upload gives, and is sent as JSON", async () => {
    const api = server({ uploads: Memory() })
      .post("/", (ctx) => {
        expect(ctx.body.avatar).toBeInstanceOf(UploadedFile);
        return ctx.body.avatar;
      })
      .test();
    const file = await (await api.post("/", form("a.txt"))).json();
    expect(file).toEqual({
      name: "a.txt",
      path: expect.any(String),
      type: expect.stringContaining("text/plain"),
      size: 2,
    });
  });

  it("is also what a raw body gives", async () => {
    const api = server({ uploads: Memory() })
      .post("/", { body: z.instanceof(UploadedFile) }, (ctx) => ctx.body.path)
      .test();
    const headers = { "content-type": "application/octet-stream" };
    const res = await api.post("/", Buffer.from([1, 2, 3]), { headers });
    expect(res.status).toBe(200);
  });

  for (const [name, body] of Object.entries(schemas)) {
    it(`${name} accepts an upload and refuses the rest`, async () => {
      const api = server({ uploads: Memory(), openapi: true })
        .post("/", { body }, (ctx: any) => ctx.body.avatar.name)
        .test();
      const res = await api.post("/", form("a.txt"));
      expect(await res.text()).toBe("a.txt");
      expect((await api.post("/", { name: "Ada", avatar: fake })).status).toBe(
        422,
      );
      expect((await api.post("/", form())).status).toBe(422);
      expect((await api.post("/", form("a.txt", "b.txt"))).status).toBe(422);

      const spec = await (await api.get("/openapi.json")).json();
      const { content } = spec.paths["/"].post.requestBody;
      expect(Object.keys(content)).toEqual(["multipart/form-data"]);
      const { schema } = content["multipart/form-data"];
      expect(schema.properties.name).toEqual({ type: "string" });
      expect(schema.properties.avatar).toEqual({
        type: "string",
        format: "binary",
      });
      expect(schema.required.sort()).toEqual(["avatar", "name"]);
    });
  }

  it("a list of them is a repeated field", async () => {
    const body = z.object({ avatar: z.array(z.instanceof(UploadedFile)) });
    const api = server({ uploads: Memory() })
      .post("/", { body }, (ctx) => ctx.body.avatar.map((file) => file.name))
      .test();
    const res = await api.post("/", form("a.txt", "b.txt"));
    expect(await res.json()).toEqual(["a.txt", "b.txt"]);
  });

  it("still validates a response that is an upload", async () => {
    const response = z.object({ path: z.string() });
    const api = server({ uploads: Memory() })
      .post("/", { response }, (ctx) => ctx.body.avatar)
      .test();
    const res = await api.post("/", form("a.txt"));
    expect(await res.json()).toEqual({ path: expect.any(String) });
  });

  it("describes a file alone, a returned file and other classes", async () => {
    const File = z.instanceof(UploadedFile);
    const api = server({ uploads: Memory(), openapi: true })
      .post("/", { body: File, response: File }, (ctx) => ctx.body)
      .post("/other", { body: z.object({ at: z.instanceof(Date) }) }, () => 200)
      .test();
    const { paths } = await (await api.get("/openapi.json")).json();
    const { requestBody, responses } = paths["/"].post;
    expect(Object.keys(requestBody.content)).toEqual([
      "application/octet-stream",
    ]);
    const returned = responses[200].content["application/json"].schema;
    expect(Object.keys(returned.properties)).toEqual([
      "name",
      "path",
      "type",
      "size",
    ]);
    expect(paths["/other"].post.requestBody).toBeUndefined();
  });
});
