// Compile-time checks that `parser` types ctx.body. Checked by `tsc`, not run.
import server, { router, type Context } from ".";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
const same = <A, B>(_: Equal<A, B>) => {};

type Loose = Context["body"];
const helper = (ctx: Context) => ctx.method;

server()
  .post("/raw", { parser: "raw" }, (ctx) => {
    same<typeof ctx.body, Buffer | undefined>(true);
    helper(ctx);
    return 200;
  })
  .put("/stream/:id", { parser: "stream" }, (ctx) => {
    same<typeof ctx.body, ReadableStream | undefined>(true);
    same<typeof ctx.url.params.id, string>(true);
    helper(ctx);
    return 200;
  })
  // Without a path
  .post({ parser: "raw" }, (ctx) => {
    same<typeof ctx.body, Buffer | undefined>(true);
    return 200;
  })
  // Every other route keeps the open type
  .post("/auto", { parser: "auto" }, (ctx) => {
    same<typeof ctx.body, Loose>(true);
    return 200;
  })
  .post("/none", { cache: false }, (ctx) => {
    same<typeof ctx.body, Loose>(true);
    return 200;
  })
  .post("/plain", (ctx) => {
    same<typeof ctx.body, Loose>(true);
    return 200;
  });

// The app's own generic is kept
router<{ user: { id: string } }>().post("/raw", { parser: "raw" }, (ctx) => {
  same<typeof ctx.body, Buffer | undefined>(true);
  same<typeof ctx.user, { id: string } | undefined>(true);
  return 200;
});

// Detached handlers declare the same type, `undefined` included
const webhook = (ctx: Context<{ body: Buffer | undefined }>) => {
  same<typeof ctx.body, Buffer | undefined>(true);
  return 200;
};
const unchecked = (ctx: Context<{ body: Buffer }>) => ctx.body.length;
server()
  .post("/webhook", { parser: "raw" }, webhook)
  // @ts-expect-error the body can be empty
  .post("/unchecked", { parser: "raw" }, unchecked);
